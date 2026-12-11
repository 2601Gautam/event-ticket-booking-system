import { EngineError } from '../shared/engine-error.ts'
import { isUpcoming } from '../events/event.ts'
import type { Event } from '../events/event.ts'

export type Booking = Readonly<{
  id: string
  eventId: string
  userId: string
  tickets: number
  totalPrice: number
  bookedAt: number
  status: 'confirmed' | 'cancelled'
}>

export function requireCancellationOwner(booking: Booking, userId: string): void {
  if (booking.userId !== userId) throw new EngineError('BOOKING_FORBIDDEN', 'Booking belongs to another user')
  if (booking.status === 'cancelled') throw new EngineError('BOOKING_CANCELLED', 'Booking already cancelled')
}

export function cancelPurchase(event: Event, booking: Booking, now: number) {
  requireEventNotStarted(event, now)
  const seats = event.seats + booking.tickets
  if (!Number.isSafeInteger(seats)) throw new EngineError('CAPACITY_OUT_OF_RANGE', 'Seat count out of range')
  const cancelled: Booking = Object.freeze({ ...booking, status: 'cancelled' })
  return { event: { ...event, seats }, booking: cancelled }
}

export function purchaseTotal(event: Event, tickets: number, bookedAt: number): number {
  if (!Number.isSafeInteger(tickets) || tickets < 1) throw new EngineError('INVALID_INPUT', 'Invalid ticket quantity')
  requireEventNotStarted(event, bookedAt)
  if (tickets > event.seats) throw new EngineError('INSUFFICIENT_SEATS', 'Insufficient seats')

  const total = event.price * tickets
  if (!Number.isSafeInteger(total)) throw new EngineError('CAPACITY_OUT_OF_RANGE', 'Booking total out of range')
  return total
}

function requireEventNotStarted(event: Event, time: number): void {
  if (!isUpcoming(event, time)) throw new EngineError('EVENT_STARTED', 'Event has started')
}
