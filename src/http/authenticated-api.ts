import express from 'express'
import type { Pool } from 'pg'
import { Authentication } from '../auth/authentication.ts'
import { accessTokens } from '../auth/access-tokens.ts'
import { passwords } from '../auth/passwords.ts'
import { postgresAccounts } from '../infrastructure/postgres/accounts.ts'
import { authRoutes } from './auth-routes.ts'
import { errorHandler } from './http-error.ts'

interface AuthenticatedOptions {
  signingKey: Uint8Array
  clock?: () => number
}

export function createAuthenticatedApi(pool: Pool, options: AuthenticatedOptions) {
  const authentication = new Authentication(postgresAccounts(pool), passwords, accessTokens(options.signingKey, options.clock))
  const app = express()
  app.use(express.json({ limit: '16kb', inflate: false }))
  app.use('/api/auth', authRoutes(authentication))
  app.use(errorHandler(() => {}))
  return app
}
