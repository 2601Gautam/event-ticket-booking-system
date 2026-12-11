import test from 'node:test'
import assert from 'node:assert/strict'
import { Bookings } from './bookings.ts'
import { Events } from './events.ts'
import { MemoryStore } from './memory-store.ts'

const now = Date.UTC(2030, 0, 1)
const clock = () => now

function setup(startsAt = now + 1000, price = 250) {
  const store = new MemoryStore()
  const events = new Events(store, clock)
  const event = events.create({
    code: 'LIVE', name: 'Live Music', venue: 'Main Hall', category: 'Music',
    startsAt, price, seats: 3,
  })
  return { store, events, event, bookings: new Bookings(store, 'buyer', clock) }
}

test('books one or multiple tickets and records the purchase', () => {
  const { events, event, bookings } = setup()
  const first = bookings.book(event.id, 1)
  assert.ok(first.id)
  assert.deepEqual(first, {
    id: first.id, eventId: event.id, userId: 'buyer', tickets: 1,
    totalPrice: 250, bookedAt: now, status: 'confirmed',
  })
  assert.equal(events.upcoming()[0].seats, 2)
  const second = bookings.book(event.id, 2)
  assert.notEqual(second.id, first.id)
  assert.equal(second.totalPrice, 500)
  assert.equal(events.upcoming()[0].seats, 0)
})

test('rejects invalid quantities and insufficient seats without changing inventory', () => {
  const { events, event, bookings } = setup()
  for (const quantity of [0, -1, 1.5, NaN, Infinity, '1']) {
    assert.throws(() => bookings.book(event.id, quantity), /Invalid ticket quantity/)
    assert.equal(events.upcoming()[0].seats, 3)
  }
  assert.throws(() => bookings.book(event.id, 4), /Insufficient seats/)
  assert.equal(events.upcoming()[0].seats, 3)
})

test('rejects bookings for past events and at the start instant', () => {
  for (const startsAt of [now - 1, now]) {
    const { store, event, bookings } = setup(startsAt)
    assert.throws(() => bookings.book(event.id, 1), /Event has started/)
    assert.equal(store.findEvent(event.id).seats, 3)
  }
})

test('rejects totals outside the safe integer range without deducting seats', () => {
  const { events, event, bookings } = setup(now + 1, Number.MAX_SAFE_INTEGER)
  assert.throws(() => bookings.book(event.id, 2), /Booking total out of range/)
  assert.equal(events.upcoming()[0].seats, 3)
})

test('lists only the acting user’s purchases and preserves the booked total', () => {
  const { store, events, event, bookings } = setup()
  const first = bookings.book(event.id, 2)
  events.update(event.id, { price: 900 })
  const otherBuyer = new Bookings(store, 'other-buyer', clock)
  const second = otherBuyer.book(event.id, 1)

  assert.throws(() => bookings.book(event.id, 1), /Insufficient seats/)
  assert.deepEqual(bookings.mine(), [first])
  assert.deepEqual(otherBuyer.mine(), [second])
  assert.equal(bookings.mine()[0].totalPrice, 500)
  assert.equal(bookings.mine()[0].status, 'confirmed')
  assert.equal(second.totalPrice, 900)
  assert.deepEqual(new Bookings(store, 'new-buyer', clock).mine(), [])
})

test('cancels a booking, restores inventory, and keeps the original purchase in history', () => {
  const { events, event, bookings } = setup()
  const purchase = bookings.book(event.id, 2)
  events.addSeats(event.id, 4)
  const cancelled = { ...purchase, status: 'cancelled' }

  assert.deepEqual(bookings.cancel(purchase.id), cancelled)
  assert.deepEqual(bookings.mine(), [cancelled])
  assert.equal(events.upcoming()[0].seats, 7)
})
