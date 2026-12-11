import { TransactionalBookings } from '../src/bookings/transactional-bookings.ts'
import { TransactionalEvents } from '../src/events/transactional-events.ts'
import type { PostgresStore } from '../src/infrastructure/postgres/postgres-store.ts'
import { createHttpShell, finishHttpShell, mountCatalog } from '../src/http/app.ts'

interface LocalApiOptions {
  actor: string
  clock?: () => number
  logError?: (error: unknown) => void
}

export function createLocalApi(store: PostgresStore, options: LocalApiOptions) {
  const app = createHttpShell()
  mountCatalog(app, {
    events: new TransactionalEvents(store, options.clock),
    bookings: () => new TransactionalBookings(store, options.actor, options.clock),
  }, (_request, _response, next) => next())
  return finishHttpShell(app, options.logError)
}
