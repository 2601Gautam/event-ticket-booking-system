import type { ReadWindow } from '../shared/read-window.ts'
import express from 'express'
import type { RequestHandler, Response } from 'express'
import { requireAdmin } from './authorize.ts'
import type { TransactionalBookings } from '../bookings/transactional-bookings.ts'
import type { Booking } from '../bookings/booking.ts'
import type { TransactionalEvents } from '../events/transactional-events.ts'
import type { Event } from '../events/event.ts'
import { errorHandler, HttpError } from './http-error.ts'
import { eventChanges, eventDetails, noQuery, pathId, quantity, searchFilter, optionalEmptyBody, readPage } from './validation.ts'

type BookingOperations = Pick<TransactionalBookings, 'book' | 'mine' | 'cancel'>

interface ApiServices {
  events: Pick<TransactionalEvents, 'create' | 'upcoming' | 'update' | 'delete' | 'addSeats'>
  bookings: (response: Response) => BookingOperations
  security: { authRoutes: RequestHandler; authenticate: RequestHandler; beforeJson?: RequestHandler[] } | null
  logError?: (error: unknown) => void
}

function eventJson(event: Event) {
  return { ...event, startsAt: new Date(event.startsAt).toISOString() }
}

function bookingJson(booking: Booking) {
  return { ...booking, bookedAt: new Date(booking.bookedAt).toISOString() }
}

const listPaths = new Set(['/api/events', '/api/events/search', '/api/bookings/me'])

function paged<T, U>(records: T[], page: ReadWindow, serialize: (record: T) => U) {
  return {
    data: records.slice(0, page.limit).map(serialize),
    page: { nextOffset: records.length > page.limit ? page.offset + page.limit : null },
  }
}

export function createApi({ events, bookings, security, logError = console.error }: ApiServices) {
  const app = express()
  app.disable('x-powered-by')
  app.enable('case sensitive routing')
  app.enable('strict routing')
  app.set('query parser', 'simple')
  if (security?.beforeJson) app.use(security.beforeJson)
  app.use(express.json({ limit: '16kb', inflate: false }))
  app.use((request, _response, next) => {
    if (!['GET', 'HEAD'].includes(request.method) || !listPaths.has(request.path)) noQuery(request.query)
    next()
  })

  if (security) {
    app.use('/api/auth', security.authRoutes)
    app.use(['/api/events', '/api/bookings'], security.authenticate)
  }
  const admin = security ? [requireAdmin] : []

  app.post('/api/events', ...admin, async (request, response) => {
    response.status(201).json({ data: eventJson(await events.create(eventDetails(request))) })
  })
  app.get('/api/events', async (request, response) => {
    const page = readPage(request.query)
    const records = await events.upcoming({}, { ...page, limit: page.limit + 1 })
    response.json(paged(records, page, eventJson))
  })
  app.get('/api/events/search', async (request, response) => {
    const page = readPage(request.query, true)
    const records = await events.upcoming(searchFilter(request.query), { ...page, limit: page.limit + 1 })
    response.json(paged(records, page, eventJson))
  })
  app.put('/api/events/:id', ...admin, async (request, response) => {
    response.json({ data: eventJson(await events.update(pathId(request.params.id), eventChanges(request))) })
  })
  app.delete('/api/events/:id', ...admin, async (request, response) => {
    await events.delete(pathId(request.params.id))
    response.status(204).end()
  })
  app.post('/api/events/:id/add-seats', ...admin, async (request, response) => {
    response.json({ data: eventJson(await events.addSeats(pathId(request.params.id), quantity(request, 'seats'))) })
  })

  app.post('/api/events/:id/book', async (request, response) => {
    response.status(201).json({ data: bookingJson(await bookings(response).book(pathId(request.params.id), quantity(request, 'tickets'))) })
  })
  app.get('/api/bookings/me', async (request, response) => {
    const page = readPage(request.query)
    const records = await bookings(response).mine({ ...page, limit: page.limit + 1 })
    response.json(paged(records, page, bookingJson))
  })
  app.post('/api/bookings/:id/cancel', async (request, response) => {
    optionalEmptyBody(request)
    response.json({ data: bookingJson(await bookings(response).cancel(pathId(request.params.id))) })
  })

  app.use(() => { throw new HttpError(404, 'ROUTE_NOT_FOUND', 'Route not found') })
  app.use(errorHandler(logError))
  return app
}
