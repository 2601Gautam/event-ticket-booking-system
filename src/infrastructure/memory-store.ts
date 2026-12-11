import type { Event } from '../events/event.ts'
import type { EventRepository } from '../events/event-repository.ts'
import type { Booking } from '../bookings/booking.ts'
import type { BookingRepository } from '../bookings/booking-repository.ts'
import { EngineError } from '../shared/engine-error.ts'

export class MemoryStore implements EventRepository, BookingRepository {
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

  private records = new Map<string, Event>()
  private eventIdsByCode = new Map<string, string>()
  all(): Event[] {
    return [...this.records.values()]
  }

  save(event: Event) {
    const code = event.code.toLowerCase()
    const owner = this.eventIdsByCode.get(code)
    if (owner !== undefined && owner !== event.id) throw new EngineError('DUPLICATE_EVENT_CODE', 'Duplicate code')

    const previous = this.records.get(event.id)
    const replacement = Object.freeze({ ...event })
    if (previous && previous.code.toLowerCase() !== code) {
      this.eventIdsByCode.delete(previous.code.toLowerCase())
    }
    this.records.set(event.id, replacement)
    this.eventIdsByCode.set(code, event.id)
  }

  remove(id: string) {
    const event = this.records.get(id)
    if (!event) return
    this.records.delete(id)
    this.eventIdsByCode.delete(event.code.toLowerCase())
  }
}
