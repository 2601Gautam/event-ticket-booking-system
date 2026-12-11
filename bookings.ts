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

  book(eventId: string, tickets: number): Booking {
    const event = this.store.findEvent(eventId)
    if (!event) throw new Error('Unknown event')

    const booking: Booking = Object.freeze({
      id: randomUUID(),
      eventId,
      userId: this.userId,
      tickets,
      totalPrice: event.price * tickets,
      bookedAt: this.clock(),
      status: 'confirmed',
    })
    this.store.commitBooking({ ...event, seats: event.seats - tickets }, booking)
    return booking
  }
}
