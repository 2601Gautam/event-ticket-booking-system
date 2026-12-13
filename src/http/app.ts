import type { ReadWindow } from '../shared/read-window.ts'
import express from 'express'
import type { Express, RequestHandler, Response } from 'express'
import { requireAdmin } from './authorize.ts'
import type { TransactionalBookings } from '../bookings/transactional-bookings.ts'
import type { Booking } from '../bookings/booking.ts'
import type { TransactionalEvents } from '../events/transactional-events.ts'
import type { Event } from '../events/event.ts'
import { errorHandler, HttpError } from './http-error.ts'
import { body, eventChanges, eventDetails, eventImageContentType, noQuery, pathId, quantity, searchFilter, optionalEmptyBody, readPage } from './validation.ts'

type BookingOperations = Pick<TransactionalBookings, 'book' | 'mine' | 'cancel'>

interface CatalogServices {
  events: Pick<TransactionalEvents, 'create' | 'upcoming' | 'update' | 'delete' | 'addSeats'>
  bookings: (response: Response) => BookingOperations
  eventDetail?: (id: string) => Promise<Event | undefined>
  eventImage?: (id: string) => Promise<Buffer | undefined>
  bookingContext?: (response: Response, window: ReadWindow) => Promise<(Booking & {
    event: { name: string; startsAt: string; archived: boolean; imageUrl?: string; hasImageFile?: boolean }
  })[]>
  logError?: (error: unknown) => void
}

function eventJson(event: Event) {
  const { imageUpload, hasImageFile, imageUrl, ...details } = event
  return {
    ...details,
    startsAt: new Date(event.startsAt).toISOString(),
    ...(imageUrl ? { imageUrl } : {}),
    ...((imageUpload === undefined ? hasImageFile : imageUpload !== null) ? { hasImageFile: true } : {}),
  }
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

export function createHttpShell(beforeJson: RequestHandler[] = []) {
  const app = express()
  app.disable('x-powered-by')
  app.enable('case sensitive routing')
  app.enable('strict routing')
  app.set('query parser', 'simple')
  if (beforeJson.length) app.use(beforeJson)
  app.use(express.json({ limit: '16kb', inflate: false }))
  app.use((request, _response, next) => {
    if (!['GET', 'HEAD'].includes(request.method) || !listPaths.has(request.path)) noQuery(request.query)
    next()
  })

  return app
}

export function mountCatalog(app: Express, { events, bookings, eventDetail, eventImage, bookingContext }: CatalogServices, admin: RequestHandler) {

  const parseEventImage = express.json({ type: eventImageContentType, limit: '370kb', inflate: false })
  app.post('/api/events', admin, parseEventImage, async (request, response) => {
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
  if (eventImage) app.get('/api/events/:id/image', async (request, response) => {
    const image = await eventImage(pathId(request.params.id))
    if (!image) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'No event image')
    response.set('Cache-Control', 'private, no-store').type('image/jpeg').send(image)
  })
  if (eventDetail) app.get('/api/events/:id', async (request, response) => {
    const event = await eventDetail(pathId(request.params.id))
    if (!event) throw new HttpError(404, 'EVENT_NOT_FOUND', 'Unknown event')
    response.json({ data: eventJson(event) })
  })
  app.put('/api/events/:id', admin, parseEventImage, async (request, response) => {
    response.json({ data: eventJson(await events.update(pathId(request.params.id), eventChanges(request))) })
  })
  app.delete('/api/events/:id', admin, async (request, response) => {
    await events.delete(pathId(request.params.id))
    response.status(204).end()
  })
  app.post('/api/events/:id/add-seats', admin, async (request, response) => {
    response.json({ data: eventJson(await events.addSeats(pathId(request.params.id), quantity(request, 'seats'))) })
  })

  app.post('/api/events/:id/book', async (request, response) => {
    const input = body(request, ['tickets', 'expectedUnitPrice'])
    const tickets = input.tickets
    const price = input.expectedUnitPrice
    if (typeof tickets !== 'number' || !Number.isSafeInteger(tickets) || tickets < 1 ||
        (price !== undefined && (typeof price !== 'number' || !Number.isSafeInteger(price) || price < 0))) {
      throw new HttpError(400, 'INVALID_INPUT', 'Invalid ticket quantity or expected price')
    }
    response.status(201).json({ data: bookingJson(await bookings(response).book(pathId(request.params.id), tickets, price as number | undefined, request.get('Idempotency-Key'))) })
  })
  app.get('/api/bookings/me', async (request, response) => {
    const { include, ...query } = request.query
    if (include !== undefined && (include !== 'event' || !bookingContext)) {
      throw new HttpError(400, 'INVALID_INPUT', 'Invalid booking include')
    }
    const page = readPage(query)
    const window = { ...page, limit: page.limit + 1 }
    if (include === 'event' && bookingContext) {
      response.json(paged(await bookingContext(response, window), page, bookingJson))
      return
    }
    const records = await bookings(response).mine({ ...page, limit: page.limit + 1 })
    response.json(paged(records, page, bookingJson))
  })
  app.post('/api/bookings/:id/cancel', async (request, response) => {
    optionalEmptyBody(request)
    response.json({ data: bookingJson(await bookings(response).cancel(pathId(request.params.id))) })
  })

}

export function finishHttpShell(app: Express, logError = console.error) {
  app.use(() => { throw new HttpError(404, 'ROUTE_NOT_FOUND', 'Route not found') })
  app.use(errorHandler(logError))
  return app
}

interface ApiServices extends CatalogServices {
  security: { authRoutes: RequestHandler; authenticate: RequestHandler; beforeJson?: RequestHandler[] }
}

export function createApi({ events, bookings, security, logError, eventDetail, eventImage, bookingContext }: ApiServices) {
  if (!security || typeof security.authenticate !== 'function' || typeof security.authRoutes !== 'function') {
    throw new Error('Authentication wiring is required')
  }
  const app = createHttpShell(security.beforeJson)
  app.use('/api/auth', security.authRoutes)
  app.use(['/api/events', '/api/bookings'], security.authenticate)
  mountCatalog(app, { events, bookings, eventDetail, eventImage, bookingContext }, requireAdmin)
  return finishHttpShell(app, logError)
}
