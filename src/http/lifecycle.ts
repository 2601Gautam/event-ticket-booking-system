import type { Server } from 'node:http'

export function readApiConfig(env: NodeJS.ProcessEnv = process.env) {
  const raw = env.JWT_SIGNING_KEY ?? ''
  const signingKey = Buffer.from(raw, 'base64url')
  if (signingKey.length < 32 || signingKey.toString('base64url') !== raw) {
    throw new Error('JWT_SIGNING_KEY must be a base64url-encoded secret of at least 32 bytes')
  }
  const onRender = env.RENDER === 'true'
  const rawPort = onRender ? (env.PORT ?? '') : (env.API_PORT ?? '3000')
  const port = Number(rawPort)
  if (!/^\d+$/.test(rawPort) || port < 1 || port > 65535) throw new Error('Invalid API_PORT')
  const origins = (env.CORS_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean)
  for (const origin of origins) {
    if (!URL.canParse(origin)) throw new Error('Invalid CORS_ORIGINS')
    const parsed = new URL(origin)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
    if (parsed.origin !== origin || (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local))) {
      throw new Error('Invalid CORS_ORIGINS')
    }
  }
  if (onRender && (!origins.length || origins.some(origin => !origin.startsWith('https://')))) {
    throw new Error('Render requires exact HTTPS CORS_ORIGINS')
  }
  return { signingKey, port, origins, host: onRender ? '0.0.0.0' : '127.0.0.1' }
}

export function runtimeSettings(env: NodeJS.ProcessEnv = process.env) {
  const api = readApiConfig(env)
  if (env.RENDER !== 'true') return { api, database: env, maxActive: undefined }

  if (env.NODE_ENV !== 'production' || !['staging', 'production'].includes(env.APP_ENV ?? '') ||
      api.origins.some(origin => origin.includes('*')) || env.DIRECT_URL || env.PG_TEST_ADMIN_URL) {
    throw Error('Render requires isolated runtime credentials and exact HTTPS origins')
  }

  const url = URL.parse(env.DATABASE_URL ?? '')
  if (env.PG_CONNECTION_MODE !== 'transaction-pooler' || !url ||
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !/^ep-[a-z0-9-]+-pooler\.[a-z0-9.-]+\.neon\.tech$/.test(url.hostname) ||
      !url.username || !url.password || url.pathname.length < 2 || (url.port && url.port !== '5432') ||
      url.searchParams.get('sslmode') !== 'verify-full' ||
      url.searchParams.getAll('sslmode').length !== 1 ||
      [...url.searchParams.keys()].some(key => !['sslmode', 'channel_binding'].includes(key))) {
    throw Error('Render requires a pooled Neon runtime URL with sslmode=verify-full')
  }

  const size = env.PG_POOL_MAX ?? '4'
  if (!/^[1-4]$/.test(size)) throw Error('Render Free requires PG_POOL_MAX between 1 and 4')
  return { api, database: { ...env, PG_POOL_MAX: size }, maxActive: 16 }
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
