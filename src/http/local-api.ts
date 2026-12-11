import { TransactionalBookings } from '../bookings/transactional-bookings.ts'
import { TransactionalEvents } from '../events/transactional-events.ts'
import type { PostgresStore } from '../infrastructure/postgres/postgres-store.ts'
import { createApi } from './app.ts'

interface LocalApiOptions {
  actor: string
  clock?: () => number
  logError?: (error: unknown) => void
}

export function createLocalApi(store: PostgresStore, options: LocalApiOptions) {
  return createApi({
    events: new TransactionalEvents(store, options.clock),
    bookings: () => new TransactionalBookings(store, options.actor, options.clock),
    logError: options.logError,
  })
}
