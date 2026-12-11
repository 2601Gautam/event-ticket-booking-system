import request from 'supertest'
import { migrate } from '../../src/infrastructure/postgres/migrate.ts'
import { PostgresStore } from '../../src/infrastructure/postgres/postgres-store.ts'
import { createLocalApi } from '../../src/http/local-api.ts'
import { isolatedDatabase } from './database.mjs'
import { owner, other } from '../contracts/repository.mjs'

export const eventBody = {
  code: 'LIVE', name: 'Summer 100% Concert', venue: 'Main Hall', category: 'Music',
  startsAt: '2030-01-02T01:30:00+05:30', price: 1200, seats: 3,
}

export async function apiFixture(t) {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const store = new PostgresStore(pool)
  await store.createUser({ id: owner, email: 'owner@example.test' })
  await store.createUser({ id: other, email: 'other@example.test' })
  const logged = []
  const client = actor => request(createLocalApi(store, {
    actor, clock: () => Date.parse('2029-01-01T00:00:00Z'), logError: error => logged.push(error),
  }))
  return { pool, store, logged, api: client(owner), otherApi: client(other) }
}
