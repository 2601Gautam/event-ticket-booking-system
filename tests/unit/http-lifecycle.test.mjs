import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readApiConfig, shutdownServer } from '../../src/http/lifecycle.ts'

const JWT_SIGNING_KEY = Buffer.alloc(32, 55).toString('base64url')

test('API config requires a canonical JWT key and validates ports and origins', () => {
  assert.equal(readApiConfig({ JWT_SIGNING_KEY }).port, 3000)
  assert.deepEqual(readApiConfig({ JWT_SIGNING_KEY, CORS_ORIGINS: 'https://example.test' }).origins, ['https://example.test'])
  assert.throws(() => readApiConfig({}), /JWT_SIGNING_KEY/)
  assert.throws(() => readApiConfig({ JWT_SIGNING_KEY: 'short' }), /JWT_SIGNING_KEY/)
  assert.throws(() => readApiConfig({ JWT_SIGNING_KEY, CORS_ORIGINS: '*' }), /CORS_ORIGINS/)
  for (const value of ['0', '65536', '1.2', '-1']) {
    assert.throws(() => readApiConfig({ JWT_SIGNING_KEY, API_PORT: value }), /API_PORT/)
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
