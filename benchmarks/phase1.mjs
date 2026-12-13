import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import { performance } from 'node:perf_hooks'
import { Events } from '../src/events/event-service.ts'
import { Bookings } from '../src/bookings/booking-service.ts'
import { MemoryStore } from '../src/infrastructure/memory-store.ts'

const sizes = [100, 1000, 10000]
const counts = [100, 1000, 10000]
const runs = 3
const seed = 20261211
const clock = () => 0
const workloads = ['create', 'retrieve', 'search', 'book', 'cancel', 'history', 'mixed']
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

function dataset(index) {
  return {
    code: 'E' + index, name: 'Show ' + (index % 16), venue: 'Hall ' + (index % 4),
    category: index % 2 === 0 ? 'Music' : 'Stage', price: 100 + index % 900,
    startsAt: 1000 + index % 30, seats: 20000,
  }
}

function randomIndexes(size, count) {
  let state = seed
  return Array.from({ length: count }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % size
  })
}

function measure(workload, size, count) {
  const store = new MemoryStore()
  const events = new Events(store, clock)
  const bookings = new Bookings(store, 'benchmark', clock)
  const catalog = Array.from({ length: size }, (_, index) => events.create(dataset(index)))
  const indexes = randomIndexes(size, count)
  const prepared = []
  const expectedSeats = new Map(catalog.map(event => [event.id, event.seats]))
  if (workload === 'cancel' || workload === 'history') {
    const preload = workload === 'history' ? size : count
    const preloadIndexes = randomIndexes(size, preload)
    for (const index of preloadIndexes) {
      const id = catalog[index].id
      prepared.push(bookings.book(id, 1))
      expectedSeats.set(id, expectedSeats.get(id) - 1)
    }
  }

  const inputs = workload === 'create'
    ? Array.from({ length: count }, (_, index) => dataset(size + index))
    : indexes.map(index => catalog[index].id)
  const filter = { name: 'Show 2', venue: 'Hall 2', category: 'music', from: 1000, to: 1020, minPrice: 100, maxPrice: 700 }
  const pending = []
  let nextCancellation = 0
  const operations = {
    create: index => events.create(inputs[index]),
    retrieve: () => events.upcoming(),
    search: () => events.search(filter),
    book: index => bookings.book(inputs[index], 1),
    cancel: index => bookings.cancel(prepared[index].id),
    history: () => bookings.mine(),
    mixed: index => {
      if (index % 4 === 3 && nextCancellation < pending.length) return bookings.cancel(pending[nextCancellation++].id)
      const booking = bookings.book(inputs[index], 1)
      pending.push(booking)
      return booking
    },
  }
  if (global.gc) global.gc()
  const latencies = new Float64Array(count)
  const before = process.memoryUsage()
  let sampledRssPeak = before.rss
  let sampledHeapPeak = before.heapUsed
  let failures = 0
  let firstError
  let lastResult
  const cpuStart = process.cpuUsage()
  const start = performance.now()
  for (let index = 0; index < count; index++) {
    const tick = performance.now()
    try {
      lastResult = operations[workload](index)
    } catch (error) {
      failures++
      firstError ??= String(error)
    }
    latencies[index] = performance.now() - tick
    if ((index + 1) % 100 === 0) {
      const sample = process.memoryUsage()
      sampledRssPeak = Math.max(sampledRssPeak, sample.rss)
      sampledHeapPeak = Math.max(sampledHeapPeak, sample.heapUsed)
    }
  }
  const wallMs = performance.now() - start
  const cpu = process.cpuUsage(cpuStart)
  const after = process.memoryUsage()

  for (let index = 0; index < count; index++) {
    if (workload === 'create') continue
    if (workload === 'book' || (workload === 'mixed' && index % 4 !== 3)) {
      expectedSeats.set(inputs[index], expectedSeats.get(inputs[index]) - 1)
    }
    if (workload === 'cancel') {
      const id = prepared[index].eventId
      expectedSeats.set(id, expectedSeats.get(id) + 1)
    }
  }
  if (workload === 'mixed') {
    for (let index = 0; index < count / 4; index++) {
      const id = inputs[index + Math.floor(index / 3)]
      expectedSeats.set(id, expectedSeats.get(id) + 1)
    }
  }
  const available = events.upcoming()
  const history = bookings.mine()
  const expectedHistory = { book: count, cancel: count, history: size, mixed: count * 3 / 4 }[workload] ?? 0
  const inventoryCorrect = available.length === size + (workload === 'create' ? count : 0) &&
    available.every(event => event.seats === (expectedSeats.get(event.id) ?? 20000)) &&
    history.length === expectedHistory &&
    history.filter(record => record.status === 'cancelled').length ===
      (workload === 'cancel' ? count : workload === 'mixed' ? count / 4 : 0)
  const sorted = Array.from(latencies).sort((a, b) => a - b)
  const percentile = fraction => sorted[Math.ceil(count * fraction) - 1]
  return {
    workload, size, count, wallMs, meanMs: sorted.reduce((a, b) => a + b, 0) / count,
    p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99),
    opsPerSecond: count * 1000 / wallMs,
    cpu, cpuPercentOfOneCore: (cpu.user + cpu.system) / (wallMs * 10),
    before, after, sampledRssPeak, sampledHeapPeak, failures, failureRate: failures / count,
    firstError, inventoryCorrect, lastResultCount: Array.isArray(lastResult) ? lastResult.length : undefined,
  }
}

const target = process.argv[2]
if (!target) throw new Error('Usage: node --expose-gc benchmarks/phase1.mjs <output.json>')
const metadata = {
  commit: git('rev-parse', 'HEAD'), gitStatus: git('status', '--porcelain'),
  capturedAt: new Date().toISOString(), node: process.version, v8: process.versions.v8,
  platform: os.platform(), release: os.release(), arch: os.arch(), cpu: os.cpus()[0].model.trim(),
  logicalCpus: os.cpus().length, totalRamBytes: os.totalmem(), seed, sizes, counts, runs,
  warmupOperations: 100, execArgv: process.execArgv,
}
const results = []
for (const size of sizes) {
  for (const workload of workloads) {
    const warmup = measure(workload, size, 100)
    if (warmup.failures || !warmup.inventoryCorrect) throw new Error(JSON.stringify(warmup))
    for (const count of counts) {
      for (let run = 1; run <= runs; run++) results.push({ run, ...measure(workload, size, count) })
    }
  }
  writeFileSync(target, JSON.stringify({ metadata, results }, null, 2) + '\n')
  console.log('Completed', size, 'events')
}
if (results.some(result => result.failures || !result.inventoryCorrect)) process.exitCode = 1
