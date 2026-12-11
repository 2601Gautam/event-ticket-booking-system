import { once } from 'node:events'
import { createServer } from 'node:http'
import { createPool } from '../infrastructure/postgres/pool.ts'
import { readApiConfig, shutdownServer } from './lifecycle.ts'
import { createAuthenticatedApi } from './authenticated-api.ts'
import { logUnexpected } from './http-error.ts'

const config = readApiConfig()
const pool = createPool()
pool.on('error', error => logUnexpected(error))

try {
  const app = createAuthenticatedApi(pool, config)
  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, app)
  server.listen(config.port, '127.0.0.1')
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
  console.log('Local ticket API listening at http://127.0.0.1:' + config.port)
} catch (error) {
  await pool.end()
  logUnexpected(error)
  process.exitCode = 1
}
