import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { localWorkloadUrl } from '../../src/infrastructure/postgres/database-target.ts'

const prismaCli = createRequire(import.meta.url).resolve('prisma/build/index.js')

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

export async function migrate(pool) {
  const url = new URL(pool.options.connectionString)
  const admin = new URL(localWorkloadUrl(process.env, 'PG_TEST_ADMIN_URL'))
  if (url.host !== admin.host || url.protocol !== admin.protocol || url.search || url.hash ||
      !/^\/ticket_test_[a-f0-9]{32}$/.test(url.pathname)) {
    throw new Error('Test migrations require a disposable local test database')
  }
  await promisify(execFile)(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    env: { ...process.env, DIRECT_URL: url.href }, timeout: 60000,
  })
}
