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
  INVALID_INPUT: 400,
  BOOKING_FORBIDDEN: 403,
  EVENT_NOT_FOUND: 404, BOOKING_NOT_FOUND: 404,
  BOOKING_CANCELLED: 409, EVENT_STARTED: 409, INSUFFICIENT_SEATS: 409,
  STALE_INVENTORY: 409, CAPACITY_OUT_OF_RANGE: 409, EVENT_HAS_BOOKINGS: 409,
  DUPLICATE_EVENT_CODE: 409, DUPLICATE_ID: 409,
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
      } else {
        log(error)
        failure = new HttpError(500, 'INTERNAL_ERROR', 'An unexpected error occurred')
      }
    }
    response.status(failure.status).json({ error: { code: failure.code, message: failure.message } })
  }
}
