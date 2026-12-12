import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { Redis } from '@upstash/redis'
import { readEventCacheConfig } from '../../src/infrastructure/redis/event-cache-config.ts'
import { catalogSlotCount, createUpstashEventCache } from '../../src/infrastructure/redis/upstash-event-cache.ts'

const requested = process.env.RUN_UPSTASH_STAGING_TESTS === '1'

test('managed Upstash staging supports TTL and fencing across independent clients', { skip: !requested }, async () => {
  const namespace = 'staging:experiment-' + randomUUID()
  const config = readEventCacheConfig({ ...process.env, EVENT_CACHE_NAMESPACE: namespace })
  assert.ok(config, 'Enable the cache with staging-scoped settings before running the cloud test')
  const redis = new Redis({
    url: config.url, token: config.token, retry: false,
    signal: () => AbortSignal.timeout(config.timeoutMs), enableTelemetry: false,
  })
  const [a, b] = [createUpstashEventCache(config), createUpstashEventCache(config)]
  const prefix = namespace + ':events:v1:'
  try {
    assert.equal(await redis.ping(), 'PONG')
    const original = await a.read('upcoming')
    assert.equal(original.value, undefined)
    const payload = JSON.stringify({ status: 'original' })
    await a.write('upcoming', original.generation, payload, 3000)
    assert.equal((await b.read('upcoming')).value, payload)

    await b.invalidate()
    const current = await b.read('upcoming')
    assert.notEqual(current.generation, original.generation)
    await b.write('upcoming', current.generation, 'new', 3000)
    await a.write('upcoming', original.generation, 'delayed old query', 3000)
    assert.equal((await a.read('upcoming')).value, 'new')

    await b.write('upcoming', current.generation, 'short-lived', 80)
    await sleep(220)
    assert.equal((await a.read('upcoming')).value, undefined)
  } catch (error) {
    if (error instanceof assert.AssertionError) throw error
    throw new Error('Managed Upstash staging probe failed during a Redis operation')
  } finally {
    const keys = [prefix + 'generation', ...Array.from({length:catalogSlotCount}, (_, i)=>prefix+'slot:'+i)]
    await redis.del(...keys).catch(() => { throw new Error('Managed Upstash smoke namespace cleanup failed') })
  }
})
