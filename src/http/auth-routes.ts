import { createHash } from 'node:crypto'
import { rateLimit } from 'express-rate-limit'
import type { Credentials } from '../auth/authentication.ts'
import { Router } from 'express'
import type { CookieOptions, Request, RequestHandler } from 'express'
import { HttpError } from './http-error.ts'
import type { Authentication } from '../auth/authentication.ts'
import type { passwordRecovery } from '../auth/password-recovery.ts'
import { credentials, normalizedEmail } from '../auth/authentication.ts'
import { currentActor, requireAuthentication } from './authorize.ts'
import { body, noQuery } from './validation.ts'

function sessionCookie(request: Request, secureDeployment: boolean) {
  const secure = secureDeployment || request.secure
  const name = secure ? '__Secure-house-list-session' : 'house-list-session'
  const options: CookieOptions = {
    httpOnly: true, path: '/api/auth', secure, sameSite: secure ? 'none' : 'lax',
    ...(secure ? { partitioned: true } : {}),
  }
  return { name, options }
}

function browserToken(request: Request, name: string) {
  const cookie = request.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))
  const token = cookie?.slice(name.length + 1)
  if (!token || !/^[\w.-]{1,2048}$/.test(token)) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required')
  return token
}

export type ReserveAccount = (email: string) => Promise<{retry: number; release: () => Promise<void>}>

export function authRoutes(authentication: Authentication, secureDeployment = false, reserve?: ReserveAccount,
  recovery?: ReturnType<typeof passwordRecovery>) {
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
  router.post('/session', async (request, response) => {
    body(request, [])
    const { name } = sessionCookie(request, secureDeployment)
    const accessToken = browserToken(request, name)
    const { actor, expiresIn } = await authentication.session(accessToken)
    const { id, email, role } = actor
    response.json({ data: { accessToken, expiresIn, actor: { id, email, role } } })
  })
  router.post('/logout', (request, response) => {
    body(request, [])
    const { name, options } = sessionCookie(request, secureDeployment)
    response.clearCookie(name, options).status(204).end()
  })
  router.post('/forgot-password', async (request, response) => {
    const input = body(request, ['email'])
    if (!recovery) throw new HttpError(503, 'RESET_UNAVAILABLE', 'Password recovery is temporarily unavailable.')
    await recovery.request(normalizedEmail(input.email))
    response.status(202).json({ data: { message: 'If this account is eligible, a code will arrive by email.' } })
  })
  router.post('/reset-password', async (request, response) => {
    const input = body(request, ['email', 'code', 'password'])
    if (!recovery) throw new HttpError(503, 'RESET_UNAVAILABLE', 'Password recovery is temporarily unavailable.')
    await recovery.change(credentials(input.email, input.password), input.code)
    response.status(204).end()
  })
  router.post('/register', async (request, response) => {
    const input = body(request, ['email', 'password'])
    response.status(201).json({ data: await authentication.register(credentials(input.email, input.password)) })
  })
  const accountAttempts: RequestHandler = reserve ? async (_req,res,next) => {
    let attempt
    try { attempt = await reserve(res.locals.login.email) }
    catch { throw new HttpError(503,'AUTH_LIMIT_UNAVAILABLE','Sign-in temporarily unavailable') }
    if (attempt.retry) {
      res.set('Retry-After',String(attempt.retry))
      throw new HttpError(429,'AUTH_RATE_LIMITED','Too many authentication requests')
    }
    res.locals.releaseAttempt = attempt.release
    next()
  } : rateLimit({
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
    const input = body(request, ['email', 'password', 'persistSession'])
    if (input.persistSession !== undefined && typeof input.persistSession !== 'boolean') {
      throw new HttpError(400, 'INVALID_INPUT', 'Invalid persistSession')
    }
    response.locals.persistSession = input.persistSession === true
    response.locals.login = credentials(input.email, input.password)
    next()
  }, accountAttempts, async (request, response) => {
    const input: Credentials = response.locals.login
    delete response.locals.login
    const data = await authentication.login(input)
    // A lost release counts conservatively until expiration.
    await response.locals.releaseAttempt?.().catch(()=>{})
    if (response.locals.persistSession) {
      const { name, options } = sessionCookie(request, secureDeployment)
      response.cookie(name, data.accessToken, { ...options, maxAge: data.expiresIn * 1000 })
    }
    response.json({ data })
  })
  return router
}
