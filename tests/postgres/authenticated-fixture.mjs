import { isolatedDatabase, migrate } from './database.mjs'
import request from 'supertest'
import { createAuthenticatedApi } from '../../src/http/authenticated-api.ts'

export const password = 'Local test passphrase 123!'
export const user = { email: 'buyer@example.test', password }
export const signingKey = Buffer.alloc(32, 49)
export const authClock = () => Date.parse('2029-01-01T00:00:00Z')

export async function authenticatedFixture(t, options = {}) {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const api = request(createAuthenticatedApi(pool, { signingKey, clock: authClock, ...options }))
  return { pool, api }
}
