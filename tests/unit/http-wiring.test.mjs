import test from 'node:test'
import assert from 'node:assert/strict'
import { createApi } from '../../src/http/app.ts'

test('the runtime HTTP factory rejects missing authentication wiring', () => {
  assert.throws(() => createApi({ events: {}, bookings: () => ({}), security: null }), /Authentication wiring is required/)
})
