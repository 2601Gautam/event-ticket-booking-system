import test from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { adminUrl } from './database.mjs'
import { apiFixture, eventBody } from './api-fixture.mjs'
import { owner } from '../contracts/repository.mjs'
import { createPool } from '../../src/infrastructure/postgres/pool.ts'
import { PostgresStore } from '../../src/infrastructure/postgres/postgres-store.ts'
import { createLocalApi } from '../../src/http/local-api.ts'

test('a blocked purchase times out, rolls back and releases its pooled connection', { skip: !adminUrl }, async t => {
  let constrainedPool
  t.after(() => constrainedPool?.end())
  const { api, pool, store } = await apiFixture(t)
  const event = (await api.post('/api/events').send(eventBody).expect(201)).body.data
  constrainedPool = createPool({
    DATABASE_URL: pool.options.connectionString, PG_POOL_MAX: '1',
    PG_LOCK_TIMEOUT_MS: '100', PG_STATEMENT_TIMEOUT_MS: '5000',
  })
  const settings = await constrainedPool.query(`SELECT current_setting('lock_timeout') AS lock,
    current_setting('statement_timeout') AS statement`)
  assert.deepEqual(settings.rows[0], { lock: '100ms', statement: '5s' })
  const boundedApi = request(createLocalApi(new PostgresStore(constrainedPool), {
    actor: owner, clock: () => Date.parse('2029-01-01T00:00:00Z'), logError: () => {},
  }))
  const path = '/api/events/' + event.id + '/book'
  const blocker = await pool.connect()
  try {
    await blocker.query('BEGIN')
    await blocker.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [event.id])
    const response = await boundedApi.post(path).send({ tickets: 1 }).expect(503)
    assert.equal(response.body.error.code, 'DATABASE_BUSY')
    assert.equal((await store.findEvent(event.id)).seats, 3)
    assert.deepEqual(await store.bookingsFor(owner), [])
  } finally {
    await blocker.query('ROLLBACK')
    blocker.release()
  }
  await boundedApi.post(path).send({ tickets: 1 }).expect(201)
  assert.equal((await store.findEvent(event.id)).seats, 2)
})
