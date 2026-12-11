import type { Server } from 'node:http'
import { isUuid } from './validation.ts'

export function readLocalConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV === 'production') throw new Error('This API is for local development only')
  const actor = env.API_ACTOR_ID
  if (!isUuid(actor)) throw new Error('API_ACTOR_ID must be the UUID of an existing development user')
  const rawPort = env.API_PORT ?? '3000'
  const port = Number(rawPort)
  if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) throw new Error('Invalid API_PORT')
  return { actor, port }
}

export function shutdownServer(server: Server, closeDatabase: () => Promise<void>): () => Promise<void> {
  let shutdown: Promise<void> | undefined
  return () => {
    shutdown ??= new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve())
    }).finally(closeDatabase)
    return shutdown
  }
}
