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
