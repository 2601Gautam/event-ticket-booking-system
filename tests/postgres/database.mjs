import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { localWorkloadUrl } from '../../src/infrastructure/postgres/database-target.ts'

export const adminUrl = process.env.PG_TEST_ADMIN_URL

export async function isolatedDatabase(t) {
  const name = 'ticket_test_' + randomUUID().replaceAll('-', '')
  const admin = new pg.Pool({ connectionString: localWorkloadUrl(process.env, 'PG_TEST_ADMIN_URL'), connectionTimeoutMillis: 5000 })
  let pool
  let created = false
  t.after(async () => {
    try {
      if (pool) await pool.end()
      if (created) await admin.query(`DROP DATABASE "${name}"`)
    } finally {
      await admin.end()
    }
  })
  await admin.query(`CREATE DATABASE "${name}"`)
  created = true
  const url = new URL(adminUrl)
  url.pathname = '/' + name
  pool = new pg.Pool({ connectionString: url.href, connectionTimeoutMillis: 5000 })
  return pool
}
