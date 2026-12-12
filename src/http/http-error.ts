import type { ErrorRequestHandler } from 'express'
import { EngineError } from '../shared/engine-error.ts'
import type { EngineErrorCode } from '../shared/engine-error.ts'

export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const domainStatuses: Record<EngineErrorCode, number> = {
  INVALID_INPUT: 400, INVALID_CREDENTIALS: 401, UNAUTHENTICATED: 401, DUPLICATE_EMAIL: 409,
  BOOKING_FORBIDDEN: 403,
  EVENT_NOT_FOUND: 404, BOOKING_NOT_FOUND: 404,
  BOOKING_CANCELLED: 409, EVENT_STARTED: 409, INSUFFICIENT_SEATS: 409,
  PRICE_CHANGED: 409, IDEMPOTENCY_CONFLICT: 409, STALE_INVENTORY: 409, CAPACITY_OUT_OF_RANGE: 409, EVENT_HAS_BOOKINGS: 409,
  DUPLICATE_EVENT_CODE: 409, DUPLICATE_ID: 409,
}

function databaseUnavailable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error) || typeof error.code !== 'string') return false
  return /^08[0-9A-Z]{3}$/.test(error.code) ||
    ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', '57P01', '57P02', '57P03', '53300'].includes(error.code)
}

function databaseBusy(error: unknown): boolean {
  // pg-pool reports its own checkout deadlines without a SQLSTATE.
  if (error instanceof Error && (error.message === 'timeout exceeded when trying to connect' ||
    error.message === 'Connection terminated due to connection timeout')) return true
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error.code === '55P03' || error.code === '57014' || error.code === '25P03' || error.code === '40P01')
}

export function logUnexpected(error: unknown): void {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
  console.error('API operation failed', typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code) ? code : 'UNKNOWN')
}

export function errorHandler(log: (error: unknown) => void): ErrorRequestHandler {
  return (error: unknown, _request, response, next) => {
    if (response.headersSent) { next(error); return }
    let failure: HttpError
    if (error instanceof HttpError) failure = error
    else if (error instanceof EngineError) failure = new HttpError(domainStatuses[error.code], error.code, error.message)
    else if (error instanceof URIError) failure = new HttpError(400, 'INVALID_INPUT', 'Invalid path encoding')
    else {
      const kind = typeof error === 'object' && error !== null && 'type' in error ? error.type : undefined
      if (kind === 'entity.too.large') failure = new HttpError(413, 'PAYLOAD_TOO_LARGE', 'JSON body is too large')
      else if (kind === 'entity.parse.failed') failure = new HttpError(400, 'INVALID_JSON', 'Malformed JSON body')
      else if (kind === 'charset.unsupported' || kind === 'encoding.unsupported') {
        failure = new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported JSON encoding')
      } else if (databaseBusy(error)) {
        log(error)
        failure = new HttpError(503, 'DATABASE_BUSY', 'Database temporarily busy')
      } else {
        log(error)
        failure = databaseUnavailable(error)
          ? new HttpError(503, 'DATABASE_UNAVAILABLE', 'Database temporarily unavailable')
          : new HttpError(500, 'INTERNAL_ERROR', 'An unexpected error occurred')
      }
    }
    if (failure.code === 'UNAUTHENTICATED') response.set('WWW-Authenticate', 'Bearer')
    response.status(failure.status).json({ error: { code: failure.code, message: failure.message } })
  }
}
