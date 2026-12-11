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
