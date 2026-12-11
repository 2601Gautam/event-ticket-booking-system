export function localWorkloadUrl(env: NodeJS.ProcessEnv, key: 'PG_TEST_ADMIN_URL' | 'PG_BENCH_ADMIN_URL'): string {
  if (env.NODE_ENV === 'production') throw new Error('Database workloads are disabled in production')
  const raw = env[key]
  const url = raw && URL.canParse(raw) ? new URL(raw) : undefined
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', '[::1]'].includes(url.hostname) || !url.port ||
      url.pathname !== '/postgres' || url.search || url.hash) {
    throw new Error(key + ' must target local PostgreSQL on an explicit loopback port and /postgres')
  }
  return url.href
}
