import type { ReadWindow } from '../shared/read-window.ts'
import { randomUUID } from 'node:crypto'
import { EngineError } from '../shared/engine-error.ts'
import { cancelPurchase, purchaseTotal, requireCancellationOwner } from './booking.ts'
import type { Booking } from './booking.ts'
import type { TransactionalBookingRepository } from './transactional-booking-repository.ts'

export class TransactionalBookings {
  private readonly repository: TransactionalBookingRepository
  private readonly userId: string
  private readonly clock: () => number
  private readonly nextId: () => string

  constructor(
    repository: TransactionalBookingRepository, userId: string,
    clock = Date.now, nextId: () => string = randomUUID,
  ) {
    this.repository = repository
    this.userId = userId
    this.clock = clock
    this.nextId = nextId
  }

  mine(window?: ReadWindow): Promise<Booking[]> {
    return this.repository.bookingsFor(this.userId, window)
  }

  async cancel(bookingId: string): Promise<Booking> {
    return this.repository.withBookingTransaction(async transaction => {
      const reference = await transaction.findBooking(bookingId)
      if (!reference) throw new EngineError('BOOKING_NOT_FOUND', 'Unknown booking')
      requireCancellationOwner(reference, this.userId)
      const event = await transaction.lockEvent(reference.eventId)
      if (!event) throw new EngineError('EVENT_NOT_FOUND', 'Unknown event')
      const booking = await transaction.lockBooking(bookingId)
      if (!booking) throw new EngineError('BOOKING_NOT_FOUND', 'Unknown booking')
      requireCancellationOwner(booking, this.userId)
      const change = cancelPurchase(event, booking, this.clock())
      await transaction.persist(change.event, change.booking)
      return change.booking
    })
  }

  async book(eventId: string, tickets: number, expectedUnitPrice?: number): Promise<Booking> {
    return this.repository.withBookingTransaction(async transaction => {
      const event = await transaction.lockEvent(eventId)
      if (!event) throw new EngineError('EVENT_NOT_FOUND', 'Unknown event')
      const bookedAt = this.clock()
      const totalPrice = purchaseTotal(event, tickets, bookedAt)
      if (expectedUnitPrice !== undefined && event.price !== expectedUnitPrice) {
        throw new EngineError('PRICE_CHANGED', 'Ticket price changed. Review the new price before booking.')
      }
      const booking: Booking = Object.freeze({
        id: this.nextId(), eventId, userId: this.userId, tickets, totalPrice, bookedAt, status: 'confirmed',
      })
      await transaction.persist({ ...event, seats: event.seats - tickets }, booking)
      return booking
    })
  }
}
