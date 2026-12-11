import { randomUUID } from 'node:crypto'
import { EngineError } from '../shared/engine-error.ts'
import { isUpcoming, reserveAddedSeats, validateEvent, validateSeatAddition } from './event.ts'
import type { Event, EventChanges, EventDetails } from './event.ts'
import type { EventRepository } from './event-repository.ts'

export interface EventFilter {
  name?: string
  venue?: string
  category?: string
  from?: number
  to?: number
  minPrice?: number
  maxPrice?: number
}

export class Events {
  private readonly store: EventRepository
  private readonly clock: () => number
  private readonly nextId: () => string

  constructor(store: EventRepository, clock = Date.now, nextId: () => string = randomUUID) {
    this.store = store
    this.clock = clock
    this.nextId = nextId
  }
  private save(event: Event): Event {
    const record = validateEvent(event)
    this.store.save(record)
    return record
  }

  create(details: EventDetails): Event {
    const id = this.nextId()
    if (this.store.findEvent(id)) throw new EngineError('DUPLICATE_ID', 'Event ID already exists')
    return this.save({ ...details, id })
  }
  private find(id: string): Event {
    const event = this.store.findEvent(id)
    if (!event) throw new EngineError('EVENT_NOT_FOUND', 'Unknown event')
    return event
  }
  update(id: string, changes: EventChanges): Event {
    const current = this.find(id)
    return this.save({ ...current, ...changes, id, seats: current.seats })
  }
  delete(id: string) {
    const event = this.find(id)
    if (this.store.confirmedTickets(id) > 0) throw new EngineError('EVENT_HAS_BOOKINGS', 'Event has confirmed bookings')
    this.store.remove(event.id)
  }
  addSeats(id: string, count: number): Event {
    validateSeatAddition(count)
    const current = this.find(id)
    return this.save(reserveAddedSeats(current, count, this.store.confirmedTickets(id)))
  }

  upcoming() {
    const now = this.clock()
    return this.store.all().filter(event => isUpcoming(event, now))
  }
  search(filter: EventFilter = {}) {
    return this.upcoming().filter(event =>
      event.name.toLowerCase().includes(filter.name?.toLowerCase() ?? '') &&
      event.venue.toLowerCase().includes(filter.venue?.toLowerCase() ?? '') &&
      (filter.category === undefined || event.category.toLowerCase() === filter.category.toLowerCase()) &&
      event.startsAt >= (filter.from ?? -Infinity) && event.startsAt <= (filter.to ?? Infinity) &&
      event.price >= (filter.minPrice ?? 0) && event.price <= (filter.maxPrice ?? Infinity))
  }
}
