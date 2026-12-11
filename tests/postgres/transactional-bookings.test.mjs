import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { isolatedDatabase, adminUrl } from './database.mjs'
import { migrate } from '../../src/infrastructure/postgres/migrate.ts'
import { PostgresStore } from '../../src/infrastructure/postgres/postgres-store.ts'
import { TransactionalBookings } from '../../src/bookings/transactional-bookings.ts'
import { event, owner, other } from '../contracts/repository.mjs'

async function fixture(t) {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const store = new PostgresStore(pool)
  await store.createUser({ id: owner, email: 'owner@example.test' })
  await store.createUser({ id: other, email: 'other@example.test' })
  await store.save(event)
  const now = event.startsAt - 1
  const bookings = new TransactionalBookings(store, owner, () => now)
  return { pool, store, bookings, now }
}

test('books atomically and preserves the historical price after an event edit', { skip: !adminUrl }, async t => {
  const { bookings, store, now } = await fixture(t)
  const first = await bookings.book(event.id, 2)
  assert.deepEqual(first, {
    id: first.id, eventId: event.id, userId: owner, tickets: 2,
    totalPrice: 9007199254740990, bookedAt: now, status: 'confirmed',
  })
  const after = await store.findEvent(event.id)
  assert.equal(after.seats, 2)
  await store.save({ ...after, price: 300 })
  const second = await bookings.book(event.id, 1)
  assert.equal(second.totalPrice, 300)
  assert.deepEqual(await store.findBooking(first.id), first)
  assert.equal((await store.findEvent(event.id)).seats, 1)
})

test('invalid, insufficient and started purchases leave the database unchanged', { skip: !adminUrl }, async t => {
  const { bookings, store } = await fixture(t)
  for (const quantity of [0, -1, 1.5, Infinity, '2']) {
    await assert.rejects(bookings.book(event.id, quantity), { code: 'INVALID_INPUT' })
  }
  await assert.rejects(bookings.book(event.id, 5), { code: 'INSUFFICIENT_SEATS' })
  for (const time of [event.startsAt, event.startsAt + 1]) {
    const later = new TransactionalBookings(store, owner, () => time)
    await assert.rejects(later.book(event.id, 1), { code: 'EVENT_STARTED' })
  }
  await assert.rejects(bookings.book(randomUUID(), 1), { code: 'EVENT_NOT_FOUND' })
  assert.deepEqual(await store.bookingsFor(owner), [])
  assert.deepEqual(await store.findEvent(event.id), event)
})

test('a booking foreign-key violation rolls back an inventory deduction', { skip: !adminUrl }, async t => {
  const { store, now } = await fixture(t)
  const missingOwner = randomUUID()
  const bookings = new TransactionalBookings(store, missingOwner, () => now)
  await assert.rejects(bookings.book(event.id, 2), { constraint: 'bookings_user_id_fkey' })
  assert.deepEqual(await store.findEvent(event.id), event)
  assert.deepEqual(await store.bookingsFor(missingOwner), [])
  assert.equal((await new TransactionalBookings(store, owner, () => now).book(event.id, 1)).tickets, 1)
})

test('a database exception after deduction rolls back both booking writes', { skip: !adminUrl }, async t => {
  const { pool, store, bookings } = await fixture(t)
  await pool.query(`CREATE FUNCTION fail_booking_insert() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF (SELECT seats FROM events WHERE id = NEW.event_id) <> 2 THEN
        RAISE EXCEPTION 'deduction was not visible in the booking transaction';
      END IF;
      RAISE EXCEPTION 'injected booking insert failure';
    END;
    $$;
    CREATE TRIGGER fail_booking_insert BEFORE INSERT ON bookings
    FOR EACH ROW EXECUTE FUNCTION fail_booking_insert()`)
  await assert.rejects(bookings.book(event.id, 2), /injected booking insert failure/)
  assert.deepEqual(await store.findEvent(event.id), event)
  assert.deepEqual(await store.bookingsFor(owner), [])
})
