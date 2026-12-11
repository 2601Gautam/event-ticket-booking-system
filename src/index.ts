import { Events } from './events/event-service.ts'
import { Bookings } from './bookings/booking-service.ts'
import { MemoryStore } from './infrastructure/memory-store.ts'
import { EngineError } from './shared/engine-error.ts'

export { EngineError }
export { TransactionalBookings } from './bookings/transactional-bookings.ts'
export type { Event, EventDetails, EventChanges } from './events/event.ts'
export type { EventFilter } from './events/event-service.ts'
export type { Booking } from './bookings/booking.ts'

export interface EngineConfig {
  userId: string
  clock?: () => number
  nextEventId?: () => string
  nextBookingId?: () => string
}

export function createEngine(config: EngineConfig) {
  if (typeof config?.userId !== 'string' || !config.userId.trim()) {
    throw new EngineError('INVALID_INPUT', 'Invalid user ID')
  }
  const store = new MemoryStore()
  return {
    events: new Events(store, config.clock, config.nextEventId),
    bookings: new Bookings(store, config.userId, config.clock, config.nextBookingId),
  }
}
