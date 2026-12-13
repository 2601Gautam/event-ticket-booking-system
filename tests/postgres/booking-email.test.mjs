import test from 'node:test'
import assert from 'node:assert/strict'
import { adminUrl } from './database.mjs'
import { authenticatedFixture, user } from './authenticated-fixture.mjs'
import { eventBody } from './api-fixture.mjs'

test('send one booking receipt to the buyer only after commit, even with parallel retries', { skip: !adminUrl }, async t => {
  const messages = []
  const { api, pool } = await authenticatedFixture(t, {
    sendReceipt: async (email, receipt) => {
      messages.push({ email, receipt })
      throw new Error('simulated provider outage')
    },
  })
  for (const email of [user.email, 'admin@example.test']) {
    await api.post('/api/auth/register').send({ ...user, email }).expect(201)
  }
  await pool.query("UPDATE users SET role = 'ADMIN' WHERE email = 'admin@example.test'")
  const login = async email => (await api.post('/api/auth/login').send({ ...user, email }).expect(200)).body.data.accessToken
  const buyer = await login(user.email)
  const admin = await login('admin@example.test')
  const event = (await api.post('/api/events').auth(admin, { type: 'bearer' }).send(eventBody).expect(201)).body.data
  const post = path => api.post(path).auth(buyer, { type: 'bearer' })
  const book = () => post('/api/events/' + event.id + '/book').set('Idempotency-Key', 'one-purchase')
  await book().send({ tickets: 2, email: 'someone@example.test' }).expect(400)
  await book().send({ tickets: 4 }).expect(409)
  await pool.query(`
    CREATE FUNCTION fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'test rollback'; END; $$;
    CREATE CONSTRAINT TRIGGER reject_purchase AFTER INSERT ON bookings
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_commit();
  `)
  await book().send({ tickets: 2 }).expect(500)
  await pool.query('DROP TRIGGER reject_purchase ON bookings')
  assert.deepEqual(messages, [])

  const purchase = async () => (await book().send({ tickets: 2 }).expect(201)).body.data
  const [first, second] = await Promise.all([purchase(), purchase()])
  assert.equal(first.id, second.id)
  assert.deepEqual(messages, [{
    email: user.email,
    receipt: {
      reference: first.id, name: event.name, venue: event.venue, startsAt: Date.parse(event.startsAt),
      tickets: 2, totalPrice: 2 * event.price,
    },
  }])
  assert.equal((await pool.query('SELECT seats FROM events')).rows[0].seats, '1')
  await post('/api/bookings/' + first.id + '/cancel').expect(200)
  assert.equal((await purchase()).status, 'cancelled')
  assert.equal(messages.length, 1)
  assert.equal((await pool.query('SELECT seats FROM events')).rows[0].seats, '3')
})
