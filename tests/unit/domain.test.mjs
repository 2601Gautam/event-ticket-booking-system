import test from 'node:test'
import assert from 'node:assert/strict'
import { reserveAddedSeats, validateEvent, validateSeatAddition } from '../../src/events/event.ts'
import { cancelPurchase, purchaseTotal } from '../../src/bookings/booking.ts'

const event = Object.freeze({
  id: 'event', code: ' LIVE ', name: 'Live', venue: 'Hall', category: 'Music',
  startsAt: 100, price: 300, seats: 2,
})

test('event validation normalizes the code without changing the input', () => {
  const result = validateEvent(event)
  assert.equal(result.code, 'LIVE')
  assert.equal(event.code, ' LIVE ')
  assert.ok(Object.isFrozen(result))
})

test('booking policy calculates totals and restores seats without mutating snapshots', () => {
  const totalPrice = purchaseTotal(event, 2, 99)
  assert.equal(totalPrice, 600)
  const booking = Object.freeze({
    id: 'booking', eventId: event.id, userId: 'buyer', tickets: 2,
    totalPrice, bookedAt: 99, status: 'confirmed',
  })
  const updated = cancelPurchase(event, booking, 99)
  assert.deepEqual(updated.booking, { ...booking, status: 'cancelled' })
  assert.equal(updated.event.seats, 4)
  assert.equal(booking.status, 'confirmed')
  assert.equal(event.seats, 2)
})

test('domain rejects overflow, invalid quantities and the exact start boundary', () => {
  assert.throws(() => purchaseTotal({ ...event, price: Number.MAX_SAFE_INTEGER }, 2, 99),
    { code: 'CAPACITY_OUT_OF_RANGE' })
  assert.throws(() => purchaseTotal(event, 1, event.startsAt), { code: 'EVENT_STARTED' })
  for (const count of [0, -1, 1.5, Infinity]) {
    assert.throws(() => validateSeatAddition(count), { code: 'INVALID_INPUT' })
  }
  assert.throws(() => reserveAddedSeats(event, Number.MAX_SAFE_INTEGER - 2, 1), { code: 'INVALID_INPUT' })
  assert.equal(reserveAddedSeats(event, 3, 2).seats, 5)
  assert.equal(event.seats, 2)
})
