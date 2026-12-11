import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import pg from 'pg'
import { localWorkloadUrl } from '../src/infrastructure/postgres/database-target.ts'
import { stagingTargets } from '../src/infrastructure/postgres/staging-target.ts'

const targets = process.argv.includes('--local')
  ? { loopback: localWorkloadUrl(process.env, 'PG_BENCH_ADMIN_URL') }
  : stagingTargets(process.env)
const output = process.argv[2]
if (!output) throw new Error('Specify a cloud output file')
const results = []
async function sample(operation) {
  const start = performance.now()
  await operation()
  return performance.now() - start
}
async function readOnly(client) {
  await client.query('BEGIN READ ONLY')
  try { await client.query('SELECT 1') }
  finally { await client.query('ROLLBACK') }
}

for (const [connection, connectionString] of Object.entries(targets)) {
  for (let trial = 1; trial <= 3; trial++) {
    const reusable = new pg.Client({ connectionString, connectionTimeoutMillis: 8000 })
    const warm = [], fresh = []
    try {
      await reusable.connect()
      await readOnly(reusable)
      for (let i = 0; i < 10; i++) warm.push(await sample(() => readOnly(reusable)))
    } finally { await reusable.end() }
    for (let i = 0; i < 3; i++) {
      const client = new pg.Client({ connectionString, connectionTimeoutMillis: 8000 })
      try {
        fresh.push(await sample(async () => {
          await client.connect()
          await readOnly(client)
        }))
      } finally { await client.end() }
    }
    results.push({ connection, trial, warmReadOnlyMs: warm, freshConnectionAndReadOnlyMs: fresh })
  }
}
writeFileSync(output, JSON.stringify({
  node: process.version, platform: process.platform,
  commit: execFileSync('git', ['rev-parse','HEAD'], { encoding:'utf8' }).trim(),
  capturedAt: new Date().toISOString(), results,
}, null, 2) + '\n')
