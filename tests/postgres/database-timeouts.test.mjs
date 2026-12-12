import { once } from 'node:events'
import { inTransaction } from '../../src/infrastructure/postgres/transaction.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { adminUrl } from './database.mjs'
import { apiFixture, eventBody } from './api-fixture.mjs'
import { owner } from '../contracts/repository.mjs'
import { createPool } from '../../src/infrastructure/postgres/pool.ts'
import { PostgresStore } from '../../src/infrastructure/postgres/postgres-store.ts'
import { createLocalApi } from '../../benchmarks/phase2-api.ts'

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

test('statement timeout rolls back the deduction and the pool remains usable', { skip: !adminUrl }, async t => {
  let bounded
  t.after(() => bounded?.end())
  const { api, pool, store } = await apiFixture(t)
  const event = (await api.post('/api/events').send(eventBody).expect(201)).body.data
  await pool.query(`CREATE FUNCTION slow_booking_insert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(2); RETURN NEW; END;
    $$;
    CREATE TRIGGER slow_booking BEFORE INSERT ON bookings FOR EACH ROW EXECUTE FUNCTION slow_booking_insert()`)
  bounded = createPool({
    DATABASE_URL: pool.options.connectionString, PG_POOL_MAX: '1', PG_STATEMENT_TIMEOUT_MS: '250',
  })
  const client = request(createLocalApi(new PostgresStore(bounded), {
    actor: owner, clock: () => Date.parse('2029-01-01T00:00:00Z'), logError: () => {},
  }))
  const path = '/api/events/' + event.id + '/book'
  const response = await client.post(path).send({ tickets: 1 }).expect(503)
  assert.equal(response.body.error.code, 'DATABASE_BUSY')
  assert.equal((await store.findEvent(event.id)).seats, 3)
  assert.deepEqual(await store.bookingsFor(owner), [])
  await pool.query('DROP TRIGGER slow_booking ON bookings')
  await client.post(path).send({ tickets: 1 }).expect(201)
})

test('idle transaction termination rolls back and discards the dead connection', { skip: !adminUrl }, async t => {
  let bounded
  t.after(() => bounded?.end())
  const { pool } = await apiFixture(t)
  bounded = createPool({
    DATABASE_URL: pool.options.connectionString, PG_POOL_MAX: '1', PG_IDLE_TRANSACTION_TIMEOUT_MS: '100',
  })
  assert.equal((await bounded.query('SHOW idle_in_transaction_session_timeout')).rows[0].idle_in_transaction_session_timeout, '100ms')
  await assert.rejects(inTransaction(bounded, async client => {
    const terminated = once(client, 'error')
    await client.query('INSERT INTO users (id, email) VALUES ($1, $2)', [
      '90000000-0000-4000-8000-000000000001', 'timeout@example.test',
    ])
    await terminated
  }), { code: '25P03' })
  assert.equal((await bounded.query("SELECT count(*)::int AS count FROM users WHERE email = 'timeout@example.test'")).rows[0].count, 0)
})

test('pool queue saturation returns 503 and a later read succeeds after release', { skip: !adminUrl }, async t => {
  let bounded
  t.after(() => bounded?.end())
  const { pool } = await apiFixture(t)
  bounded = createPool({ DATABASE_URL: pool.options.connectionString, PG_POOL_MAX: '1' })
  const api = request(createLocalApi(new PostgresStore(bounded), {
    actor: owner, clock: () => Date.parse('2029-01-01T00:00:00Z'), logError: () => {},
  }))
  const held = await bounded.connect()
  bounded.options.connectionTimeoutMillis = 100
  try {
    const response = await api.get('/api/events').expect(503)
    assert.equal(response.body.error.code, 'DATABASE_BUSY')
    assert.equal(bounded.waitingCount, 0)
  } finally {
    held.release()
  }
  await api.get('/api/events').expect(200)
})
