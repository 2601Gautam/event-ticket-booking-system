import type { Event } from '../events/event.ts'
import type { Booking } from './booking.ts'

export interface BookingRepository {
  bookingsFor(userId: string): Booking[]
  findBooking(id: string): Booking | undefined
  findEvent(id: string): Event | undefined
  // Persist the replacement event and booking together or leave both untouched.
  commitBooking(event: Event, booking: Booking): void
}
