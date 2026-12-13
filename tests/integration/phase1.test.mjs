import test from 'node:test'
import assert from 'node:assert/strict'
import { Events } from '../../src/events/event-service.ts'
import { Bookings } from '../../src/bookings/booking-service.ts'
import { MemoryStore } from '../../src/infrastructure/memory-store.ts'

function setup() {
  const store = new MemoryStore()
  const clock = () => 0
  const events = new Events(store, clock)
  const bookings = new Bookings(store, 'buyer', clock)
  const event = events.create({
    code: 'SHOW', name: 'Show', venue: 'Hall', category: 'Music',
    startsAt: 1000, price: 500, seats: 4,
  })
  return { events, bookings, event, store }
}

test('confirmed bookings block event deletion and cancelled history survives deletion', () => {
  const { events, bookings, event } = setup()
  const purchase = bookings.book(event.id, 2)
  assert.throws(() => events.delete(event.id), /confirmed bookings/)
  assert.equal(events.upcoming()[0].seats, 2)
  assert.deepEqual(bookings.mine(), [purchase])

  const cancelled = bookings.cancel(purchase.id)
  events.delete(event.id)
  assert.deepEqual(events.upcoming(), [])
  assert.deepEqual(bookings.mine(), [cancelled])
  assert.throws(() => bookings.book(event.id, 1), /Unknown event/)
})

test('available seats plus confirmed tickets tracks capacity through mixed operations', () => {
  const { events, bookings, event } = setup()
  let capacity = event.seats
  const otherEvent = events.create({ ...event, code: 'OTHER', seats: 5 })
  const check = () => {
    const activeTickets = bookings.mine()
      .filter(booking => booking.eventId === event.id && booking.status === 'confirmed')
      .reduce((total, booking) => total + booking.tickets, 0)
    const catalog = events.upcoming()
    const available = catalog.find(entry => entry.id === event.id).seats
    assert.ok(Number.isSafeInteger(available) && available >= 0)
    assert.equal(available + activeTickets, capacity)
    assert.deepEqual(catalog.find(entry => entry.id === otherEvent.id), otherEvent)
  }

  check()
  const first = bookings.book(event.id, 3)
  check()
  assert.throws(() => bookings.book(event.id, 2), /Insufficient seats/)
  check()
  events.addSeats(event.id, 2)
  capacity += 2
  check()
  const second = bookings.book(event.id, 3)
  check()
  bookings.cancel(first.id)
  check()
  assert.throws(() => bookings.cancel(first.id), /already cancelled/)
  check()
  events.addSeats(event.id, 1)
  capacity += 1
  bookings.cancel(second.id)
  check()
  assert.equal(events.upcoming().find(entry => entry.id === event.id).seats, 7)
})

test('rejects seat additions that would prevent a future cancellation', () => {
  const { events, bookings, event } = setup()
  const purchase = bookings.book(event.id, 4)
  assert.throws(() => events.addSeats(event.id, Number.MAX_SAFE_INTEGER), /Invalid seats/)
  assert.equal(events.upcoming()[0].seats, 0)
  assert.deepEqual(bookings.mine(), [purchase])
  bookings.cancel(purchase.id)
  assert.equal(events.upcoming()[0].seats, 4)
})

test('search defaults to upcoming events and supports one-sided bounds', () => {
  const { events, event } = setup()
  const later = events.create({ ...event, code: 'LATER', startsAt: 2000, price: 800 })
  events.create({ ...event, code: 'STARTED', startsAt: 0 })
  assert.deepEqual(events.search(), [event, later])
  assert.deepEqual(events.search({ from: 1500 }), [later])
  assert.deepEqual(events.search({ maxPrice: 500 }), [event])
})

test('rejects non-text event details and a fractional timestamp before saving', () => {
  const { events, event } = setup()
  assert.throws(() => events.update(event.id, { name: null }), /Invalid name/)
  assert.throws(() => events.update(event.id, { startsAt: 1000.5 }), /Invalid startsAt/)
  assert.deepEqual(events.upcoming(), [event])
})

test('changing event codes releases the old code and keeps the new code reserved through bookings', () => {
  const { events, bookings, event } = setup()
  const updated = events.update(event.id, { code: 'NEW' })
  const replacement = events.create({ ...event, code: 'show' })
  assert.throws(() => events.update(updated.id, { code: replacement.code }), /Duplicate code/)
  const purchase = bookings.book(updated.id, 1)
  bookings.cancel(purchase.id)
  assert.throws(() => events.create({ ...event, code: ' new ' }), /Duplicate code/)
  events.delete(updated.id)
  assert.equal(events.create({ ...event, code: 'new' }).code, 'new')
})
