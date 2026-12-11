import type { Event, EventStore } from './events.ts'
import type { Booking, BookingStore } from './bookings.ts'

export class MemoryStore implements EventStore, BookingStore {
  private bookings = new Map<string, Booking>()

  bookingsFor(userId: string) {
    return [...this.bookings.values()].filter(booking => booking.userId === userId)
  }

  confirmedTickets(eventId: string): number {
    let tickets = 0
    for (const booking of this.bookings.values()) {
      if (booking.eventId === eventId && booking.status === 'confirmed') tickets += booking.tickets
    }
    return tickets
  }

  findBooking(id: string) {
    return this.bookings.get(id)
  }

  findEvent(id: string) {
    return this.records.get(id)
  }

  commitBooking(event: Event, booking: Booking) {
    const eventRecord = Object.freeze({ ...event })
    const bookingRecord = Object.freeze({ ...booking })
    this.records.set(event.id, eventRecord)
    this.bookings.set(booking.id, bookingRecord)
  }

  private records = new Map<string,Event>()
  all() { return [...this.records.values()] }
  save(event:Event) {
    if (this.all().some(other => other.id !== event.id && other.code.toLowerCase() === event.code.toLowerCase()))
      throw new Error('Duplicate code')
    this.records.set(event.id,Object.freeze({...event}))
  }
  remove(id:string) { this.records.delete(id) }
}
