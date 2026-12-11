import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import request from 'supertest'
import pg from 'pg'
import { createLocalApi } from '../../benchmarks/phase2-api.ts'
import { PostgresStore } from '../../src/infrastructure/postgres/postgres-store.ts'
import { migrate } from './database.mjs'
import { passwords } from '../../src/auth/passwords.ts'
import { password, signingKey } from './authenticated-fixture.mjs'
import { owner } from '../contracts/repository.mjs'
import { isolatedDatabase, adminUrl } from './database.mjs'
import { apiFixture, eventBody } from './api-fixture.mjs'

async function unusedPort() {
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const { port } = socket.address()
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()))
  return port
}

async function startApi(url, stops) {
  const port = await unusedPort()
  const child = spawn(process.execPath, ['src/http/server.ts'], {
    env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: url, API_PORT: String(port), JWT_SIGNING_KEY: signingKey.toString('base64url') },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  })
  const exited = once(child, 'exit')
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await exited
  }
  stops.push(stop)
  let output = ''
  child.stderr.on('data', data => { output += data })
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for local API')), 10000)
    child.stdout.on('data', data => {
      output += data
      if (output.includes('Local ticket API listening')) {
        clearTimeout(timer)
        resolve()
      }
    })
    exited.then(() => {
      clearTimeout(timer)
      reject(new Error('Local API exited before startup: ' + output))
    }, reject)
  })
  const client = request('http://127.0.0.1:' + port)
  const login = await client.post('/api/auth/login').send({ email: 'owner@example.test', password }).expect(200)
  const token = login.body.data.accessToken
  const api = Object.fromEntries(['get', 'post'].map(method => [
    method, path => client[method](path).auth(token, { type: 'bearer' }),
  ]))
  return { api, stop }
}

test('inventory and booking history persist through two fresh API processes', { skip: !adminUrl }, async t => {
  const stops = []
  t.after(async () => {
    for (const stop of stops) await stop()
  })
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const store = new PostgresStore(pool)
  await store.createUser({ id: owner, email: 'owner@example.test' })
  await pool.query("UPDATE users SET role='ADMIN', password_hash=$2 WHERE id=$1", [owner, await passwords.hash(password)])
  const first = await startApi(pool.options.connectionString, stops)
  const event = (await first.api.post('/api/events').send({
    ...eventBody, startsAt: '2099-01-01T00:00:00Z',
  }).expect(201)).body.data
  const path = '/api/events/' + event.id
  const booked = (await first.api.post(path + '/book').send({ tickets: 3 }).expect(201)).body.data
  assert.equal((await first.api.post(path + '/book').send({ tickets: 1 }).expect(409)).body.error.code, 'INSUFFICIENT_SEATS')
  assert.equal((await first.api.get('/api/events').expect(200)).body.data[0].seats, 0)
  await first.stop()

  const second = await startApi(pool.options.connectionString, stops)
  assert.deepEqual((await second.api.get('/api/bookings/me').expect(200)).body.data, [booked])
  assert.equal((await second.api.get('/api/events').expect(200)).body.data[0].seats, 0)
  await second.api.post(path + '/add-seats').send({ seats: 2 }).expect(200)
  const cancelled = (await second.api.post('/api/bookings/' + booked.id + '/cancel').expect(200)).body.data
  assert.deepEqual(cancelled, { ...booked, status: 'cancelled' })
  await second.stop()

  const third = await startApi(pool.options.connectionString, stops)
  assert.deepEqual((await third.api.get('/api/bookings/me').expect(200)).body.data, [cancelled])
  assert.equal((await third.api.get('/api/events').expect(200)).body.data[0].seats, 5)
  await third.stop()
})

test('invalid inventory requests and empty searches never mutate persisted events', { skip: !adminUrl }, async t => {
  const { api } = await apiFixture(t)
  const created = (await api.post('/api/events').send(eventBody).expect(201)).body.data
  const path = '/api/events/' + created.id
  for (const value of [0, -1, 1.5, '1']) {
    await api.post(path + '/add-seats').send({ seats: value }).expect(400)
  }
  await api.post('/api/events/not-a-uuid/book').send({ tickets: 1 }).expect(400)
  await api.post('/api/events/90000000-0000-4000-8000-000000000001/book').send({ tickets: 1 }).expect(404)
  assert.deepEqual((await api.get('/api/events/search').query({
    name: 'concert', minPrice: created.price + 1, from: created.startsAt, to: created.startsAt,
  }).expect(200)).body.data, [])
  assert.deepEqual((await api.get('/api/events').expect(200)).body.data, [created])
})

test('a database connection refusal produces a sanitized 503', async t => {
  const port = await unusedPort()
  const pool = new pg.Pool({
    host: '127.0.0.1', port, user: 'unavailable', database: 'unavailable', connectionTimeoutMillis: 1000,
  })
  t.after(() => pool.end())
  const logged = []
  const api = request(createLocalApi(new PostgresStore(pool), { actor: owner, logError: error => logged.push(error) }))
  const response = await api.get('/api/events').expect(503)
  assert.deepEqual(response.body, {
    error: { code: 'DATABASE_UNAVAILABLE', message: 'Database temporarily unavailable' },
  })
  assert.equal(logged[0].code, 'ECONNREFUSED')
})
