import type { ReadWindow } from '../shared/read-window.ts'
import type { Request } from 'express'
import type { EventChanges, EventDetails } from '../events/event.ts'
import type { EventFilter } from '../events/event-repository.ts'
import { HttpError } from './http-error.ts'

const textFields = ['code', 'name', 'venue', 'category'] as const
const editFields = [...textFields, 'startsAt', 'price', 'imageUrl', 'imageUpload'] as const
export const eventImageContentType = 'application/vnd.house-list.event-with-image+json'
const maxImageBytes = 256 * 1024
const filterFields = ['name', 'venue', 'category', 'from', 'to', 'minPrice', 'maxPrice'] as const
const timestampPattern = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/

function invalid(field: string): never {
  throw new HttpError(400, 'INVALID_INPUT', 'Invalid ' + field)
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)
}

export function pathId(value: unknown): string {
  return isUuid(value) ? value : invalid('id')
}

function keys(object: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(object)) if (!allowed.includes(key)) invalid(key)
}

export function body(request: Request, allowed: readonly string[], type = 'application/json'): Record<string, unknown> {
  if (!request.is(type)) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json')
  }
  const value: unknown = request.body
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid('body')
  const object = value as Record<string, unknown>
  keys(object, allowed)
  return object
}

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200 || value.includes('\0')) invalid(field)
  return value
}

function integer(value: unknown, field: string, min = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) invalid(field)
  return value
}

function timestamp(value: unknown, field: string): number {
  if (typeof value !== 'string') invalid(field)
  const parts = timestampPattern.exec(value)
  if (!parts || parts[1] === '0000') invalid(field)
  const day = new Date(parts[1] + '-' + parts[2] + '-' + parts[3] + 'T00:00:00Z')
  if (day.getUTCDate() !== Number(parts[3])) invalid(field)
  const time = Date.parse(value)
  if (!Number.isFinite(time)) invalid(field)
  return time
}

function optionalImage(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) invalid('imageUrl')
  return value.trim()
}

function eventImage(input: Record<string, unknown>): Pick<EventChanges, 'imageUrl' | 'imageUpload'> {
  if ('imageUpload' in input && input.imageUpload !== null) {
    const encoded = input.imageUpload
    if (input.imageUrl != null || typeof encoded !== 'string' || encoded.length > Math.ceil(maxImageBytes / 3) * 4) invalid('imageUpload')
    const bytes = Buffer.from(encoded, 'base64')
    if (bytes.length < 6 || bytes.length > maxImageBytes || bytes.toString('base64') !== encoded ||
        bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff ||
        bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
      throw new HttpError(400, 'INVALID_INPUT', 'Choose a valid image within the size limit')
    }
    return { imageUpload: bytes, imageUrl: null }
  }
  if ('imageUrl' in input) return { imageUrl: optionalImage(input.imageUrl), imageUpload: null }
  if ('imageUpload' in input) return { imageUpload: null }
  return {}
}

function eventBody(request: Request, fields: readonly string[]) {
  return body(request, fields, request.is(eventImageContentType) ? eventImageContentType : 'application/json')
}

export function eventDetails(request: Request): EventDetails {
  const input = eventBody(request, [...editFields, 'seats'])
  return {
    code: text(input.code, 'code'), name: text(input.name, 'name'),
    venue: text(input.venue, 'venue'), category: text(input.category, 'category'),
    startsAt: timestamp(input.startsAt, 'startsAt'), price: integer(input.price, 'price'),
    seats: integer(input.seats, 'seats'),
    ...eventImage(input),
  }
}

export function eventChanges(request: Request): EventChanges {
  const input = eventBody(request, editFields)
  if (!Object.keys(input).length) invalid('body')
  const changes: EventChanges = eventImage(input)
  for (const field of textFields) if (field in input) changes[field] = text(input[field], field)
  if ('startsAt' in input) changes.startsAt = timestamp(input.startsAt, 'startsAt')
  if ('price' in input) changes.price = integer(input.price, 'price')
  return changes
}

export function quantity(request: Request, field: 'seats' | 'tickets'): number {
  return integer(body(request, [field])[field], field, 1)
}

export function searchFilter(query: Record<string, unknown>): EventFilter {
  const filter: EventFilter = {}
  for (const field of ['name', 'venue', 'category'] as const) {
    if (field in query) filter[field] = text(query[field], field)
  }
  for (const field of ['from', 'to'] as const) {
    if (field in query) filter[field] = timestamp(query[field], field)
  }
  for (const field of ['minPrice', 'maxPrice'] as const) {
    if (!(field in query)) continue
    const value = query[field]
    if (typeof value !== 'string' || !/^\d+$/.test(value)) invalid(field)
    filter[field] = integer(Number(value), field)
  }
  if ((filter.from ?? -Infinity) > (filter.to ?? Infinity)) invalid('date range')
  if ((filter.minPrice ?? 0) > (filter.maxPrice ?? Infinity)) invalid('price range')
  return filter
}

export function noQuery(query: Record<string, unknown>): void {
  keys(query, [])
}

export function optionalEmptyBody(request: Request): void {
  if (request.body !== undefined || request.headers['transfer-encoding'] ||
      Number(request.headers['content-length'] ?? 0) > 0) body(request, [])
}

export function readPage(query: Record<string, unknown>, search = false): ReadWindow {
  keys(query, search ? [...filterFields, 'limit', 'offset'] : ['limit', 'offset'])
  const limit = queryInteger(query.limit, 'limit', 100, 1, 100)
  const offset = queryInteger(query.offset, 'offset', 0, 0, Number.MAX_SAFE_INTEGER - 100)
  return { limit, offset }
}

function queryInteger(value: unknown, field: string, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !/^\d+$/.test(value)) invalid(field)
  const parsed = integer(Number(value), field, min)
  return parsed <= max ? parsed : invalid(field)
}
