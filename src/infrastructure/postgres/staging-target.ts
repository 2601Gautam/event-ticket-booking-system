function neonUrl(raw: string | undefined, key: string, pooled: boolean): URL {
  const url = raw && URL.canParse(raw) ? new URL(raw) : undefined
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.neon\.tech$/.test(url.hostname) ||
      url.hostname.split('.')[0].endsWith('-pooler') !== pooled ||
      (url.port !== '' && url.port !== '5432') || !url.username || !url.password ||
      !/^\/[\w-]+$/.test(url.pathname) || url.hash ||
      [...url.searchParams.keys()].some(name => !['sslmode', 'channel_binding'].includes(name)) ||
      url.searchParams.getAll('sslmode').length !== 1 ||
      !['require', 'verify-full'].includes(url.searchParams.get('sslmode') ?? '') ||
      url.searchParams.getAll('channel_binding').length > 1 ||
      (url.searchParams.has('channel_binding') && url.searchParams.get('channel_binding') !== 'require')) {
    throw new Error('Invalid Neon staging safety configuration for ' + key)
  }
  return url
}

function endpoint(url: URL): string {
  return url.hostname.replace(/-pooler\./, '.')
}

export function stagingTargets(env: NodeJS.ProcessEnv): { pooled: string; direct: string } {
  if (env.NODE_ENV === 'production') throw new Error('Staging workloads are disabled in production mode')
  const productionPool = neonUrl(env.DATABASE_URL, 'DATABASE_URL', true)
  const productionDirect = neonUrl(env.DIRECT_URL, 'DIRECT_URL', false)
  const pool = neonUrl(env.STAGING_DATABASE_URL, 'STAGING_DATABASE_URL', true)
  const direct = neonUrl(env.STAGING_DIRECT_URL, 'STAGING_DIRECT_URL', false)
  if (endpoint(productionPool) !== endpoint(productionDirect) || productionPool.pathname !== productionDirect.pathname ||
      endpoint(pool) !== endpoint(direct) || pool.pathname !== direct.pathname ||
      [productionPool, productionDirect].some(target => endpoint(target) === endpoint(direct))) {
    throw new Error('Neon staging and production must have distinct, matched endpoint pairs')
  }
  return { pooled: pool.href, direct: direct.href }
}
