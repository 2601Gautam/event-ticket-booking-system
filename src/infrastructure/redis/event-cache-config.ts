export interface EventCacheConfig {
  url: string
  token: string
  namespace: string
  ttlMs: number
  timeoutMs: number
}

function integer(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number) {
  const raw = env[name] ?? String(fallback)
  const value = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isInteger(value) || value < min || value > max) {
    throw new Error('Invalid ' + name)
  }
  return value
}

function upstashHost(value: string | undefined): URL | undefined {
  const url = value && URL.canParse(value) ? new URL(value) : undefined
  if (!url || url.protocol !== 'https:' || !/^[a-z0-9-]+\.upstash\.io$/.test(url.hostname) ||
      url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return
  return url
}

export function readEventCacheConfig(env: NodeJS.ProcessEnv = process.env): EventCacheConfig | undefined {
  const enabled = env.EVENT_CACHE_ENABLED
  if (enabled === undefined || enabled === 'false') return
  if (enabled !== 'true') throw new Error('Invalid EVENT_CACHE_ENABLED')
  if (env.APP_ENV !== 'staging') throw new Error('Event caching is restricted to staging')

  const namespace = env.EVENT_CACHE_NAMESPACE ?? 'staging:house-list'
  if (!/^staging:[a-z0-9-]{1,48}$/.test(namespace)) throw new Error('Invalid EVENT_CACHE_NAMESPACE')
  const url = upstashHost(env.STAGING_UPSTASH_REDIS_REST_URL)
  if (!url) throw new Error('Invalid STAGING_UPSTASH_REDIS_REST_URL')
  if (env.PRODUCTION_UPSTASH_REDIS_REST_URL !== undefined) {
    const production = upstashHost(env.PRODUCTION_UPSTASH_REDIS_REST_URL)
    if (!production || production.hostname === url.hostname) throw new Error('Staging and production Upstash endpoints must be distinct')
  }
  const token = env.STAGING_UPSTASH_REDIS_REST_TOKEN
  if (!token || /\s/.test(token)) throw new Error('Invalid STAGING_UPSTASH_REDIS_REST_TOKEN')

  return {
    url: url.origin, token, namespace,
    ttlMs: integer(env, 'EVENT_CACHE_TTL_MS', 15000, 1000, 30000),
    timeoutMs: integer(env, 'EVENT_CACHE_TIMEOUT_MS', 100, 20, 1000),
  }
}
