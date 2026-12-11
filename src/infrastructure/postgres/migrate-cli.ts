import { createPool } from './pool.ts'
import { migrate } from './migrate.ts'

const pool = createPool()
try {
  await migrate(pool)
  console.log('PostgreSQL migrations are up to date.')
} finally {
  await pool.end()
}
