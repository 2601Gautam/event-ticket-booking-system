import test from 'node:test'
import assert from 'node:assert/strict'
import { adminUrl } from './database.mjs'
import { authenticatedFixture, user } from './authenticated-fixture.mjs'

test('registration hashes the password and assigns USER; email is unique regardless of case', { skip: !adminUrl }, async t => {
  const { api, pool } = await authenticatedFixture(t)
  await api.post('/api/auth/register').send({ ...user, role: 'ADMIN' }).expect(400)
  await api.post('/api/auth/register').send({ ...user, password: 'short' }).expect(400)
  const registered = await api.post('/api/auth/register').send({ ...user, email: ' Buyer@Example.test ' }).expect(201)
  assert.deepEqual(Object.keys(registered.body.data).sort(), ['email', 'id', 'role'])
  assert.equal(registered.body.data.email, user.email)
  assert.equal(registered.body.data.role, 'USER')
  const outcomes = await Promise.all([
    api.post('/api/auth/register').send(user),
    api.post('/api/auth/register').send({ ...user, email: 'BUYER@example.test' }),
  ])
  assert.deepEqual(outcomes.map(response => response.status), [409, 409])
  const { rows: [row] } = await pool.query('SELECT password_hash, role FROM users')
  assert.match(row.password_hash, /^\$argon2id\$/)
  assert.equal(row.role, 'USER')
})

test('login issues a bearer token and treats missing accounts and bad passwords alike', { skip: !adminUrl }, async t => {
  const { api } = await authenticatedFixture(t)
  await api.post('/api/auth/register').send(user).expect(201)
  const bad = await api.post('/api/auth/login').send({ ...user, password: 'wrong but long password' }).expect(401)
  const unknown = await api.post('/api/auth/login').send({ ...user, email: 'unknown@example.test' }).expect(401)
  assert.deepEqual(bad.body, unknown.body)
  const response = await api.post('/api/auth/login').send(user).expect('Cache-Control', 'no-store').expect(200)
  assert.equal(response.body.data.tokenType, 'Bearer')
  assert.equal(response.body.data.expiresIn, 900)
  assert.match(response.body.data.accessToken, /^[\w-]+\.[\w-]+\.[\w-]+$/)
  assert.equal(response.headers['set-cookie'], undefined)
})

test('browser login restores a verified session across reload without extending JWT expiry', { skip: !adminUrl }, async t => {
  let now = Date.parse('2029-01-01T00:00:00Z')
  const origin = 'https://web.example.test'
  const { api } = await authenticatedFixture(t, { clock: () => now, origins: [origin], secureSessionCookie: true })
  await api.post('/api/auth/register').send(user).expect(201)
  const login = await api.post('/api/auth/login').set('Origin', origin)
    .send({ ...user, persistSession: true }).expect(200).expect('Access-Control-Allow-Credentials', 'true')
  const cookie = login.headers['set-cookie'][0]
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /Secure/)
  assert.match(cookie, /Path=\/api\/auth/)
  assert.match(cookie, /Max-Age=900/)
  const session = cookie.split(';')[0]
  await api.get('/api/events').set('Cookie', session).expect(401)
  await api.post('/api/auth/session').set('Origin', 'https://evil.example.test').set('Cookie', session).send({}).expect(403)
  await api.post('/api/auth/session').set('Cookie', session).type('form').send('unused=1').expect(415)
  now += 60_000
  const restored = await api.post('/api/auth/session').set('Origin', origin)
    .set('Cookie', session).send({}).expect('Cache-Control', 'no-store').expect(200)
  assert.equal(restored.body.data.actor.email, user.email)
  assert.equal(restored.body.data.accessToken, login.body.data.accessToken)
  assert.equal(restored.body.data.expiresIn, 840)
  const logout = await api.post('/api/auth/logout').set('Origin', origin).set('Cookie', session).send({}).expect(204)
  assert.match(logout.headers['set-cookie'][0], /Expires=Thu, 01 Jan 1970/)
  now += 840_000
  await api.post('/api/auth/session').set('Cookie', session).send({}).expect(401)
  await api.post('/api/auth/session').send({}).expect(401)
})
