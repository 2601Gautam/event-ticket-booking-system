import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

// Read the published aggregates, including their rounding and trial selection.
function table(file) {
  const rows = readFileSync('docs/' + file + '.md', 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('|')).map(line => line.split('|').slice(1, -1).map(s => s.trim()))
  return (prefix, column, occurrence = 0) => {
    const row = rows.filter(cells => prefix.every((value, i) => value === cells[i]))[occurrence]
    const value = Number(row?.[column]?.split(' ')[0].replaceAll(',', ''))
    if (!(value > 0 && Number.isFinite(value))) throw Error('Missing measurement in ' + file + ' for ' + prefix)
    return value
  }
}

const memory = table('PERFORMANCE')
const api = table('phases/2/PHASE2-PERFORMANCE')
const jwt = table('phases/3/PHASE3-PERFORMANCE')
const pool = table('phases/4/PHASE4-STRESS')
const browser = table('phases/5/PHASE5-RELEASE')
const database = table('phases/7/PHASE7-BENCHMARK') // Re-tabulated Phase 6 control
const cache = table('phases/7/PHASE7-MANAGED-RESULTS')
const gateway = table('phases/8/PHASE8-BENCHMARK')

const panels = [
  ['Event creation · operations/s', '10k events · in memory',
    ['Scan', memory(['create'], 5)], ['Index', memory(['create'], 5, 1)]],
  ['Mixed API · requests/s', '10k events · Docker',
    ['1 user', api(['1'], 5)], ['50 users', api(['50'], 5)]],
  ['JWT verification · mean ms', '1 client · isolated',
    ['Raw key', jwt(['Raw key', 'verify', '1'], 3)], ['Reused key', jwt(['Reused key', 'verify', '1'], 3)]],
  ['Mixed API · requests/s', '100 users · pool size',
    ['10 slots', pool(['10', 'Mixed'], 2)], ['30 slots', pool(['30', 'Mixed'], 2)]],
  ['Mobile LCP · median ms', 'Simulated mobile',
    ['Before', browser(['mobile', 'LCP ms'], 2)], ['After', browser(['mobile', 'LCP ms'], 3)]],
  ['Mixed API · mean trial p95 ms', '10k events · baseline',
    ['50 users', database(['10000', 'mixed', '50'], 8)], ['100 users', database(['10000', 'mixed', '100'], 8)]],
  ['Repeated search · p95 ms', '1 user · staging',
    ['Cache off', cache(['repeat-search', 'off'], 4)], ['Cache on', cache(['repeat-search', 'on'], 4)]],
  ['Successful requests/s · median', '50 clients · 4 workers',
    ['Original', gateway(['50', 'Original'], 3)], ['Revised', gateway(['50', 'Revised'], 3)]],
]

function panel([title, scope, first, second], index) {
  const x = 24 + (index % 2) * 430
  const y = 20 + Math.floor((index % 4) / 2) * 166
  const max = Math.max(first[1], second[1])
  const bars = [first, second].map(([name, value], i) => {
    const width = (202 * value / max).toFixed(2)
    return `<g transform="translate(0 ${83 + i * 32})">
      <text>${name}</text>
      <rect x="102" y="-12" width="${width}" height="13" fill="${i ? '#bf3726' : '#52514c'}"/>
      <text x="394" text-anchor="end" font-weight="bold">${value.toLocaleString('en-US', {maximumFractionDigits: 4})}</text>
    </g>`
  }).join('\n')
  return `<g id="phase-${index + 1}" transform="translate(${x} ${y})">
    <text y="15" fill="#a12d1e" font-size="15" font-weight="bold">PHASE 0${index + 1}</text>
    <text x="394" y="15" text-anchor="end" fill="#55534c">${scope}</text>
    <text y="47" font-size="20" font-weight="bold">${title}</text>
    ${bars}
  </g>`
}

function chart(start) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 870 332" width="870" height="332" role="img" aria-labelledby="title">
  <title id="title">Phases ${start + 1}–${start + 4}. Each pair has its own zero-based scale.</title>
  <rect width="870" height="332" fill="#faf9f6"/>
  <path d="M435 20V312 M24 166H846" stroke="#d6d1ca"/>
  <g font-family="Arial, sans-serif" font-size="16" fill="#191919">
  ${panels.slice(start, start + 4).map((p, i) => panel(p, start + i)).join('\n')}
  </g>
</svg>\n`
}

export const charts = new Map([
  ['docs/figures/phases-1-4.svg', chart(0)],
  ['docs/figures/phases-5-8.svg', chart(4)],
])

if (import.meta.main) {
  mkdirSync('docs/figures', { recursive: true })
  for (const [file, svg] of charts) writeFileSync(file, svg)
}
