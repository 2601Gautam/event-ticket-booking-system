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
  return new pg.Pool({ connectionString, max, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000 })
}
