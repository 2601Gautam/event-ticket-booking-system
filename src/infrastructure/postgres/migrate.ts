import { readdir, readFile } from 'node:fs/promises'
import type { Pool } from 'pg'
import { inTransaction } from './transaction.ts'

export async function migrate(pool: Pool): Promise<void> {
  const directory = new URL('./migrations/', import.meta.url)
  const versions = (await readdir(directory)).filter(name => /^\d+-.+\.sql$/.test(name)).sort()
  await inTransaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock(226381041)')
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`)
    const applied = await client.query('SELECT version FROM schema_migrations')
    const installed = new Set(applied.rows.map(row => row.version))
    for (const version of versions) {
      if (installed.has(version)) continue
      await client.query(await readFile(new URL(version, directory), 'utf8'))
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version])
    }
  })
}
