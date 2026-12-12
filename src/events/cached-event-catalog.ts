import { validateEvent } from './event.ts'
import type { Event } from './event.ts'
import type { EventFilter } from './event-repository.ts'
import type { ReadWindow } from '../shared/read-window.ts'

export const maxCatalogPayloadBytes = 24 * 1024

export interface EventReadCache {
  read(key: string): Promise<{ generation: string; value?: string }>
  write(key: string, generation: string, value: string, ttlMs: number): Promise<void>
  invalidate(): Promise<void>
}

type CatalogRead = (filter?: EventFilter, window?: ReadWindow) => Promise<Event[]>

interface Options {
  ttlMs: number
  clock?: () => number
  onFailure?: (operation: 'read' | 'write' | 'invalidate') => void
}

function cacheKey(filter: EventFilter, window?: ReadWindow): string | undefined {
  if (window?.offset !== 0 || !Number.isInteger(window.limit) || window.limit < 2 || window.limit > 101) return
  if (Object.keys(filter).some(key => key !== 'category' && key !== 'venue')) return
  if ((filter.category?.length ?? 0) > 60 || (filter.venue?.length ?? 0) > 60) return
  return JSON.stringify([window.limit, filter.category ?? null, filter.venue ?? null])
}

function decode(value: string | undefined, key: string, generation: string, limit: number, now: number): Event[] | undefined {
  if (!value || Buffer.byteLength(value) > maxCatalogPayloadBytes) return
  try {
    const data = JSON.parse(value)
    if (!data || data.key !== key || data.generation !== generation ||
        !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= now ||
        !Array.isArray(data.events) || data.events.length > limit) return
    return data.events.map((row: Event) => {
      const { id, code, name, venue, category, startsAt, price, seats } = row
      if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) || startsAt <= now) throw new Error('Invalid cached event')
      if (row.hasImageFile !== undefined && typeof row.hasImageFile !== 'boolean') throw Error('Invalid image metadata')
      return validateEvent({ id, code, name, venue, category, startsAt, price, seats,
        ...(row.imageUrl != null ? {imageUrl:row.imageUrl} : {}),
        ...(row.hasImageFile !== undefined ? {hasImageFile:row.hasImageFile} : {}),
      })
    })
  } catch {
    return
  }
}

export class CachedEventCatalog {
  private readonly inFlight = new Map<string, Promise<Event[]>>()
  private readonly clock: () => number
  private suppressedUntil = -Infinity

  private readonly cache: EventReadCache
  private readonly load: CatalogRead
  private readonly options: Options

  constructor(cache: EventReadCache, load: CatalogRead, options: Options) {
    this.cache = cache
    this.load = load
    this.options = options
    this.clock = options.clock ?? Date.now
  }

  async upcoming(filter: EventFilter = {}, window?: ReadWindow): Promise<Event[]> {
    const key = cacheKey(filter, window)
    if (!key || !window || this.clock() < this.suppressedUntil) return this.load(filter, window)

    let entry
    try {
      entry = await this.cache.read(key)
    } catch {
      this.options.onFailure?.('read')
      return this.load(filter, window)
    }
    const cached = decode(entry.value, key, entry.generation, window.limit, this.clock())
    if (cached) return cached

    const miss = entry.generation + ':' + key
    const pending = this.inFlight.get(miss)
    if (pending) return pending
    if (this.inFlight.size >= 64) return this.load(filter, window)

    const reload = this.fill(key, entry.generation, filter, window)
    this.inFlight.set(miss, reload)
    try {
      return await reload
    } finally {
      this.inFlight.delete(miss)
    }
  }

  async afterCommit<T>(mutation: Promise<T>): Promise<T> {
    const result = await mutation
    try {
      await this.cache.invalidate()
    } catch {
      this.suppressedUntil = this.clock() + this.options.ttlMs
      this.options.onFailure?.('invalidate')
    }
    return result
  }

  private async fill(key: string, generation: string, filter: EventFilter, window: ReadWindow): Promise<Event[]> {
    const started = this.clock()
    const events = await this.load(filter, window)
    const expiresAt = events.reduce((expiry, event) => Math.min(expiry, event.startsAt), started + this.options.ttlMs)
    const now = this.clock()
    if (expiresAt <= now || now < this.suppressedUntil) return events
    const value = JSON.stringify({ key, generation, expiresAt, events })
    if (Buffer.byteLength(value) <= maxCatalogPayloadBytes) {
      try {
        await this.cache.write(key, generation, value, expiresAt - now)
      } catch {
        this.options.onFailure?.('write')
      }
    }
    return events
  }
}
