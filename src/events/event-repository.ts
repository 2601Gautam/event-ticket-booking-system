import type { Event } from './event.ts'

export interface EventRepository {
  all(): Event[]
  findEvent(id: string): Event | undefined
  save(event: Event): void
  remove(id: string): void
  confirmedTickets(eventId: string): number
}

export interface EventFilter {
  name?: string
  venue?: string
  category?: string
  from?: number
  to?: number
  minPrice?: number
  maxPrice?: number
}
