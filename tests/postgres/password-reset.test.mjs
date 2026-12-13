import assert from 'node:assert/strict'
import test from 'node:test'
import { adminUrl } from './database.mjs'
import { authenticatedFixture, user, authClock } from './authenticated-fixture.mjs'

const local = { skip: !adminUrl }
const newPassword = 'Concert! Autumn 63'
const forgot = '/api/auth/forgot-password'
const reset = '/api/auth/reset-password'

async function setup(t, options = {}) {
  const messages = []
  let now = authClock()
  const { api, pool } = await authenticatedFixture(t, {
    clock: () => now, authAttemptLimit: 50,
    accountMail: {
      accepts: email => email !== 'restricted@example.test',
      send: async (email, message) => { messages.push({ email, ...message }) },
    },
    ...options,
  })
  await api.post('/api/auth/register').send(user).expect(201)
  return {
    api, pool, messages, tick: ms => { now += ms },
    codes: () => messages.filter(m => m.kind === 'reset').map(m => m.code),
    request: (email = user.email) => api.post(forgot).send({ email }).expect(202),
    change: (code, extra = {}) => api.post(reset).send({ email: user.email, code, password: newPassword, ...extra }),
  }
}

test('reset requests are private, restricted to eligible users and throttled across concurrent requests', local, async t => {
  const { api, pool, request, codes, messages } = await setup(t)
  await api.post('/api/auth/register').send({ ...user, email: 'restricted@example.test' }).expect(201)
  await api.post(forgot).send({ email: 'bad' }).expect(400)
  await api.post(forgot).send({ email: user.email, role: 'ADMIN' }).expect(400)
  const responses = await Promise.all([request('unknown@example.test'), request('restricted@example.test'),
    request(' Buyer@EXAMPLE.test '), request()])
  for (const response of responses) {
    assert.equal(response.headers['cache-control'], 'no-store')
    assert.deepEqual(response.body, responses[0].body)
    assert.deepEqual(Object.keys(response.body.data), ['message'])
  }
  assert.equal(codes().length, 1)
  assert.match(codes()[0], /^\d{6}$/)
  assert.equal(messages.find(m => m.kind === 'reset').email, user.email)
  const { rows } = await pool.query('SELECT reset_digest FROM users WHERE reset_digest IS NOT NULL')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].reset_digest.length, 32)
  assert.notEqual(rows[0].reset_digest.toString(), codes()[0])
})

test('only one concurrent reset commits, revoking bearer and browser sessions without automatic sign-in', local, async t => {
  const { api, pool, messages, request, codes, change } = await setup(t)
  const login = await api.post('/api/auth/login').send({ ...user, persistSession: true }).expect(200)
  const cookie = login.headers['set-cookie'][0].split(';')[0]
  await request()
  const code = codes()[0]
  await change(code, { password: 'Password123!' }).expect(400)
  await change(code, { role: 'ADMIN' }).expect(400)
  const replies = await Promise.all([change(code), change(code)])
  assert.deepEqual(replies.map(r => r.status).sort(), [204, 400])
  assert.ok(replies.every(r => !r.headers['set-cookie']))
  await change(code).expect(400)
  await api.get('/api/auth/me').auth(login.body.data.accessToken, { type: 'bearer' }).expect(401)
  await api.post('/api/auth/session').set('Cookie', cookie).send({}).expect(401)
  await api.post('/api/auth/login').send(user).expect(401)
  const next = await api.post('/api/auth/login').send({ ...user, password: newPassword }).expect(200)
  await api.get('/api/auth/me').auth(next.body.data.accessToken, { type: 'bearer' }).expect(200)
  assert.equal(messages.filter(m => m.kind === 'changed').length, 1)
  const { rows: [row] } = await pool.query('SELECT password_hash, role, session_version, reset_digest FROM users')
  assert.match(row.password_hash, /^\$argon2id\$/)
  assert.equal(row.session_version, 1)
  assert.equal(row.role, 'USER')
  assert.equal(row.reset_digest, null)
})

test('invalid, expired, superseded and exhausted codes all fail without changing the password', local, async t => {
  const { api, request, codes, change, tick } = await setup(t)
  await request()
  const [original] = codes()
  await change(123456).expect(400)
  await change('12345').expect(400)
  const unknown = await change(original, { email: 'unknown@example.test' }).expect(400)
  tick(60_000)
  await request()
  assert.equal(codes().length, 2)
  const latest = codes()[1]
  const rejected = await change(original).expect(400)
  assert.deepEqual(rejected.body, unknown.body)
  const wrong = latest === '000000' ? '000001' : '000000'
  await Promise.all(Array.from({ length: 4 }, () => change(wrong).expect(400)))
  await change(latest).expect(400)
  tick(60_000)
  await request()
  tick(600_000)
  await change(codes()[2]).expect(400)
  await api.post('/api/auth/login').send(user).expect(200)
})

test('both recovery endpoints share the existing IP limit and fail closed without mail', local, async t => {
  const { api } = await setup(t, { authAttemptLimit: 3, accountMail: undefined })
  await api.post(forgot).send({ email: user.email }).expect(503)
  await api.post(reset).send({ email: user.email, code: '000000', password: newPassword }).expect(503)
  await api.post(forgot).send({ email: user.email }).expect(429)
  await api.post(reset).send({ email: user.email, code: '000000', password: newPassword }).expect(429)
})
