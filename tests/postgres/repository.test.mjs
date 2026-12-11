import test from 'node:test'
import assert from 'node:assert/strict'
import { isolatedDatabase, adminUrl } from './database.mjs'
import { migrate } from '../../src/infrastructure/postgres/migrate.ts'
import { PostgresStore } from '../../src/infrastructure/postgres/postgres-store.ts'
import { repositoryContract, event, purchase, owner, other } from '../contracts/repository.mjs'

async function fixture(t) {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const store = new PostgresStore(pool)
  await store.createUser({ id: owner, email: 'buyer@example.test' })
  assert.deepEqual(await store.findUser(owner), { id: owner, email: 'buyer@example.test' })
  return { pool, store }
}

test('PostgreSQL satisfies the shared repository contract', { skip: !adminUrl }, async t => {
  const { store } = await fixture(t)
  await repositoryContract(store)
})

test('a failed booking insert rolls back the seat change and confirmed bookings block deletion', { skip: !adminUrl }, async t => {
  const { pool, store } = await fixture(t)
  await store.save(event)
  await assert.rejects(store.commitBooking({ ...event, seats: 2 }, { ...purchase, userId: other }),
    { constraint: 'bookings_user_id_fkey' })
  assert.deepEqual(await store.findEvent(event.id), event)
  assert.equal(await store.findBooking(purchase.id), undefined)
  await store.commitBooking({ ...event, seats: 2 }, purchase)
  await assert.rejects(store.remove(event.id), { code: 'EVENT_HAS_BOOKINGS' })
  assert.equal((await store.findEvent(event.id)).seats, 2)
  await store.commitBooking(event, { ...purchase, status: 'cancelled' })
  await store.remove(event.id)
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM events')).rows[0].count, 1)
  assert.equal((await store.findBooking(purchase.id)).status, 'cancelled')
})

test('a stale purchase cannot overwrite inventory committed by another writer', { skip: !adminUrl }, async t => {
  const { store } = await fixture(t)
  await store.save(event)
  const attempts = await Promise.allSettled([
    store.commitBooking({ ...event, seats: 2 }, purchase),
    store.commitBooking({ ...event, seats: 2 }, { ...purchase, id: other }),
  ])
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(attempts.find(result => result.status === 'rejected').reason.code, 'STALE_INVENTORY')
  assert.equal((await store.findEvent(event.id)).seats, 2)
  assert.equal(await store.confirmedTickets(event.id), 2)
})
