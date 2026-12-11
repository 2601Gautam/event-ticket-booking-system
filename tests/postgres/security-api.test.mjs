import test from 'node:test'
import assert from 'node:assert/strict'
import { adminUrl } from './database.mjs'
import { authenticatedFixture, user } from './authenticated-fixture.mjs'

test('security headers, exact CORS allowlist and rate limits protect auth routes', { skip: !adminUrl }, async t => {
  const origin = 'https://client.example.test'
  const { api } = await authenticatedFixture(t, { origins: [origin], authAttemptLimit: 2 })
  await api.options('/api/events').set('Origin', origin)
    .set('Access-Control-Request-Method', 'GET').set('Access-Control-Request-Headers', 'Authorization')
    .expect('Access-Control-Allow-Origin', origin).expect('Access-Control-Allow-Headers', /Authorization/i).expect(204)
  await api.get('/api/events').set('Origin', 'https://evil.example.test').expect(403)
  const first = await api.post('/api/auth/login').set('Origin', origin).send(user)
    .expect('X-Content-Type-Options', 'nosniff').expect('Content-Security-Policy', /default-src/)
    .expect('Access-Control-Allow-Origin', origin).expect('Cache-Control', 'no-store').expect(401)
  assert.equal(first.headers['x-powered-by'], undefined)
  await api.post('/api/auth/login').set('X-Forwarded-For', '192.0.2.12').send(user).expect(401)
  const blocked = await api.post('/api/auth/login').set('X-Forwarded-For', '192.0.2.13').send(user).expect(429)
  assert.equal(blocked.body.error.code, 'AUTH_RATE_LIMITED')
  assert.ok(blocked.headers['retry-after'])
})
