import test from 'node:test'
import assert from 'node:assert/strict'
import { localWorkloadUrl } from '../../src/infrastructure/postgres/database-target.ts'

const local = 'postgresql://local@127.0.0.1:5434/postgres'
for (const key of ['PG_TEST_ADMIN_URL', 'PG_BENCH_ADMIN_URL']) {
  test(key + ' rejects hosted endpoints, redirects, and production mode', () => {
    assert.equal(localWorkloadUrl({ [key]: local }, key), local)
    assert.throws(() => localWorkloadUrl({ [key]: local, NODE_ENV: 'production' }, key), /production/)
    for (const url of [
      'postgresql://user@production.example/postgres',
      'postgresql://user@example.neon.tech/postgres',
      local + '?host=production.example',
      'postgresql://local@127.0.0.1:5434/ticket_dev',
      'http://127.0.0.1/postgres',
    ]) {
      assert.throws(() => localWorkloadUrl({ [key]: url }, key), /local PostgreSQL/)
    }
    assert.throws(() => localWorkloadUrl({ DATABASE_URL: local }, key), new RegExp(key))
  })
}
