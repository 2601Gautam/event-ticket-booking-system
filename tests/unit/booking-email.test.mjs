import assert from 'node:assert/strict'
import test from 'node:test'
import * as transport from '../../src/infrastructure/brevo.ts'
const { bookingEmail, accountEmail } = transport

const env = {
  BOOKING_EMAIL_ENABLED: 'true', APP_ENV: 'production',
  BOOKING_EMAIL_FROM: 'tickets@example.test', BREVO_API_KEY: 'fixture-only',
}
const receipt = {
  reference: 'purchase-id', name: 'Jazz\r\nNight', venue: 'Concert Hall',
  startsAt: Date.parse('2030-01-02T12:30:00Z'), tickets: 2, totalPrice: 23005,
}
const buyer = 'buyer@example.test'

test('email is opt-in and rejects incomplete or ambiguous settings before sending', () => {
  assert.equal(bookingEmail({}), undefined)
  assert.equal(bookingEmail({ ...env, BOOKING_EMAIL_ENABLED: 'false' }), undefined)
  for (const bad of [
    { BOOKING_EMAIL_ENABLED: 'yes' }, { BREVO_API_KEY: '' },
    { BOOKING_EMAIL_FROM: 'invalid' }, { BOOKING_EMAIL_CURRENCY: 'USD\r\n' },
    { APP_ENV: 'staging' }, { APP_ENV: undefined }, { BOOKING_EMAIL_TEST_RECIPIENT: 'invalid' },
  ]) assert.throws(() => bookingEmail({ ...env, ...bad }), /Invalid |required/)
})

test('non-production delivery is restricted to one matching address, never redirected', async () => {
  const recipients = []
  const send = bookingEmail({ ...env, APP_ENV: 'staging', BOOKING_EMAIL_TEST_RECIPIENT: buyer }, async (_, init) => {
    recipients.push(JSON.parse(init.body).to)
    return new Response('{}', { status: 201 })
  })
  await send('other@example.test', receipt)
  await send(buyer, receipt)
  assert.deepEqual(recipients, [[{ email: buyer }]])
})

test('posts a single multipart confirmation with the purchase snapshot over bounded HTTPS', async () => {
  const calls = []
  const send = bookingEmail(env, async (url, init) => {
    calls.push({ url, init })
    return new Response('{}', { status: 201 })
  })
  await send(buyer, receipt)
  assert.equal(calls.length, 1)
  const [{ url, init }] = calls
  assert.equal(url, 'https://api.brevo.com/v3/smtp/email')
  assert.equal(init.method, 'POST')
  assert.equal(init.redirect, 'error')
  assert.ok(init.signal instanceof AbortSignal)
  assert.equal(init.headers['api-key'], env.BREVO_API_KEY)
  assert.equal(init.headers['content-type'], 'application/json')
  const message = JSON.parse(init.body)
  assert.deepEqual(message.sender, { name: 'House List', email: env.BOOKING_EMAIL_FROM })
  assert.deepEqual(message.to, [{ email: buyer }])
  assert.match(message.subject, /booking confirmed/i)
  for (const detail of ['Jazz Night', receipt.venue, '2030', '12:30 UTC', 'Tickets: 2', 'INR 230.05', receipt.reference]) {
    assert.ok(message.textContent.includes(detail), detail)
  }
  assert.match(message.htmlContent, /House List/)
  for (const detail of ['Jazz Night', receipt.venue, '12:30 UTC', 'INR 230.05', receipt.reference]) {
    assert.ok(message.htmlContent.includes(detail), detail)
  }
  assert.ok(!init.body.includes(env.BREVO_API_KEY))
})

test('provider rejection is sanitized and never retried, malformed recipients are skipped', async () => {
  let calls = 0
  const send = bookingEmail(env, async () => {
    calls++
    return new Response('sensitive provider detail', { status: 429 })
  })
  await send('bad,other@example.test', receipt)
  assert.equal(calls, 0)
  await assert.rejects(send(buyer, receipt), { message: 'Booking email rejected (429)' })
  assert.equal(calls, 1)
})

test('receipt markup escapes event fields, has a text fallback and loads no remote assets', async () => {
  let payload
  await bookingEmail(env, async (_, init) => {
    payload = JSON.parse(init.body)
    return new Response('{}', { status: 201 })
  })(buyer, { ...receipt, name: '<img src=x>', venue: 'Hall & <script>' })
  assert.match(payload.htmlContent, /&lt;img src=x&gt;/)
  assert.match(payload.htmlContent, /Hall &amp; &lt;script&gt;/)
  assert.doesNotMatch(payload.htmlContent, /<img|<script|https?:\/\//i)
  assert.match(payload.textContent, /Hall & <script>/)
})

test('account mail shares staging restrictions, with the code only in the reset body', async () => {
  const sent = []
  const mail = accountEmail({ ...env, APP_ENV: 'staging', BOOKING_EMAIL_TEST_RECIPIENT: buyer }, async (_, init) => {
    sent.push(JSON.parse(init.body))
    return new Response('{}', { status: 201 })
  })
  assert.equal(accountEmail({}), undefined)
  assert.equal(mail.accepts('other@example.test'), false)
  await mail.send('other@example.test', { kind: 'welcome' })
  await mail.send(buyer, { kind: 'welcome' })
  await mail.send(buyer, { kind: 'login', at: receipt.startsAt })
  await mail.send(buyer, { kind: 'reset', code: '001234' })
  await mail.send(buyer, { kind: 'changed', at: receipt.startsAt })
  assert.equal(sent.length, 4)
  for (const [index, item] of sent.entries()) {
    assert.deepEqual(item.to, [{ email: buyer }])
    assert.match(item.subject, [/welcome/i, /sign-in/i, /reset/i, /changed/i][index])
    assert.ok(!item.subject.includes('001234'))
    for (const content of [item.htmlContent, item.textContent]) {
      assert.match(content, /House List/)
      assert.equal(content.includes('001234'), index === 2)
      if (index === 2) assert.match(content, /10 minutes/)
      if (index === 1 || index === 3) assert.match(content, /12:30 UTC/)
    }
  }
})
