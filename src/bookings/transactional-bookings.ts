import type { ReadWindow } from '../shared/read-window.ts'
import { createHash, randomUUID } from 'node:crypto'
import { EngineError } from '../shared/engine-error.ts'
import { cancelPurchase, purchaseTotal, requireCancellationOwner } from './booking.ts'
import type { Booking } from './booking.ts'
import type { TransactionalBookingRepository } from './transactional-booking-repository.ts'

// Derive a UUIDv8 in a space separate from unkeyed, random UUIDv4 purchases.
function replayId(owner: string, event: string, key: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(key)) throw new EngineError('INVALID_INPUT','Invalid Idempotency-Key')
  const bytes = createHash('sha256').update(JSON.stringify([owner.toLowerCase(),event.toLowerCase(),key])).digest()
  bytes[6] = (bytes[6] & 15) | 128
  bytes[8] = (bytes[8] & 63) | 128
  const hex = bytes.subarray(0,16).toString('hex')
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
}

export type BookingReceipt = Readonly<{
  reference: string
  name: string
  venue: string
  startsAt: number
  tickets: number
  totalPrice: number
}>

export class TransactionalBookings {
  private readonly onConfirmed?: (receipt: BookingReceipt) => void
  private readonly repository: TransactionalBookingRepository
  private readonly userId: string
  private readonly clock: () => number
  private readonly nextId: () => string

  constructor(
    repository: TransactionalBookingRepository, userId: string,
    clock = Date.now, nextId: () => string = randomUUID,
    onConfirmed?: (receipt: BookingReceipt) => void,
  ) {
    this.repository = repository
    this.userId = userId
    this.clock = clock
    this.nextId = nextId
    this.onConfirmed = onConfirmed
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

  async book(eventId: string, tickets: number, expectedUnitPrice?: number, key?: string): Promise<Booking> {
    const durableId = key === undefined ? undefined : replayId(this.userId,eventId,key)
    const { booking, event } = await this.repository.withBookingTransaction(async transaction => {
      const event = await transaction.lockEvent(eventId)
      if (durableId) {
        const prior = await transaction.findBooking(durableId)
        if (prior) {
          if (prior.userId.toLowerCase() !== this.userId.toLowerCase() || prior.eventId.toLowerCase() !== eventId.toLowerCase() ||
              prior.tickets !== tickets || (expectedUnitPrice !== undefined && prior.totalPrice / tickets !== expectedUnitPrice)) {
            throw new EngineError('IDEMPOTENCY_CONFLICT','This key already identifies a different purchase')
          }
          return { booking: prior, event: undefined }
        }
      }
      if (!event) throw new EngineError('EVENT_NOT_FOUND', 'Unknown event')
      const bookedAt = this.clock()
      const totalPrice = purchaseTotal(event, tickets, bookedAt)
      if (expectedUnitPrice !== undefined && event.price !== expectedUnitPrice) {
        throw new EngineError('PRICE_CHANGED', 'Ticket price changed. Review the new price before booking.')
      }
      const booking: Booking = Object.freeze({
        id: durableId ?? this.nextId(), eventId, userId: this.userId, tickets, totalPrice, bookedAt, status: 'confirmed',
      })
      await transaction.persist({ ...event, seats: event.seats - tickets }, booking)
      return { booking, event }
    })

    // Only new purchases have a snapshot. The transaction has committed and released its connection.
    if (event) this.onConfirmed?.({
      reference: booking.id, tickets: booking.tickets, totalPrice: booking.totalPrice,
      name: event.name, venue: event.venue, startsAt: event.startsAt,
    })
    return booking
  }
}
