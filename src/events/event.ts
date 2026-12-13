import { EngineError } from '../shared/engine-error.ts'

export interface EventDetails {
  code: string
  name: string
  venue: string
  category: string
  startsAt: number
  price: number
  seats: number
  imageUrl?: string | null
  imageUpload?: Uint8Array | null
}

export type Event = Readonly<EventDetails & { id: string; hasImageFile?: boolean }>
export type EventChanges = Partial<Omit<EventDetails, 'seats'>>

export function validateEvent(event: Event): Event {
  if (event.imageUrl != null) {
    const image = typeof event.imageUrl === 'string' && URL.canParse(event.imageUrl) ? new URL(event.imageUrl) : undefined
    if (!image || image.protocol !== 'https:' || image.username || image.password || event.imageUrl.length > 2048) {
      throw new EngineError('INVALID_INPUT', 'Image URL must be a public HTTPS link')
    }
  }
  for (const field of ['code', 'name', 'venue', 'category'] as const) {
    if (typeof event[field] !== 'string' || !event[field].trim()) {
      throw new EngineError('INVALID_INPUT', 'Invalid ' + field)
    }
  }
  if (!Number.isSafeInteger(event.startsAt) || !Number.isFinite(new Date(event.startsAt).getTime())) {
    throw new EngineError('INVALID_INPUT', 'Invalid startsAt')
  }
  for (const field of ['price', 'seats'] as const) {
    if (!Number.isSafeInteger(event[field]) || event[field] < 0) {
      throw new EngineError('INVALID_INPUT', 'Invalid ' + field)
    }
  }
  return Object.freeze({ ...event, code: event.code.trim() })
}

export function isUpcoming(event: Event, now: number): boolean {
  return event.startsAt > now
}

export function validateSeatAddition(count: number): void {
  if (!Number.isSafeInteger(count) || count < 1) throw new EngineError('INVALID_INPUT', 'Invalid seats')
}

export function reserveAddedSeats(event: Event, count: number, confirmed: number): Event {
  const seats = event.seats + count
  if (!Number.isSafeInteger(seats + confirmed)) throw new EngineError('INVALID_INPUT', 'Invalid seats')
  return { ...event, seats }
}
