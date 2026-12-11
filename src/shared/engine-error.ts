export type EngineErrorCode =
  | 'EVENT_NOT_FOUND'
  | 'BOOKING_NOT_FOUND'
  | 'BOOKING_FORBIDDEN'
  | 'BOOKING_CANCELLED'
  | 'EVENT_STARTED'
  | 'INVALID_INPUT'
  | 'INSUFFICIENT_SEATS'
  | 'CAPACITY_OUT_OF_RANGE'
  | 'EVENT_HAS_BOOKINGS'
  | 'DUPLICATE_EVENT_CODE'
  | 'DUPLICATE_ID'

export class EngineError extends Error {
  readonly code: EngineErrorCode

  constructor(code: EngineErrorCode, message: string) {
    super(message)
    this.name = 'EngineError'
    this.code = code
  }
}
