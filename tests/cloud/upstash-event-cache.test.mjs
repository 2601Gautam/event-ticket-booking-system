import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { Redis } from '@upstash/redis'
import request from 'supertest'
import { accessTokens } from '../../src/auth/access-tokens.ts'
import { passwords } from '../../src/auth/passwords.ts'
import { createAuthenticatedApi } from '../../src/http/authenticated-api.ts'
import { adminUrl, isolatedDatabase, migrate } from '../postgres/database.mjs'
import { readEventCacheConfig } from '../../src/infrastructure/redis/event-cache-config.ts'
import { catalogSlotCount, createUpstashEventCache } from '../../src/infrastructure/redis/upstash-event-cache.ts'

const requested = process.env.RUN_UPSTASH_STAGING_TESTS === '1'

function stagingFixture(t) {
  const namespace = 'staging:experiment-' + randomUUID()
  const config = readEventCacheConfig({ ...process.env, EVENT_CACHE_NAMESPACE: namespace })
  assert.ok(config, 'Enable the cache with staging-scoped settings before running the cloud test')
  const redis = new Redis({
    url: config.url, token: config.token, retry: false,
    signal: () => AbortSignal.timeout(config.timeoutMs), enableTelemetry: false,
  })
  const prefix = namespace + ':events:v1:'
  t.after(async () => {
    const keys = [prefix + 'generation', ...Array.from({length:catalogSlotCount}, (_, i)=>prefix+'slot:'+i)]
    await redis.del(...keys).catch(() => { throw new Error('Managed Upstash smoke namespace cleanup failed') })
  })
  return { config, redis }
}

test('managed Upstash staging supports TTL and fencing across independent clients', { skip: !requested }, async t => {
  const { config, redis } = stagingFixture(t)
  const [a, b] = [createUpstashEventCache(config), createUpstashEventCache(config)]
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
  }
})

test('managed Upstash caches an authenticated catalog across two APIs backed by loopback PostgreSQL', { skip: !requested }, async t => {
  assert.ok(adminUrl, 'The staging integration test requires PG_TEST_ADMIN_URL on loopback')
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const { config } = stagingFixture(t)
  const clock = () => Date.parse('2029-01-01T00:00:00Z')
  const signingKey = Buffer.alloc(32, 72)
  const id = randomUUID()
  await pool.query("INSERT INTO users (id,email,role,password_hash) VALUES ($1,'experiment-admin@example.test','ADMIN',$2)",
    [id, await passwords.hash('isolated experiment passphrase')])
  const { accessToken } = await accessTokens(signingKey, clock).issue(id)
  let fills = 0
  const apis = [0,1].map(() => {
    const cache = createUpstashEventCache(config)
    return request(createAuthenticatedApi(pool, {
      signingKey, clock, catalogCache:{
        cache:{...cache, async write(...args) { await cache.write(...args); fills++ }},
        ttlMs:config.ttlMs,
      },
    }))
  })
  const [a,b] = apis
  const auth = req => req.auth(accessToken, {type:'bearer'})
  const list = async api => (await auth(api.get('/api/events?limit=12')).expect(200)).body.data
  assert.deepEqual(await list(a), [])
  assert.deepEqual(await list(b), [])
  assert.equal(fills, 1)
  await auth(a.post('/api/events')).send({
    code:'STAGE',name:'Synthetic staging event',venue:'Hall',category:'Music',
    startsAt:'2030-01-01T00:00:00Z',price:100,seats:1,
  }).expect(201)
  assert.equal((await list(b))[0].name, 'Synthetic staging event')
  assert.equal(fills, 2)
})
