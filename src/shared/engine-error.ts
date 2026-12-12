export type EngineErrorCode =
  | 'EVENT_NOT_FOUND'
  | 'BOOKING_NOT_FOUND'
  | 'BOOKING_FORBIDDEN'
  | 'BOOKING_CANCELLED'
  | 'EVENT_STARTED'
  | 'INVALID_INPUT'
  | 'INVALID_CREDENTIALS'
  | 'UNAUTHENTICATED'
  | 'DUPLICATE_EMAIL'
  | 'PRICE_CHANGED'
  | 'INSUFFICIENT_SEATS'
  | 'STALE_INVENTORY'
  | 'CAPACITY_OUT_OF_RANGE'
  | 'EVENT_HAS_BOOKINGS'
  | 'DUPLICATE_EVENT_CODE'
  | 'DUPLICATE_ID'
  | 'IDEMPOTENCY_CONFLICT'

export class EngineError extends Error {
  readonly code: EngineErrorCode

  constructor(code: EngineErrorCode, message: string) {
    super(message)
    this.name = 'EngineError'
    this.code = code
  }
}
