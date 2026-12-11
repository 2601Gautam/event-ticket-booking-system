import express from 'express'
import type { PostgresStore } from '../infrastructure/postgres/postgres-store.ts'
import { TransactionalEvents } from '../events/transactional-events.ts'
import type { Event } from '../events/event.ts'
import { errorHandler, HttpError } from './http-error.ts'
import { eventChanges, eventDetails, noQuery, pathId, quantity, searchFilter } from './validation.ts'

interface LocalApiOptions {
  actor: string
  clock?: () => number
  logError?: (error: unknown) => void
}

function eventJson(event: Event) {
  return { ...event, startsAt: new Date(event.startsAt).toISOString() }
}

export function createLocalApi(store: PostgresStore, options: LocalApiOptions) {
  const events = new TransactionalEvents(store, options.clock)
  const app = express()
  app.disable('x-powered-by')
  app.set('query parser', 'simple')
  app.use(express.json({ limit: '16kb', inflate: false }))
  app.use((request, _response, next) => {
    if (request.method !== 'GET' || request.path !== '/api/events/search') noQuery(request.query)
    next()
  })

  app.post('/api/events', async (request, response) => {
    response.status(201).json({ data: eventJson(await events.create(eventDetails(request))) })
  })
  app.get('/api/events', async (_request, response) => {
    response.json({ data: (await events.upcoming()).map(eventJson) })
  })
  app.get('/api/events/search', async (request, response) => {
    response.json({ data: (await events.upcoming(searchFilter(request.query))).map(eventJson) })
  })
  app.put('/api/events/:id', async (request, response) => {
    response.json({ data: eventJson(await events.update(pathId(request.params.id), eventChanges(request))) })
  })
  app.delete('/api/events/:id', async (request, response) => {
    await events.delete(pathId(request.params.id))
    response.status(204).end()
  })
  app.post('/api/events/:id/add-seats', async (request, response) => {
    response.json({ data: eventJson(await events.addSeats(pathId(request.params.id), quantity(request, 'seats'))) })
  })

  app.use(() => { throw new HttpError(404, 'ROUTE_NOT_FOUND', 'Route not found') })
  app.use(errorHandler(options.logError ?? console.error))
  return app
}
