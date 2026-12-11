import test from 'node:test'
import assert from 'node:assert/strict'
import { SignJWT } from 'jose'
import { adminUrl } from './database.mjs'
import { authenticatedFixture, user, signingKey, authClock } from './authenticated-fixture.mjs'
import { eventBody } from './api-fixture.mjs'

async function login(api, email = user.email) {
  return (await api.post('/api/auth/login').send({ ...user, email }).expect(200)).body.data.accessToken
}

test('roles protect catalog mutations and verified identity scopes booking ownership', { skip: !adminUrl }, async t => {
  const { api, pool } = await authenticatedFixture(t)
  for (const email of [user.email, 'admin@example.test', 'other@example.test']) {
    await api.post('/api/auth/register').send({ ...user, email }).expect(201)
  }
  await pool.query("UPDATE users SET role = 'ADMIN' WHERE email = 'admin@example.test'")
  const customer = await login(api)
  const admin = await login(api, 'admin@example.test')
  const other = await login(api, 'other@example.test')

  await api.get('/api/events').set('X-User-Id', 'override').expect(401)
  await api.get('/api/events/search').expect(401)
  await api.post('/api/events').auth(customer, { type: 'bearer' }).set('X-Role', 'ADMIN').send(eventBody).expect(403)
  const event = (await api.post('/api/events').auth(admin, { type: 'bearer' }).send(eventBody).expect(201)).body.data
  const path = '/api/events/' + event.id
  await api.get('/api/events').auth(customer, { type: 'bearer' }).expect(200)
  await api.get('/api/events/search').query({ category: 'music' }).auth(customer, { type: 'bearer' }).expect(200)
  await api.put(path).auth(customer, { type: 'bearer' }).send({ price: 250 }).expect(403)
  await api.delete(path).auth(customer, { type: 'bearer' }).expect(403)
  await api.post(path + '/add-seats').auth(customer, { type: 'bearer' }).send({ seats: 1 }).expect(403)
  await api.post(path + '/book').send({ tickets: 1 }).expect(401)
  const booked = (await api.post(path + '/book').auth(customer, { type: 'bearer' }).send({ tickets: 2 }).expect(201)).body.data
  assert.deepEqual((await api.get('/api/bookings/me').auth(other, { type: 'bearer' }).expect(200)).body.data, [])
  const cancel = '/api/bookings/' + booked.id + '/cancel'
  await api.post(cancel).auth(admin, { type: 'bearer' }).expect(403)
  await api.post(cancel).auth(other, { type: 'bearer' }).expect(403)
  assert.equal((await pool.query('SELECT seats FROM events WHERE id=$1', [event.id])).rows[0].seats, '1')
  await api.post(cancel).auth(customer, { type: 'bearer' }).expect(200)
  await api.post(cancel).auth(customer, { type: 'bearer' }).expect(409)
  assert.equal((await pool.query('SELECT seats FROM events WHERE id=$1', [event.id])).rows[0].seats, '3')
  await pool.query("UPDATE users SET role = 'USER' WHERE email = 'admin@example.test'")
  await api.delete(path).auth(admin, { type: 'bearer' }).expect(403)
})

test('JWT verification rejects expired, mismatched and unsigned tokens', { skip: !adminUrl }, async t => {
  let now = authClock()
  const { api } = await authenticatedFixture(t, { clock: () => now })
  const account = (await api.post('/api/auth/register').send(user).expect(201)).body.data
  const valid = await login(api)
  const nowSeconds = Math.floor(now / 1000)
  const make = (key, audience, algorithm = 'HS256') => new SignJWT({ role: 'ADMIN' })
    .setProtectedHeader({ alg: algorithm, typ: 'JWT' }).setSubject(account.id)
    .setIssuer('event-ticket-booking').setAudience(audience)
    .setIssuedAt(nowSeconds).setExpirationTime(nowSeconds + 900).sign(key)
  const bad = [await make(Buffer.alloc(32, 50), 'event-ticket-api'), await make(signingKey, 'other'),
    await make(signingKey, 'event-ticket-api', 'HS384'), 'eyJhbGciOiJub25lIn0.e30.']
  for (const token of bad) await api.get('/api/events').auth(token, { type: 'bearer' }).expect(401)
  const forgedRole = await make(signingKey, 'event-ticket-api')
  await api.post('/api/events').auth(forgedRole, { type: 'bearer' }).send(eventBody).expect(403)
  now += 900000
  await api.get('/api/events').auth(valid, { type: 'bearer' }).expect(401)
})
