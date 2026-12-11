import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { accessTokens } from '../src/auth/access-tokens.ts'

const output = process.argv[2]
if (!output) throw new Error('Specify output path')
const tokens = accessTokens(randomBytes(32), () => 0)
const actor = '20000000-0000-4000-8000-000000000001'
const signed = await tokens.issue(actor)
const results = []
for (const [operation, call] of Object.entries({
  issue: () => tokens.issue(actor), verify: () => tokens.verify(signed.accessToken),
})) {
  for (const vus of [1, 25, 100]) {
    for (let warmup = 0; warmup < 500; warmup++) await call()
    for (let trial = 1; trial <= 3; trial++) {
      let cursor = 0
      const count = 4000, latency = new Float64Array(count)
      const cpu = process.cpuUsage(), start = performance.now()
      await Promise.all(Array.from({ length: vus }, async () => {
        while (cursor < count) {
          const i = cursor++, tick = performance.now()
          await call()
          latency[i] = performance.now() - tick
        }
      }))
      const durationMs = performance.now() - start
      const used = process.cpuUsage(cpu)
      latency.sort()
      const q = p => latency[Math.ceil(count * p) - 1]
      results.push({ trial, operation, vus, count, durationMs, cpu: used, opsPerSecond: count * 1000 / durationMs,
        meanMs: latency.reduce((a,b)=>a+b,0)/count, p50Ms:q(.5), p95Ms:q(.95), p99Ms:q(.99) })
    }
  }
}
writeFileSync(output, JSON.stringify({ node: process.version,
  commit: execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), results },null,2)+'\n')
