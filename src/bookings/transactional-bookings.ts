import { randomUUID } from 'node:crypto'
import { EngineError } from '../shared/engine-error.ts'
import { purchaseTotal } from './booking.ts'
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

  async book(eventId: string, tickets: number): Promise<Booking> {
    return this.repository.withBookingTransaction(async transaction => {
      const event = await transaction.lockEvent(eventId)
      if (!event) throw new EngineError('EVENT_NOT_FOUND', 'Unknown event')
      const bookedAt = this.clock()
      const totalPrice = purchaseTotal(event, tickets, bookedAt)
      const booking: Booking = Object.freeze({
        id: this.nextId(), eventId, userId: this.userId, tickets, totalPrice, bookedAt, status: 'confirmed',
    })
      await transaction.persist({ ...event, seats: event.seats - tickets }, booking)
      return booking
      })
  }
}
