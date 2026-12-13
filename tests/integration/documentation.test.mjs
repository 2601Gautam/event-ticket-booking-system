import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

test('README and guide links resolve after reorganizing reports', () => {
  const missing = []
  const files = ['README.md', 'infra/ec2/README.md', 'qa/phase8-final/README.md',
    'benchmarks/scale8/README.md', 'frontend/ASSETS.md', 'prompts/README.md',
    ...readdirSync('docs', {recursive: true}).filter(f => f.endsWith('.md')).map(f => 'docs/' + f)]
  for (const file of files) {
    const content = readFileSync(file, 'utf8')
    for (const [, href] of content.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      if (/^(https?:|mailto:)/.test(href)) continue
      if (!existsSync(resolve(dirname(file), decodeURIComponent(href)))) missing.push([file, href])
    }
  }
  assert.deepEqual(missing, [])
})

test('repository landing page leads with phase charts and keeps source in modules', () => {
  const readme = readFileSync('README.md', 'utf8')
  const chart = readme.indexOf('(docs/figures/phases-1-4.svg)')
  assert.ok(chart >= 0 && chart < readme.indexOf('(qa/phase8-final/discovery.png)'))
  const wrappers = ['benchmark.mjs', 'events.ts', 'bookings.ts', 'memory-store.ts']
  assert.deepEqual(wrappers.filter(file => existsSync(file)), [])
})
