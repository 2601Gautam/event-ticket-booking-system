import type { Pool } from 'pg'
import { Authentication } from '../auth/authentication.ts'
import { accessTokens } from '../auth/access-tokens.ts'
import { passwords } from '../auth/passwords.ts'
import { postgresAccounts } from '../infrastructure/postgres/accounts.ts'
import { authRoutes } from './auth-routes.ts'
import { securityMiddleware } from './security.ts'
import { logUnexpected } from './http-error.ts'
import { createApi } from './app.ts'
import { currentActor, requireAuthentication } from './authorize.ts'
import { PostgresStore } from '../infrastructure/postgres/postgres-store.ts'
import { TransactionalEvents } from '../events/transactional-events.ts'
import { TransactionalBookings } from '../bookings/transactional-bookings.ts'

interface AuthenticatedOptions {
  signingKey: Uint8Array
  clock?: () => number
  origins?: readonly string[]
  authAttemptLimit?: number
  secureSessionCookie?: boolean
}

export function createAuthenticatedApi(pool: Pool, options: AuthenticatedOptions) {
  const authentication = new Authentication(postgresAccounts(pool), passwords, accessTokens(options.signingKey, options.clock))
  const store = new PostgresStore(pool)
  return createApi({
    events: new TransactionalEvents(store, options.clock),
    bookings: response => new TransactionalBookings(store, currentActor(response).id, options.clock),
    eventDetail: id => store.findEvent(id),
    eventImage: id => store.findEventImage(id),
    bookingContext: (response, window) => store.bookingHistory(currentActor(response).id, window),
    logError: logUnexpected,
    security: {
      authRoutes: authRoutes(authentication, options.secureSessionCookie), authenticate: requireAuthentication(authentication),
      beforeJson: securityMiddleware(options.origins ?? [], options.authAttemptLimit),
    },
  })
}
