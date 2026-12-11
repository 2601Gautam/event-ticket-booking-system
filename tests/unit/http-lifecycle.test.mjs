import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readLocalConfig, shutdownServer } from '../../src/http/lifecycle.ts'

const actor = '20000000-0000-4000-8000-000000000001'

test('local config requires a fixed actor and rejects production or invalid ports', () => {
  assert.deepEqual(readLocalConfig({ API_ACTOR_ID: actor }), { actor, port: 3000 })
  assert.deepEqual(readLocalConfig({ API_ACTOR_ID: actor, API_PORT: '4321' }), { actor, port: 4321 })
  assert.throws(() => readLocalConfig({}), /API_ACTOR_ID/)
  assert.throws(() => readLocalConfig({ API_ACTOR_ID: actor, NODE_ENV: 'production' }), /local development/)
  for (const value of ['0', '65536', '1.2', '-1']) {
    assert.throws(() => readLocalConfig({ API_ACTOR_ID: actor, API_PORT: value }), /API_PORT/)
  }
})

test('shutdown drains a pending response and closes database resources exactly once', async () => {
  let finish
  const ready = Promise.withResolvers()
  const server = createServer((_request, response) => {
    finish = () => response.end('done')
    ready.resolve()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let closeCount = 0
  const response = fetch('http://127.0.0.1:' + server.address().port)
  await ready.promise
  const stop = shutdownServer(server, async () => { closeCount++ })
  const first = stop()
  assert.equal(stop(), first)
  assert.equal(closeCount, 0)
  finish()
  assert.equal(await (await response).text(), 'done')
  await first
  assert.equal(closeCount, 1)
  assert.equal(server.listening, false)
})
