import { once } from 'node:events'
import { createServer } from 'node:http'
import { createPool } from '../infrastructure/postgres/pool.ts'
import { PostgresStore } from '../infrastructure/postgres/postgres-store.ts'
import { readLocalConfig, shutdownServer } from './lifecycle.ts'
import { createLocalApi } from './local-api.ts'

const config = readLocalConfig()
const pool = createPool()
pool.on('error', error => console.error('Idle PostgreSQL connection failed', error))

try {
  const store = new PostgresStore(pool)
  const actor = await store.findUser(config.actor)
  if (!actor) throw new Error('API_ACTOR_ID does not correspond to a persisted user')
  const app = createLocalApi(store, { actor: actor.id })
  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, app)
  server.listen(config.port, '127.0.0.1')
  await once(server, 'listening')
  const stop = shutdownServer(server, () => pool.end())
  function onSignal() {
    void stop().catch(error => {
      console.error('API shutdown failed', error)
      process.exitCode = 1
    })
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  console.log('Local ticket API listening at http://127.0.0.1:' + config.port)
} catch (error) {
  await pool.end()
  throw error
}
