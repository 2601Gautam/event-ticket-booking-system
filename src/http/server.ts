import { once } from 'node:events'
import { createServer } from 'node:http'
import { createPool } from '../infrastructure/postgres/pool.ts'
import { readApiConfig, shutdownServer } from './lifecycle.ts'
import { createAuthenticatedApi } from './authenticated-api.ts'
import { logUnexpected } from './http-error.ts'
import { readEventCacheConfig } from '../infrastructure/redis/event-cache-config.ts'
import { createUpstashEventCache } from '../infrastructure/redis/upstash-event-cache.ts'

const config = readApiConfig()
const pool = createPool()
pool.on('error', error => logUnexpected(error))

try {
  const cache = readEventCacheConfig()
  const app = createAuthenticatedApi(pool, {
    ...config, secureSessionCookie: config.host === '0.0.0.0',
    catalogCache: cache && {
      cache: createUpstashEventCache(cache),
      ttlMs: cache.ttlMs,
      onFailure: operation => console.warn('Catalog cache operation failed:', operation),
    },
  })
  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, app)
  server.listen(config.port, config.host)
  await once(server, 'listening')
  const stop = shutdownServer(server, () => pool.end())
  function onSignal() {
    void stop().catch(error => {
      logUnexpected(error)
      process.exitCode = 1
    })
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  console.log(config.host === '127.0.0.1'
    ? 'Local ticket API listening at http://127.0.0.1:' + config.port
    : 'Ticket API listening on port ' + config.port)
} catch (error) {
  await pool.end()
  logUnexpected(error)
  process.exitCode = 1
}
