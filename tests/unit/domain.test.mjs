import test from 'node:test'
import assert from 'node:assert/strict'
import { validateEvent } from '../../src/events/event.ts'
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
