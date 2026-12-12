import assert from 'node:assert/strict'
import test from 'node:test'
import { CachedEventCatalog } from '../../src/events/cached-event-catalog.ts'

const page = { offset: 0, limit: 13 }
const event = { id: '50000000-0000-4000-8000-000000000001', code:'show', name:'Show', venue:'Hall', category:'Music', startsAt: 10_000, price: 20, seats: 2 }

function fixture({ clock = () => 0, load = async () => [event] } = {}) {
  let generation = 'one', loads = 0, failures = 0, writes = 0
  const values = new Map()
  const cache = {
    async read(key) { return { generation, value: values.get(key) } },
    async write(key, expected, value) {
      if (generation === expected) { values.set(key, value); writes++ }
    },
    async invalidate() { generation += '!' },
  }
  const catalog = new CachedEventCatalog(cache, async (...args) => { loads++; return load(...args) },
    { clock, ttlMs: 1000, onFailure: () => { failures++ } })
  return { cache, catalog, values, counts: () => ({ loads, failures, writes }) }
}

test('caches first pages and canonicalizes eligible filters without sharing distinct results', async () => {
  const { catalog, counts } = fixture()
  await catalog.upcoming({ category: 'Music', venue: 'Hall' }, page)
  assert.deepEqual(await catalog.upcoming({ venue: 'Hall', category: 'Music' }, page), [event])
  assert.equal(counts().loads, 1)
  await catalog.upcoming({ category: 'Theatre' }, page)
  for (let i = 0; i < 2; i++) {
    await catalog.upcoming({ name: 'Show' }, page)
    await catalog.upcoming({}, { ...page, offset: 1 })
  }
  assert.deepEqual(counts(), { loads: 6, writes: 2, failures: 0 })
})

test('expires cached rows at their start boundary and recovers from invalid payloads and Redis failures', async () => {
  let now = 9500
  const { catalog, cache, values, counts } = fixture({ clock: () => now, load: async () => now < event.startsAt ? [event] : [] })
  await catalog.upcoming({}, page)
  now = 10_000
  assert.deepEqual(await catalog.upcoming({}, page), [])
  const key = [...values.keys()][0]
  values.set(key, '{"events":[{}]}')
  assert.deepEqual(await catalog.upcoming({}, page), [])
  const read = cache.read
  cache.read = async () => { throw Error('unavailable') }
  assert.deepEqual(await catalog.upcoming({}, page), [])
  cache.read = read
  assert.deepEqual(await catalog.upcoming({}, page), [])
  assert.deepEqual(counts(), { loads: 4, failures: 1, writes: 3 })
})

test('shares a concurrent miss per generation and skips stale repopulation after a write', async () => {
  let release, loading
  const started = new Promise(resolve => { loading = resolve })
  const slow = new Promise(resolve => { release = resolve })
  let calls = 0
  const { catalog, counts } = fixture({ load: () => ++calls === 1 ? (loading(), slow) : Promise.resolve([{ ...event, seats: 1 }]) })
  const old = catalog.upcoming({}, page)
  await started
  const oldPeer = catalog.upcoming({}, page)
  await Promise.resolve()
  await catalog.afterCommit(Promise.resolve('booked'))
  assert.equal((await catalog.upcoming({}, page))[0].seats, 1)
  release([event])
  assert.deepEqual(await old, await oldPeer)
  assert.equal((await catalog.upcoming({}, page))[0].seats, 1)
  assert.deepEqual(counts(), { loads: 2, failures: 0, writes: 1 })
})

test('failed PostgreSQL mutations keep the cache and Redis failures do not reject a committed mutation', async () => {
  const { catalog, cache, counts } = fixture()
  await catalog.upcoming({}, page)
  await assert.rejects(catalog.afterCommit(Promise.reject(new Error('rollback'))), /rollback/)
  await catalog.upcoming({}, page)
  assert.equal(counts().loads, 1)
  cache.invalidate = async () => { throw Error('timeout') }
  assert.equal(await catalog.afterCommit(Promise.resolve('committed')), 'committed')
  await catalog.upcoming({}, page)
  assert.equal(counts().loads, 2)
  assert.equal(counts().failures, 1)
})
