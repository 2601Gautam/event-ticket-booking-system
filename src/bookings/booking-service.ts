import { randomUUID } from 'node:crypto'
import { EngineError } from '../shared/engine-error.ts'
import type { Event } from '../events/event.ts'
import { cancelPurchase, purchaseTotal, requireCancellationOwner } from './booking.ts'
import type { Booking } from './booking.ts'
import type { BookingRepository } from './booking-repository.ts'

export class Bookings {
  private readonly store: BookingRepository
  private readonly userId: string
  private readonly clock: () => number

  private readonly nextId: () => string

  constructor(store: BookingRepository, userId: string, clock = Date.now, nextId: () => string = randomUUID) {
    this.store = store
    this.userId = userId
    this.clock = clock
    this.nextId = nextId
  }

  private requireEvent(id: string): Event {
    const event = this.store.findEvent(id)
    if (!event) throw new EngineError('EVENT_NOT_FOUND', 'Unknown event')
    return event
  }

  mine(): Booking[] {
    return this.store.bookingsFor(this.userId)
  }

  cancel(bookingId: string): Booking {
    const booking = this.store.findBooking(bookingId)
    if (!booking) throw new EngineError('BOOKING_NOT_FOUND', 'Unknown booking')
    requireCancellationOwner(booking, this.userId)
    const event = this.requireEvent(booking.eventId)
    const change = cancelPurchase(event, booking, this.clock())
    this.store.commitBooking(change.event, change.booking)
    return change.booking
  }

  book(eventId: string, tickets: number): Booking {
    const event = this.requireEvent(eventId)

    const bookedAt = this.clock()
    const totalPrice = purchaseTotal(event, tickets, bookedAt)

    const id = this.nextId()
    if (this.store.findBooking(id)) throw new EngineError('DUPLICATE_ID', 'Booking ID already exists')
    const booking: Booking = Object.freeze({
      id,
      eventId,
      userId: this.userId,
      tickets,
      totalPrice,
      bookedAt,
      status: 'confirmed',
    })
    this.store.commitBooking({ ...event, seats: event.seats - tickets }, booking)
    return booking
  }
}
