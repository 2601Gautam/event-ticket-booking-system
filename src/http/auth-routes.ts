import { Router } from 'express'
import type { Authentication } from '../auth/authentication.ts'
import { credentials } from '../auth/authentication.ts'
import { body, noQuery } from './validation.ts'

export function authRoutes(authentication: Authentication) {
  const router = Router({ caseSensitive: true, strict: true })
  router.use((request, response, next) => {
    response.set('Cache-Control', 'no-store')
    noQuery(request.query)
    next()
  })
  router.post('/register', async (request, response) => {
    const input = body(request, ['email', 'password'])
    response.status(201).json({ data: await authentication.register(credentials(input.email, input.password)) })
  })
  router.post('/login', async (request, response) => {
    const input = body(request, ['email', 'password'])
    response.json({ data: await authentication.login(credentials(input.email, input.password)) })
  })
  return router
}
