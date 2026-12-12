import { createHash } from 'node:crypto'
import { rateLimit } from 'express-rate-limit'
import type { Credentials } from '../auth/authentication.ts'
import { Router } from 'express'
import type { Authentication } from '../auth/authentication.ts'
import { credentials } from '../auth/authentication.ts'
import { currentActor, requireAuthentication } from './authorize.ts'
import { body, noQuery } from './validation.ts'

export function authRoutes(authentication: Authentication) {
  const router = Router({ caseSensitive: true, strict: true })
  router.use((request, response, next) => {
    response.set('Cache-Control', 'no-store')
    noQuery(request.query)
    next()
  })
  router.get('/me', requireAuthentication(authentication), (_request, response) => {
    const { id, email, role } = currentActor(response)
    response.json({ data: { id, email, role } })
  })
  router.post('/register', async (request, response) => {
    const input = body(request, ['email', 'password'])
    response.status(201).json({ data: await authentication.register(credentials(input.email, input.password)) })
  })
  const accountAttempts = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 5, skipSuccessfulRequests: true,
    standardHeaders: 'draft-7', legacyHeaders: false,
    keyGenerator: (_request, response) => {
      const input: Credentials = response.locals.login
      return createHash('sha256').update(input.email).digest('hex')
    },
    handler: (_request, response) => {
      response.status(429).json({ error: { code: 'AUTH_RATE_LIMITED', message: 'Too many authentication requests' } })
    },
  })
  router.post('/login', (request, response, next) => {
    const input = body(request, ['email', 'password'])
    response.locals.login = credentials(input.email, input.password)
    next()
  }, accountAttempts, async (_request, response) => {
    const input: Credentials = response.locals.login
    delete response.locals.login
    response.json({ data: await authentication.login(input) })
  })
  return router
}
