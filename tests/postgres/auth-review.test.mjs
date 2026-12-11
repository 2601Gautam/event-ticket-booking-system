import test from 'node:test'
import assert from 'node:assert/strict'
import { adminUrl } from './database.mjs'
import { authenticatedFixture, user } from './authenticated-fixture.mjs'
import { eventBody } from './api-fixture.mjs'
import { passwords } from '../../src/auth/passwords.ts'

test('credential hashing uses independent salts and verifies only the matching password', async () => {
  const [first, second] = await Promise.all([passwords.hash(user.password), passwords.hash(user.password)])
  assert.match(first, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
  assert.notEqual(first, second)
  assert.equal(await passwords.verify(first, user.password), true)
  assert.equal(await passwords.verify(first, user.password + '!'), false)
})

test('concurrent first registrations produce one account and preserve bound query values', { skip: !adminUrl }, async t => {
  const { api, pool } = await authenticatedFixture(t)
  const email = "o'connor+literal@example.test"
  const responses = await Promise.all([
    api.post('/api/auth/register').send({ ...user, email }),
    api.post('/api/auth/register').send({ ...user, email: email.toUpperCase() }),
  ])
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 409])
  assert.deepEqual((await pool.query('SELECT email, role FROM users')).rows, [{ email, role: 'USER' }])
  await api.post('/api/auth/login').send({ ...user, email }).expect(200)
  await api.post('/api/auth/login').send({ ...user, email: "o'connor@example.test" }).expect(401)
})

test('malformed tokens and unauthenticated requests cannot enter any protected route', { skip: !adminUrl }, async t => {
  const { api } = await authenticatedFixture(t)
  const event = '/api/events/10000000-0000-4000-8000-000000000001'
  for (const [verb, path] of [
    ['post','/api/events'], ['get','/api/events'], ['get','/api/events/search'],
    ['put',event], ['delete',event], ['post',event+'/add-seats'], ['post',event+'/book'],
    ['get','/api/bookings/me'], ['post','/api/bookings/30000000-0000-4000-8000-000000000001/cancel'],
  ]) await api[verb](path).set('Authorization','Bearer malformed-token').expect(401)
})

test('database failures in registration and login never disclose credentials or internals', { skip: !adminUrl }, async t => {
  const { api, pool } = await authenticatedFixture(t)
  await api.post('/api/auth/register').send(user).expect(201)
  await pool.query('ALTER TABLE users RENAME TO unavailable_users')
  for (const [route, body] of [['register',{ ...user, email:'new@example.test' }], ['login',user]]) {
    const response = await api.post('/api/auth/' + route).send(body).expect(500)
    assert.deepEqual(response.body, { error: { code:'INTERNAL_ERROR', message:'An unexpected error occurred' } })
    assert.equal(response.headers['cache-control'], 'no-store')
  }
})

test('failed logins are limited by normalized account before the IP quota', { skip: !adminUrl }, async t => {
  const { api } = await authenticatedFixture(t)
  await api.post('/api/auth/register').send(user).expect(201)
  for (let i=0;i<5;i++) {
    await api.post('/api/auth/login').send({ email: i%2 ? user.email.toUpperCase() : user.email, password:user.password+'!' }).expect(401)
  }
  await api.post('/api/auth/login').send(user).expect(429)
  await api.post('/api/auth/login').send({ ...user, email:'different@example.test' }).expect(401)
})
