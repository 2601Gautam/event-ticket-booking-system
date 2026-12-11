import type { ReadWindow } from '../shared/read-window.ts'
import type { Event } from './event.ts'
import type { EventFilter } from './event-service.ts'

export interface EventMutation {
  lockEvent(id: string): Promise<Event | undefined>
  confirmedTickets(id: string): Promise<number>
  save(event: Event): Promise<void>
  archive(id: string): Promise<void>
}

export interface TransactionalEventRepository {
  createEvent(event: Event): Promise<void>
  upcomingEvents(now: number, filter: EventFilter, window?: ReadWindow): Promise<Event[]>
  withEventMutation<T>(operation: (transaction: EventMutation) => Promise<T>): Promise<T>
}
