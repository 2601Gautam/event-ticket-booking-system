import { createHash, randomUUID } from 'node:crypto'
import { Redis } from '@upstash/redis'
import { maxCatalogPayloadBytes } from '../../events/cached-event-catalog.ts'
import type { EventReadCache } from '../../events/cached-event-catalog.ts'
import type { EventCacheConfig } from './event-cache-config.ts'

export const catalogSlotCount = 64

// Initialize a new random generation if Redis loses the generation key on its own.
const readSlot = [
  "local generation = redis.call('GET', KEYS[1])",
  'if not generation then',
  '  generation = ARGV[1]',
  "  redis.call('SET', KEYS[1], generation)",
  'end',
  "return {generation, redis.call('GET', KEYS[2]) or ''}",
].join('\n')

const writeSlot = [
  "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end",
  "redis.call('PSETEX', KEYS[2], ARGV[2], ARGV[3])",
  'return 1',
].join('\n')

export function createUpstashEventCache(config: EventCacheConfig): EventReadCache {
  const redis = new Redis({
    url: config.url, token: config.token, retry: false, automaticDeserialization: false,
    signal: () => AbortSignal.timeout(config.timeoutMs), enableAutoPipelining: false, enableTelemetry: false,
  })
  const prefix = config.namespace + ':events:v1:'
  const generationKey = prefix + 'generation'
  const slot = (key: string) => prefix + 'slot:' + createHash('sha256').update(key).digest().readUInt32BE() % catalogSlotCount
  return {
    async read(key) {
      const result = await redis.eval<[string], [string, string]>(readSlot, [generationKey, slot(key)], [randomUUID()])
      if (!Array.isArray(result) || typeof result[0] !== 'string' || typeof result[1] !== 'string') {
        throw new Error('Invalid Redis catalog response')
      }
      return { generation: result[0], value: result[1] || undefined }
    },
    async write(key, generation, value, ttlMs) {
      if (ttlMs <= 0 || Buffer.byteLength(value) > maxCatalogPayloadBytes) return
      await redis.eval(writeSlot, [generationKey, slot(key)], [generation, Math.min(ttlMs, config.ttlMs), value])
    },
    async invalidate() {
      await redis.set(generationKey, randomUUID())
    },
  }
}
