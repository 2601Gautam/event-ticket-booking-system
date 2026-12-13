import test from 'node:test'
import assert from 'node:assert/strict'
import { adminUrl } from './database.mjs'
import { authenticatedFixture, authClock, user } from './authenticated-fixture.mjs'

test('only successful registration and explicit login notify the account, even with mail unavailable', { skip: !adminUrl }, async t => {
  const notices = []
  const { api } = await authenticatedFixture(t, { accountMail: {
    accepts: () => true,
    send: async (email, message) => {
      notices.push({ email, message })
      throw Error('test provider offline')
    },
  } })
  const registration = { ...user, email: ' Buyer@EXAMPLE.test ' }
  await api.post('/api/auth/register').send(registration).expect(201)
  await api.post('/api/auth/register').send(user).expect(409)
  await api.post('/api/auth/login').send({ ...user, password: user.password + 'x' }).expect(401)
  const login = await api.post('/api/auth/login').send({ ...user, persistSession: true }).expect(200)
  await api.post('/api/auth/session').set('Cookie', login.headers['set-cookie'][0].split(';')[0]).send({}).expect(200)
  assert.deepEqual(notices, [
    { email: user.email, message: { kind: 'welcome' } },
    { email: user.email, message: { kind: 'login', at: authClock() } },
  ])
})
