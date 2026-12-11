import test from 'node:test'
import assert from 'node:assert/strict'
import { createPool } from '../../src/infrastructure/postgres/pool.ts'

test('pool config requires a PostgreSQL URL and a positive bounded pool size', async () => {
  assert.throws(() => createPool({}), /DATABASE_URL/)
  assert.throws(() => createPool({ DATABASE_URL: 'https://example.test/db' }), /DATABASE_URL/)
  const DATABASE_URL = 'postgresql://localhost/ticket_dev'
  for (const PG_POOL_MAX of ['0', '-1', '1.5', '99x', '101']) {
    assert.throws(() => createPool({ DATABASE_URL, PG_POOL_MAX }), /PG_POOL_MAX/)
  }
  const pool = createPool({ DATABASE_URL, PG_POOL_MAX: '3' })
  try {
    assert.equal(pool.options.max, 3)
    assert.equal(pool.options.connectionTimeoutMillis, 5000)
  } finally {
    await pool.end()
  }
})

test('transaction pooler mode omits direct-session startup settings', async () => {
  const DATABASE_URL = 'postgresql://runtime@example.test/tickets?sslmode=verify-full'
  assert.throws(() => createPool({ DATABASE_URL, PG_CONNECTION_MODE: 'unknown' }), /PG_CONNECTION_MODE/)
  const pool = createPool({ DATABASE_URL, PG_CONNECTION_MODE: 'transaction-pooler' })
  try {
    assert.equal(pool.options.connectionString, DATABASE_URL)
    assert.equal(pool.options.lock_timeout, undefined)
    assert.equal(pool.options.statement_timeout, undefined)
  } finally {
    await pool.end()
  }
})
