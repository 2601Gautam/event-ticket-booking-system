import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { adminUrl } from './database.mjs'
import { authenticatedFixture, user } from './authenticated-fixture.mjs'
import { eventBody } from './api-fixture.mjs'

const run = promisify(execFile)
test('operator provisioning creates a new admin and refuses to promote a registered user', { skip: !adminUrl }, async t => {
  const { api, pool } = await authenticatedFixture(t)
  await api.post('/api/auth/register').send(user).expect(201)
  const provision = email => run(process.execPath, ['src/infrastructure/postgres/provision-admin.ts'], {
    env: { ...process.env, DIRECT_URL: pool.options.connectionString, ADMIN_EMAIL: email, ADMIN_PASSWORD: user.password },
  })
  await assert.rejects(provision(user.email), error => {
    assert.match(error.stderr, /already exists/)
    assert.ok(!error.stderr.includes(user.password))
    return true
  })
  const admin = 'admin@example.test'
  const result = await provision(admin)
  assert.ok(!result.stdout.includes(user.password))
  assert.deepEqual((await pool.query('SELECT role FROM users ORDER BY email')).rows, [{ role: 'ADMIN' }, { role: 'USER' }])
  const login = await api.post('/api/auth/login').send({ ...user, email: admin }).expect(200)
  await api.post('/api/events').auth(login.body.data.accessToken, { type: 'bearer' }).send(eventBody).expect(201)
})
