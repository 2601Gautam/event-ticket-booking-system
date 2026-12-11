import type { ReadWindow } from '../shared/read-window.ts'
import type { Event } from '../events/event.ts'
import type { Booking } from './booking.ts'

// Persist only a transition derived from the event locked in this transaction.
export interface BookingTransaction {
  findBooking(id: string): Promise<Booking | undefined>
  lockBooking(id: string): Promise<Booking | undefined>
  lockEvent(id: string): Promise<Event | undefined>
  persist(event: Event, booking: Booking): Promise<void>
}

export interface TransactionalBookingRepository {
  bookingsFor(userId: string, window?: ReadWindow): Promise<Booking[]>
  withBookingTransaction<T>(operation: (transaction: BookingTransaction) => Promise<T>): Promise<T>
}
