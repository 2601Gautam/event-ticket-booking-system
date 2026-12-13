import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import type { RequestHandler } from 'express'
import { HttpError } from './http-error.ts'

const methods = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS']
const sessionPaths = new Set(['/api/auth/login', '/api/auth/session', '/api/auth/logout'])

function allowOrigins(origins: readonly string[]): RequestHandler {
  return (request, response, next) => {
    response.vary('Origin')
    const origin = request.get('Origin')
    if (!origin) return next()
    if (!origins.includes(origin)) throw new HttpError(403, 'ORIGIN_FORBIDDEN', 'Origin is not allowed')
    response.set('Access-Control-Allow-Origin', origin)
    if (sessionPaths.has(request.path)) response.set('Access-Control-Allow-Credentials', 'true')
    if (request.method !== 'OPTIONS' || !request.get('Access-Control-Request-Method')) return next()
    response.set('Access-Control-Allow-Methods', methods.join(', '))
    response.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key')
    response.status(204).end()
  }
}

export type AuthCounter = (ip: string, limit: number) => Promise<number>

export function securityMiddleware(origins: readonly string[], authAttemptLimit = 10, shared?: AuthCounter): RequestHandler[] {
  const handler: RequestHandler = (_request, response) => {
    response.status(429).json({ error: { code: 'AUTH_RATE_LIMITED', message: 'Too many authentication requests' } })
  }
  const limited = new Set(['/api/auth/register', '/api/auth/login', '/api/auth/forgot-password', '/api/auth/reset-password'])
  if (shared) {
    const guard: RequestHandler = async (req,res,next) => {
      if (req.method !== 'POST' || !limited.has(req.path)) return next()
      res.set('Cache-Control','no-store')
      let retry
      try { retry = await shared(req.ip ?? '',authAttemptLimit) }
      catch { throw new HttpError(503,'AUTH_LIMIT_UNAVAILABLE','Sign-in temporarily unavailable') }
      if (!retry) return next()
      res.set('Retry-After',String(retry))
      handler(req,res,next)
    }
    return [helmet(),allowOrigins(origins),guard]
  }
  const perIp = rateLimit({
    windowMs: 15 * 60 * 1000, limit: authAttemptLimit, standardHeaders: 'draft-7', legacyHeaders: false,
    validate: { xForwardedForHeader: false }, handler,
  })
  const global = rateLimit({
    windowMs: 60 * 1000, limit: 60, keyGenerator: () => 'authentication',
    standardHeaders: false, legacyHeaders: false, handler,
  })
  const rateGuard: RequestHandler = (request, response, next) => {
    if (request.method !== 'POST' || !limited.has(request.path)) return next()
    response.set('Cache-Control', 'no-store')
    return perIp(request, response, error => error ? next(error) : global(request, response, next))
  }
  return [helmet(), allowOrigins(origins), rateGuard]
}
