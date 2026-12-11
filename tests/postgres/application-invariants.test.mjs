import test from 'node:test'
import assert from 'node:assert/strict'
import { isolatedDatabase, adminUrl } from './database.mjs'
import { migrate } from '../../src/infrastructure/postgres/migrate.ts'
import { PostgresStore } from '../../src/infrastructure/postgres/postgres-store.ts'
import { TransactionalEvents } from '../../src/events/transactional-events.ts'
import { TransactionalBookings } from '../../src/bookings/transactional-bookings.ts'
import { event, owner, purchase } from '../contracts/repository.mjs'

async function fixture(t) {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const store = new PostgresStore(pool)
  await store.createUser({ id: owner, email: 'owner@example.test' })
  const clock = () => event.startsAt - 1
  return {
    pool, store, catalog: new TransactionalEvents(store, clock, () => event.id),
    bookings: new TransactionalBookings(store, owner, clock, () => purchase.id),
  }
}

test('catalog and booking use cases preserve capacity when mutations overlap', { skip: !adminUrl }, async t => {
  const { store, catalog, bookings } = await fixture(t)
  const created = await catalog.create({ ...event, price: 300 })
  const [booked] = await Promise.all([bookings.book(created.id, 2), catalog.addSeats(created.id, 3)])
  async function check(capacity, available, confirmed) {
    const snapshot = await store.findEvent(created.id)
    const tickets = await store.confirmedTickets(created.id)
    assert.equal(snapshot.seats, available)
    assert.equal(tickets, confirmed)
    assert.equal(snapshot.seats + tickets, capacity)
  }
  await check(7, 5, 2)
  await assert.rejects(catalog.addSeats(created.id, 0), { code: 'INVALID_INPUT' })
  await assert.rejects(catalog.addSeats(created.id, Number.MAX_SAFE_INTEGER), { code: 'INVALID_INPUT' })
  await assert.rejects(catalog.delete(created.id), { code: 'EVENT_HAS_BOOKINGS' })
  await check(7, 5, 2)
  await Promise.all([catalog.update(created.id, { price: 999 }), bookings.cancel(booked.id)])
  await check(7, 7, 0)
  assert.equal((await store.findEvent(created.id)).price, 999)
  assert.equal((await store.findBooking(booked.id)).totalPrice, 600)
})

test('a failure after the booking status write rolls back both changes', { skip: !adminUrl }, async t => {
  const { pool, store, catalog, bookings } = await fixture(t)
  const created = await catalog.create(event)
  const bought = await bookings.book(created.id, 2)
  await pool.query(`CREATE FUNCTION verify_cancel_then_fail() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.status <> 'cancelled' OR (SELECT seats FROM events WHERE id = NEW.event_id) <> 4 THEN
        RAISE EXCEPTION 'cancellation writes were not applied in order';
      END IF;
      RAISE EXCEPTION 'injected failure after status update';
    END;
    $$;
    CREATE TRIGGER verify_cancel_then_fail AFTER UPDATE ON bookings
    FOR EACH ROW EXECUTE FUNCTION verify_cancel_then_fail()`)
  await assert.rejects(bookings.cancel(bought.id), /injected failure after status update/)
  assert.deepEqual(await store.findBooking(bought.id), bought)
  assert.equal((await store.findEvent(created.id)).seats, 2)
  assert.equal(await store.confirmedTickets(created.id), 2)
})
