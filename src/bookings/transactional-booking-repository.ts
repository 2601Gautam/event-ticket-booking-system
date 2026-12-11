import type { Event } from '../events/event.ts'
import type { Booking } from './booking.ts'

// Persist only a transition derived from the event locked in this transaction.
export interface BookingTransaction {
  lockEvent(id: string): Promise<Event | undefined>
  persist(event: Event, booking: Booking): Promise<void>
}

export interface TransactionalBookingRepository {
  withBookingTransaction<T>(operation: (transaction: BookingTransaction) => Promise<T>): Promise<T>
}
