import { EventEmitter } from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import { inTransaction } from '../../src/infrastructure/postgres/transaction.ts'

test('a failed rollback discards the client and preserves the original error', async () => {
  const calls = []
  const client = Object.assign(new EventEmitter(), {
    async query(sql) {
      calls.push(sql)
      if (sql === 'ROLLBACK') throw new Error('connection lost')
    },
    release(discard) { calls.push(discard) },
  })
  const original = new Error('write failed')
  await assert.rejects(inTransaction({ connect: async () => client }, async () => {
    throw original
  }), error => error === original)
  assert.deepEqual(calls, ['BEGIN ISOLATION LEVEL READ COMMITTED', 'ROLLBACK', true])
})
