import express from 'express'
import { accountEmail, bookingEmail } from '../infrastructure/brevo.ts'
import { hostname } from 'node:os'
import { isIP } from 'node:net'
import { edgeRuntime } from './edge-runtime.ts'
import { sharedAuthCounter } from '../infrastructure/redis/auth-counter.ts'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createPool } from '../infrastructure/postgres/pool.ts'
import { runtimeSettings, shutdownServer } from './lifecycle.ts'
import { createAuthenticatedApi } from './authenticated-api.ts'
import { logUnexpected } from './http-error.ts'
import { readEventCacheConfig } from '../infrastructure/redis/event-cache-config.ts'
import { createUpstashEventCache } from '../infrastructure/redis/upstash-event-cache.ts'

const { api: config, database, maxActive } = runtimeSettings()
const pool = createPool(database)
pool.on('error', error => logUnexpected(error))

try {
  const internal = process.env.INTERNAL_CONTAINER === 'true'
  const proxy = process.env.TRUSTED_PROXY_IP
  if (proxy && !isIP(proxy)) throw Error('TRUSTED_PROXY_IP must identify one ingress address')
  const limits = sharedAuthCounter(process.env,config.signingKey)
  const probeQuery = {text:'SELECT 1',query_timeout:1000}
  const edge = edgeRuntime({maxActive,instance:hostname(),probe:async()=>{await pool.query(probeQuery)},
    log:entry=>console.log(JSON.stringify(entry))})
  const cache = readEventCacheConfig()
  const app = createAuthenticatedApi(pool, {
    ...config, secureSessionCookie: config.host === '0.0.0.0',
    accountMail: accountEmail(process.env),
    sendReceipt: bookingEmail(process.env),
    authCounter: limits?.consume, reserveAccount: limits?.reserveAccount,
    catalogCache: cache && {
      cache: createUpstashEventCache(cache),
      ttlMs: cache.ttlMs,
      onFailure: operation => console.warn('Catalog cache operation failed:', operation),
    },
  })
  if (proxy) app.set('trust proxy',proxy)
  const root = express().disable('x-powered-by').use(edge.middleware,app)
  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, root)
  server.listen(config.port, internal ? '0.0.0.0' : config.host)
  await once(server, 'listening')
  const stop = shutdownServer(server, () => pool.end())
  function onSignal() {
    edge.drain()
    void stop().catch(error => {
      logUnexpected(error)
      process.exitCode = 1
    })
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  console.log(!internal && config.host === '127.0.0.1'
    ? 'Local ticket API listening at http://127.0.0.1:' + config.port
    : 'Ticket API listening on port ' + config.port)
} catch (error) {
  await pool.end()
  logUnexpected(error)
  process.exitCode = 1
}
