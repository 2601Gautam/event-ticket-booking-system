import pg from 'pg'

export function createPool(env: NodeJS.ProcessEnv = process.env): pg.Pool {
  const connectionString = env.DATABASE_URL
  if (!connectionString || !/^postgres(?:ql)?:\/\//.test(connectionString) || !URL.canParse(connectionString)) {
    throw new Error('DATABASE_URL must be a PostgreSQL connection URL')
  }
  const size = env.PG_POOL_MAX ?? '10'
  const max = Number(size)
  if (!/^\d+$/.test(size) || max < 1 || max > 100) {
    throw new Error('PG_POOL_MAX must be an integer between 1 and 100')
  }
  const mode = env.PG_CONNECTION_MODE ?? 'direct'
  if (mode !== 'direct' && mode !== 'transaction-pooler') {
    throw new Error('PG_CONNECTION_MODE must be direct or transaction-pooler')
  }
  const sessionTimeouts = mode === 'direct' ? {
    lock_timeout: timeout(env, 'PG_LOCK_TIMEOUT_MS', 2000),
    statement_timeout: timeout(env, 'PG_STATEMENT_TIMEOUT_MS', 15000),
    idle_in_transaction_session_timeout: timeout(env, 'PG_IDLE_TRANSACTION_TIMEOUT_MS', 10000),
  } : {}
  return new pg.Pool({
    connectionString, max, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000,
    ...sessionTimeouts,
  })
}

function timeout(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const value = env[key] ?? String(fallback)
  const milliseconds = Number(value)
  if (!/^\d+$/.test(value) || milliseconds < 1 || milliseconds > 2147483647) {
    throw new Error(key + ' must be a positive PostgreSQL timeout in milliseconds')
  }
  return milliseconds
}
