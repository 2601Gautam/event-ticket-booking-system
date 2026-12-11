import { randomUUID } from 'node:crypto'
import type { Event } from '../events/event-service.ts'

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
  findBooking(id: string): Booking | undefined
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

  private requireEvent(id: string): Event {
    const event = this.store.findEvent(id)
    if (!event) throw new Error('Unknown event')
    return event
  }

  mine(): Booking[] {
    return this.store.bookingsFor(this.userId)
  }

  cancel(bookingId: string): Booking {
    const booking = this.store.findBooking(bookingId)
    if (!booking) throw new Error('Unknown booking')
    if (booking.userId !== this.userId) throw new Error('Booking belongs to another user')
    if (booking.status === 'cancelled') throw new Error('Booking already cancelled')
    const event = this.requireEvent(booking.eventId)

    requireEventNotStarted(event, this.clock())
    const seats = event.seats + booking.tickets
    if (!Number.isSafeInteger(seats)) throw new Error('Seat count out of range')

    const cancelled: Booking = Object.freeze({ ...booking, status: 'cancelled' })
    this.store.commitBooking({ ...event, seats }, cancelled)
    return cancelled
  }

  book(eventId: string, tickets: number): Booking {
    const event = this.requireEvent(eventId)

    const bookedAt = this.clock()
    const totalPrice = purchaseTotal(event, tickets, bookedAt)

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

function purchaseTotal(event: Event, tickets: number, bookedAt: number): number {
  if (!Number.isSafeInteger(tickets) || tickets < 1) throw new Error('Invalid ticket quantity')
  requireEventNotStarted(event, bookedAt)
  if (tickets > event.seats) throw new Error('Insufficient seats')

  const total = event.price * tickets
  if (!Number.isSafeInteger(total)) throw new Error('Booking total out of range')
  return total
}

function requireEventNotStarted(event: Event, time: number): void {
  if (time >= event.startsAt) throw new Error('Event has started')
}
