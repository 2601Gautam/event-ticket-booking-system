import type { Pool } from 'pg'
import type { AccountMail } from '../auth/account-mail.ts'
import { passwordRecovery } from '../auth/password-recovery.ts'
import { Authentication } from '../auth/authentication.ts'
import { accessTokens } from '../auth/access-tokens.ts'
import { passwords } from '../auth/passwords.ts'
import { postgresAccounts } from '../infrastructure/postgres/accounts.ts'
import { authRoutes, type ReserveAccount } from './auth-routes.ts'
import { securityMiddleware, type AuthCounter } from './security.ts'
import { logUnexpected } from './http-error.ts'
import { createApi } from './app.ts'
import { currentActor, requireAuthentication } from './authorize.ts'
import { PostgresStore } from '../infrastructure/postgres/postgres-store.ts'
import { TransactionalEvents } from '../events/transactional-events.ts'
import { TransactionalBookings, type BookingReceipt } from '../bookings/transactional-bookings.ts'
import { CachedEventCatalog } from '../events/cached-event-catalog.ts'
import type { EventReadCache } from '../events/cached-event-catalog.ts'

interface AuthenticatedOptions {
  signingKey: Uint8Array
  clock?: () => number
  origins?: readonly string[]
  reserveAccount?: ReserveAccount
  authCounter?: AuthCounter
  authAttemptLimit?: number
  secureSessionCookie?: boolean
  accountMail?: AccountMail
  sendReceipt?: (email: string, receipt: BookingReceipt) => Promise<void>
  catalogCache?: {
    cache: EventReadCache
    ttlMs: number
    onFailure?: (operation: 'read' | 'write' | 'invalidate') => void
  }
}

export function createAuthenticatedApi(pool: Pool, options: AuthenticatedOptions) {
  const accounts = postgresAccounts(pool)
  const recovery = options.accountMail && passwordRecovery(accounts, passwords, options.signingKey, options.accountMail, options.clock)
  const authentication = new Authentication(accounts, passwords,
    accessTokens(options.signingKey, options.clock), options.accountMail, options.clock)
  const store = new PostgresStore(pool)
  const events = new TransactionalEvents(store, options.clock)
  const caching = options.catalogCache
  const catalog = caching && new CachedEventCatalog(caching.cache, events.upcoming.bind(events), {
    ttlMs: caching.ttlMs, clock: options.clock, onFailure: caching.onFailure,
  })
  return createApi({
    events: catalog ? {
      upcoming: catalog.upcoming.bind(catalog),
      create: input => catalog.afterCommit(events.create(input)),
      update: (id, changes) => catalog.afterCommit(events.update(id, changes)),
      delete: id => catalog.afterCommit(events.delete(id)),
      addSeats: (id, seats) => catalog.afterCommit(events.addSeats(id, seats)),
    } : events,
    bookings: response => {
      const actor = currentActor(response)
      const send = options.sendReceipt
      const notify = send && ((receipt: BookingReceipt) => {
        void Promise.resolve().then(() => send(actor.email, receipt))
          .catch(() => console.warn('Booking confirmation email unavailable'))
      })
      const booking = new TransactionalBookings(store, actor.id, options.clock, undefined, notify)
      if (!catalog) return booking
      return {
        book: (...args) => catalog.afterCommit(booking.book(...args)),
        cancel: id => catalog.afterCommit(booking.cancel(id)),
        mine: booking.mine.bind(booking),
      }
    },
    eventDetail: id => store.findEvent(id),
    eventImage: id => store.findEventImage(id),
    bookingContext: (response, window) => store.bookingHistory(currentActor(response).id, window),
    logError: logUnexpected,
    security: {
      authRoutes: authRoutes(authentication, options.secureSessionCookie, options.reserveAccount, recovery), authenticate: requireAuthentication(authentication),
      beforeJson: securityMiddleware(options.origins ?? [], options.authAttemptLimit, options.authCounter),
    },
  })
}
