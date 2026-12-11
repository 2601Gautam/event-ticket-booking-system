import type { RequestHandler, Response } from 'express'
import type { Account, Authentication } from '../auth/authentication.ts'
import { HttpError } from './http-error.ts'

export function requireAuthentication(authentication: Authentication): RequestHandler {
  return async (request, response, next) => {
    const token = /^Bearer ([\w.-]{1,2048})$/i.exec(request.get('authorization') ?? '')?.[1]
    if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required')
    response.locals.actor = await authentication.authenticate(token)
    response.set('Cache-Control', 'no-store')
    next()
  }
}

export function currentActor(response: Response): Account {
  const actor: Account | undefined = response.locals.actor
  if (!actor) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required')
  return actor
}

export const requireAdmin: RequestHandler = (_request, response, next) => {
  if (currentActor(response).role !== 'ADMIN') throw new HttpError(403, 'FORBIDDEN', 'Administrator access required')
  next()
}
