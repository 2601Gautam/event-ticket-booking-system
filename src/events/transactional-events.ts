import type { ReadWindow } from '../shared/read-window.ts'
import { randomUUID } from 'node:crypto'
import { EngineError } from '../shared/engine-error.ts'
import { reserveAddedSeats, validateEvent, validateSeatAddition } from './event.ts'
import type { Event, EventChanges, EventDetails } from './event.ts'
import type { EventFilter } from './event-repository.ts'
import type { EventMutation, TransactionalEventRepository } from './transactional-event-repository.ts'

export class TransactionalEvents {
  private readonly repository: TransactionalEventRepository
  private readonly clock: () => number
  private readonly nextId: () => string

  constructor(repository: TransactionalEventRepository, clock = Date.now, nextId: () => string = randomUUID) {
    this.repository = repository
    this.clock = clock
    this.nextId = nextId
  }

  async create(details: EventDetails): Promise<Event> {
    const event = validateEvent({ ...details, id: this.nextId() })
    await this.repository.createEvent(event)
    return event
  }

  upcoming(filter: EventFilter = {}, window?: ReadWindow): Promise<Event[]> {
    return this.repository.upcomingEvents(this.clock(), filter, window)
  }

  update(id: string, changes: EventChanges): Promise<Event> {
    return this.repository.withEventMutation(async transaction => {
      const event = await requireEvent(transaction, id)
      const updated = validateEvent({ ...event, ...changes, id, seats: event.seats })
      await transaction.save(updated)
      return updated
    })
  }

  async addSeats(id: string, count: number): Promise<Event> {
    validateSeatAddition(count)
    return this.repository.withEventMutation(async transaction => {
      const event = await requireEvent(transaction, id)
      const updated = validateEvent(reserveAddedSeats(event, count, await transaction.confirmedTickets(id)))
      await transaction.save(updated)
      return updated
    })
  }

  delete(id: string): Promise<void> {
    return this.repository.withEventMutation(async transaction => {
      await requireEvent(transaction, id)
      if (await transaction.hasConfirmedBookings(id)) {
        throw new EngineError('EVENT_HAS_BOOKINGS', 'Event has confirmed bookings')
      }
      await transaction.archive(id)
    })
  }
}

async function requireEvent(transaction: EventMutation, id: string): Promise<Event> {
  const event = await transaction.lockEvent(id)
  if (!event) throw new EngineError('EVENT_NOT_FOUND', 'Unknown event')
  return event
}
