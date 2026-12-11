import { randomUUID } from 'node:crypto'
import type { Event } from './events.ts'

export type Booking = Readonly<{
  id: string
  eventId: string
  userId: string
  tickets: number
  totalPrice: number
  bookedAt: number
  status: 'confirmed' | 'cancelled'
}>

export interface BookingStore {
  bookingsFor(userId: string): Booking[]
  findEvent(id: string): Event | undefined
  // Persist the replacement event and booking together or leave both untouched.
  commitBooking(event: Event, booking: Booking): void
}

export class Bookings {
  private readonly store: BookingStore
  private readonly userId: string
  private readonly clock: () => number

  constructor(store: BookingStore, userId: string, clock = Date.now) {
    this.store = store
    this.userId = userId
    this.clock = clock
  }

  mine(): Booking[] {
    return this.store.bookingsFor(this.userId)
  }

  book(eventId: string, tickets: number): Booking {
    const event = this.store.findEvent(eventId)
    if (!event) throw new Error('Unknown event')

    if (!Number.isSafeInteger(tickets) || tickets < 1) throw new Error('Invalid ticket quantity')
    const bookedAt = this.clock()
    if (bookedAt >= event.startsAt) throw new Error('Event has started')
    if (tickets > event.seats) throw new Error('Insufficient seats')
    const totalPrice = event.price * tickets
    if (!Number.isSafeInteger(totalPrice)) throw new Error('Booking total out of range')

    const booking: Booking = Object.freeze({
      id: randomUUID(),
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
