import type { Event } from './event.ts'

export interface EventRepository {
  all(): Event[]
  findEvent(id: string): Event | undefined
  save(event: Event): void
  remove(id: string): void
  confirmedTickets(eventId: string): number
}
