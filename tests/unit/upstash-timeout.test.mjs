import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { createUpstashEventCache } from '../../src/infrastructure/redis/upstash-event-cache.ts'
import { CachedEventCatalog } from '../../src/events/cached-event-catalog.ts'

test('SDK aborts a stalled REST request and the catalog resumes cache operations after recovery', async t => {
  let stalled = true, attempts = 0, value
  const service = createServer(async (req, res) => {
    attempts++
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    if (stalled) return
    const command = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const write = String(command[1]).includes('PSETEX')
    if (write) value = command.at(-1)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ result: write ? 1 : ['fixture-generation', value ?? ''] }))
  }).listen(0, '127.0.0.1')
  t.after(() => {
    service.closeAllConnections()
    return new Promise(resolve => service.close(resolve))
  })
  await once(service, 'listening')
  const cache = createUpstashEventCache({
    url: 'http://127.0.0.1:' + service.address().port, token:'test-token', namespace:'staging:timeout',
    timeoutMs:150, ttlMs:2000,
  })
  let loads = 0
  const failures = []
  const catalog = new CachedEventCatalog(cache, async () => {loads++;return []}, {
    ttlMs:2000,onFailure: operation => failures.push(operation),
  })
  const page = {offset:0,limit:13}
  assert.deepEqual(await catalog.upcoming({}, page), [])
  assert.equal(attempts, 1)
  assert.deepEqual(failures, ['read'])
  stalled = false
  assert.deepEqual(await catalog.upcoming({}, page), [])
  assert.deepEqual(await catalog.upcoming({}, page), [])
  assert.equal(loads, 2)
  assert.equal(attempts, 4)
})
