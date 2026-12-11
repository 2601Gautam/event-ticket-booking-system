import test from 'node:test'
import assert from 'node:assert/strict'
import { createEngine, EngineError } from '../../src/index.ts'

test('the composition root shares inventory and injects clock, identity, and IDs', () => {
  let now = 10
  const { events, bookings } = createEngine({
    userId: 'owner', clock: () => now,
    nextEventId: () => 'event-1', nextBookingId: () => 'booking-1',
  })
  const event = events.create({
    code: 'SHOW', name: 'Show', venue: 'Hall', category: 'Music',
    startsAt: 20, price: 500, seats: 1,
  })
  assert.equal(event.id, 'event-1')
  assert.deepEqual(bookings.book(event.id, 1), {
    id: 'booking-1', eventId: event.id, userId: 'owner',
    tickets: 1, totalPrice: 500, bookedAt: 10, status: 'confirmed',
  })
  now = 20
  assert.throws(() => bookings.cancel('booking-1'), { code: 'EVENT_STARTED' })
  assert.equal(bookings.mine()[0].status, 'confirmed')
  assert.deepEqual(events.upcoming(), [])
})

test('composition rejects an empty user with a stable error code', () => {
  assert.throws(() => createEngine({ userId: ' ' }),
    error => error instanceof EngineError && error.code === 'INVALID_INPUT')
})

test('repeated injected IDs cannot overwrite existing events or purchases', () => {
  const { events, bookings } = createEngine({
    userId: 'owner', clock: () => 0,
    nextEventId: () => 'event', nextBookingId: () => 'booking',
  })
  const event = events.create({
    code: 'A', name: 'Show', venue: 'Hall', category: 'Music', startsAt: 100, price: 100, seats: 2,
  })
  assert.throws(() => events.create({ ...event, code: 'B' }), { code: 'DUPLICATE_ID' })
  const first = bookings.book(event.id, 1)
  assert.throws(() => bookings.book(event.id, 1), { code: 'DUPLICATE_ID' })
  assert.equal(events.upcoming()[0].seats, 1)
  assert.deepEqual(bookings.mine(), [first])
})
