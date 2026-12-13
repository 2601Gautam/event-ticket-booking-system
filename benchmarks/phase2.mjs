import { randomBytes } from 'node:crypto'
import { createAuthenticatedApi } from '../src/http/authenticated-api.ts'
import { passwords } from '../src/auth/passwords.ts'
import { accessTokens } from '../src/auth/access-tokens.ts'
import { measureAuthentication } from './phase3-auth.mjs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import pg from 'pg'
import { Events } from '../src/events/event-service.ts'
import { Bookings } from '../src/bookings/booking-service.ts'
import { MemoryStore } from '../src/infrastructure/memory-store.ts'
import { TransactionalEvents } from '../src/events/transactional-events.ts'
import { TransactionalBookings } from '../src/bookings/transactional-bookings.ts'
import { PostgresStore } from '../src/infrastructure/postgres/postgres-store.ts'
import { createLocalApi } from './phase2-api.ts'
import { localWorkloadUrl } from '../src/infrastructure/postgres/database-target.ts'

const adminUrl = localWorkloadUrl(process.env, 'PG_BENCH_ADMIN_URL')
const output = process.argv[2]
if (!output) throw new Error('Provide an output JSON path')
const sizes = [100, 1000, 10000]
const phase3 = process.argv.includes('--phase3')
const concurrency = phase3 ? [1, 10, 25, 50, 100] : [1, 5, 10, 25, 50]
const operations = ['create', 'list', 'retrieve', 'search', 'book', 'cancel', 'add', 'history', 'mixed']
const seed = 20261211
const owner = '20000000-0000-4000-8000-000000000001'
const clock = () => 0
const filter = { name: 'Show 2', venue: 'Hall 2', category: 'music', from: 1000, to: 1020, minPrice: 100, maxPrice: 700 }
const page = { limit: 101, offset: 0 }
const id = n => '10000000-0000-4000-8000-' + String(n + 1).padStart(12, '0')
const details = i => ({
  code: 'E' + i, name: 'Show ' + (i % 16), venue: 'Hall ' + (i % 4),
  category: i % 2 ? 'Stage' : 'Music', price: 100 + i % 900, startsAt: 1000 + i % 30, seats: 20000,
})
const utc = n => new Date(n).toISOString()
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim()
const prisma = createRequire(import.meta.url).resolve('prisma/build/index.js')

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const n = sorted.length
  if (!n) return null
  const percentile = p => sorted[Math.ceil(n * p) - 1]
  return { n, mean: sorted.reduce((a, b) => a + b, 0) / n, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) }
}

function instrument(pool) {
  let metrics
  pool.on('connect', client => {
    const query = client.query.bind(client)
    let began
    client.query = (sql, ...args) => {
      const current = metrics
      if (!current) return query(sql, ...args)
      const started = performance.now()
      const verb = sql.trim().split(/\s+/, 1)[0]
      const done = () => {
        const elapsed = performance.now() - started
        current.queries.push(elapsed)
        ;(current.byVerb[verb] ??= []).push(elapsed)
        if (elapsed >= 10) current.slowQueries[verb] = (current.slowQueries[verb] ?? 0) + 1
        if (verb === 'BEGIN') began = started
        if ((verb === 'COMMIT' || verb === 'ROLLBACK') && began !== undefined) {
          current.transactions.push(performance.now() - began)
          began = undefined
        }
      }
      if (typeof args.at(-1) === 'function') {
        const callback = args.pop()
        return query(sql, ...args, (...result) => { done(); callback(...result) })
      }
      return query(sql, ...args).finally(done)
    }
  })
  const connect = pool.connect.bind(pool)
  pool.connect = callback => {
    if (!metrics) return callback ? connect(callback) : connect()
    const current = metrics
    const start = performance.now()
    current.poolPeakWaiting = Math.max(current.poolPeakWaiting, pool.waitingCount + Number(pool.idleCount === 0 && pool.totalCount >= pool.options.max))
    const done = () => {
      current.acquire.push(performance.now() - start)
      current.poolPeakBusy = Math.max(current.poolPeakBusy, pool.totalCount - pool.idleCount)
    }
    if (callback) return connect((...args) => { done(); callback(...args) })
    return connect().finally(done)
  }
  return { start: () => { metrics = { queries: [], transactions: [], acquire: [], slowQueries: {}, byVerb: {}, poolPeakBusy: 0, poolPeakWaiting: 0 }; return metrics },
    stop: () => { metrics = undefined } }
}

function workload(name, index) {
  return name === 'mixed' ? ['list', 'search', 'book', 'cancel', 'add', 'history'][index % 6] : name
}
function seededIndexes(size, count) {
  let state = seed
  return Array.from({ length: count }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % size
  })
}

async function run(db, path, name, size, vus, count) {
  global.gc?.()
  let events, bookings, store
  const memory = path === 'memory'
  const authenticated = path === 'authenticated'
  const http = path === 'http' || authenticated
  const indexes = seededIndexes(size, count)
  let nextEvent = size
  const initialHistory = Math.min(size, 10000)
  const initialSeats = Array(size).fill(20000)
  for (let i = 0; i < initialHistory; i++) initialSeats[i % size]--
  if (memory) {
    store = new MemoryStore()
    for (let i = 0; i < size; i++) store.save({ ...details(i), id: id(i), seats: initialSeats[i] })
    for (let i = 0; i < initialHistory; i++) {
      const event = store.findEvent(id(i % size))
      store.commitBooking(event, { id: id(i), eventId: event.id, userId: owner, tickets: 1,
        totalPrice: event.price, bookedAt: 0, status: 'confirmed' })
    }
    events = new Events(store, clock, () => id(nextEvent++))
    bookings = new Bookings(store, owner, clock)
  } else {
    store = db.store
    await db.pool.query('TRUNCATE bookings, events')
    await db.pool.query(`INSERT INTO events(id,code,code_key,name,venue,category,starts_at,price,seats)
      SELECT id,code,lower(code),name,venue,category,to_timestamp(ms/1000.0),price,seats
      FROM json_to_recordset($1) AS t(id uuid,code text,name text,venue text,category text,ms bigint,price bigint,seats bigint)`,
      [JSON.stringify(Array.from({ length: size }, (_, i) => ({ ...details(i), id: id(i), ms: details(i).startsAt, seats: initialSeats[i] })))])
    await db.pool.query(`INSERT INTO bookings(id,event_id,user_id,tickets,total_price,booked_at,status)
      SELECT id,id,$1,1,price,to_timestamp(0),'confirmed' FROM events`, [owner])
    events = new TransactionalEvents(store, clock, () => id(nextEvent++))
    bookings = new TransactionalBookings(store, owner, clock)
  }

  const route = '/api/events'
  const history = '/api/bookings/me'
  const filterQuery = new URLSearchParams({ ...filter, from: utc(filter.from), to: utc(filter.to) })
  async function callHttp(method, route, body) {
    const headers = authenticated ? { authorization: 'Bearer ' + db.token } : {}
    if (body) headers['content-type'] = 'application/json'
    const response = await fetch((authenticated ? db.secureBase : db.base) + route, {
      method, headers, ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const payload = await response.json()
    if (!response.ok) throw Object.assign(new Error('HTTP operation rejected'), { code: payload.error?.code ?? String(response.status) })
    return payload.data
  }

  const expectedSeats = [...initialSeats]
  const expectedCancelled = new Set()
  let created = 0, booked = 0, unexpected = 0, rejected = 0
  const failures = {}
  async function operation(i) {
    const kind = workload(name, i)
    const index = indexes[i], eventId = id(index)
    const pathId = route + '/' + eventId
    const draft = details(size + i)
    const invalid = kind === 'book' && i % 11 === 0
    try {
      switch (kind) {
        case 'create':
          if (http) await callHttp('POST', route, { ...draft, startsAt: utc(draft.startsAt) })
          else await events.create(draft)
          created++
          break
        case 'list':
          if (http) await callHttp('GET', route)
          else if (memory) events.upcoming().slice(0, page.limit)
          else await events.upcoming({}, page)
          break
        case 'retrieve':
          if (http) await callHttp('GET', route + '?limit=1&offset=' + index)
          else if (memory) events.upcoming().slice(index, index + 2)
          else await events.upcoming({}, { limit: 2, offset: index })
          break
        case 'search':
          if (http) await callHttp('GET', route + '/search?' + filterQuery)
          else if (memory) events.search(filter).slice(0, page.limit)
          else await events.upcoming(filter, page)
          break
        case 'history':
          if (http) await callHttp('GET', history)
          else if (memory) bookings.mine().slice(0, page.limit)
          else await bookings.mine(page)
          break
        case 'book':
          if (http) await callHttp('POST', pathId + '/book', { tickets: invalid ? 0 : 1 })
          else await bookings.book(eventId, invalid ? 0 : 1)
          if (invalid) unexpected++
          expectedSeats[index]--
          booked++
          break
        case 'cancel': {
          const target = i % size
          if (http) await callHttp('POST', '/api/bookings/' + id(target) + '/cancel')
          else await bookings.cancel(id(target))
          expectedSeats[target]++
          expectedCancelled.add(id(target))
          break
        }
        case 'add':
          if (http) await callHttp('POST', pathId + '/add-seats', { seats: 1 })
          else await events.addSeats(eventId, 1)
          expectedSeats[index]++
          break
      }
    } catch (error) {
      if (invalid && error.code === 'INVALID_INPUT') rejected++
      else {
        unexpected++
        const code = error.code ?? 'unclassified'
        failures[code] = (failures[code] ?? 0) + 1
      }
    }
  }

  const metrics = memory ? null : db.metrics.start()
  const latency = new Array(count)
  const cpu = process.cpuUsage(), before = process.memoryUsage()
  let rssPeak = before.rss, heapPeak = before.heapUsed
  let cursor = 0
  const lockSamples = []
  let sampling = Promise.resolve()
  const timer = !memory && vus > 1 ? setInterval(() => {
    sampling = sampling.then(async () => {
      const { rows: [row] } = await db.observe.query("SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [db.name])
      lockSamples.push(row.waiting)
    })
  }, 100) : undefined
  const startedAt = new Date().toISOString()
  const started = performance.now()
  await Promise.all(Array.from({ length: vus }, async () => {
    while (cursor < count) {
      const i = cursor++
      const tick = performance.now()
      await operation(i)
      latency[i] = performance.now() - tick
      if (i % 20 === 0) {
        const sample = process.memoryUsage()
        rssPeak = Math.max(rssPeak, sample.rss)
        heapPeak = Math.max(heapPeak, sample.heapUsed)
      }
    }
  }))
  const durationMs = performance.now() - started
  const consumed = process.cpuUsage(cpu)
  clearInterval(timer)
  await sampling
  db.metrics.stop()
  const inventory = memory ? store.all() : await store.all()
  const bookingRows = memory ? store.bookingsFor(owner) : await store.bookingsFor(owner)
  const stateDiscrepancies = inventory.filter(e => e.seats !== (expectedSeats[Number(e.id.slice(-12)) - 1] ?? 20000)).length +
    Math.abs(inventory.length - size - created) + Math.abs(bookingRows.length - initialHistory - booked) +
    bookingRows.filter(b => (b.status === 'cancelled') !== expectedCancelled.has(b.id)).length
  return { path, name, size, vus, count, startedAt, durationMs, latency: stats(latency), opsPerSecond: count * 1000 / durationMs,
    unexpected, rejected, unexpectedRate: unexpected / count, rejectionRate: rejected / count,
    failures, stateDiscrepancies, cpu: consumed, cpuOneCorePercent: (consumed.user + consumed.system) / (durationMs * 10),
    memory: { before, after: process.memoryUsage(), rssPeak, heapPeak },
    sql: metrics && { queriesPerOp: metrics.queries.length / count, roundTripMs: stats(metrics.queries),
      byVerb: Object.fromEntries(Object.entries(metrics.byVerb).map(([verb, times]) => [verb, stats(times)])),
      transactionMs: stats(metrics.transactions), acquisitionMs: stats(metrics.acquire),
      lockSamples, poolPeakBusy: metrics.poolPeakBusy, poolPeakWaiting: metrics.poolPeakWaiting, slowQueries: metrics.slowQueries } }
}

const dbName = 'ticket_bench_' + randomUUID().replaceAll('-', '')
const admin = new pg.Pool({ connectionString: adminUrl, connectionTimeoutMillis: 5000 })
const results = [], plans = {}
let pool, observer, server, secureServer, created = false
try {
  await admin.query('CREATE DATABASE "' + dbName + '"')
  created = true
  const url = new URL(adminUrl)
  url.pathname = '/' + dbName
  execFileSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    env: { ...process.env, DIRECT_URL: url.href }, stdio: 'ignore', timeout: 60000,
  })
  pool = new pg.Pool({ connectionString: url.href, max: 10, connectionTimeoutMillis: 5000,
    lock_timeout: 2000, statement_timeout: 15000, idle_in_transaction_session_timeout: 10000 })
  observer = new pg.Pool({ connectionString: adminUrl, max: 1, connectionTimeoutMillis: 5000 })
  const metrics = instrument(pool)
  const store = new PostgresStore(pool)
  await store.createUser({ id: owner, email: 'benchmark@example.test' })
  server = createLocalApi(store, { actor: owner, clock, logError: () => {} }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  let authentication
  let token, secureBase
  if (phase3) {
    const key = randomBytes(32)
    const hash = await passwords.hash('Disposable benchmark passphrase!')
    await pool.query("UPDATE users SET role='ADMIN', password_hash=$2 WHERE id=$1", [owner, hash])
    token = (await accessTokens(key, clock).issue(owner)).accessToken
    secureServer = createAuthenticatedApi(pool, { signingKey: key, clock }).listen(0, '127.0.0.1')
    await once(secureServer, 'listening')
    secureBase = 'http://127.0.0.1:' + secureServer.address().port
    authentication = await measureAuthentication(pool, { key, clock, hash, owner, stats })
  }
  const db = { pool, store, token, secureBase, observe: observer, name: dbName, metrics, base: 'http://127.0.0.1:' + server.address().port }
  const environment = (await pool.query(`SELECT current_setting('server_version') AS postgres,
    current_setting('shared_buffers') AS shared_buffers,current_setting('max_connections') AS max_connections,
    current_setting('track_io_timing') AS track_io_timing, current_setting('fsync') AS fsync,
    current_setting('synchronous_commit') AS synchronous_commit`)).rows[0]
  const metadata = { commit: git('rev-parse', 'HEAD'), clean: !git('status', '--porcelain'), seed, sizes, concurrency,
    repetitions: 3, sequentialOperations: 100, mixedLoadOperations: 300, warmupOperations: 20, poolMax: 10,
    node: process.version, v8: process.versions.v8, platform: os.platform(), release: os.release(),
    cpu: os.cpus()[0].model.trim(), logicalCpus: os.cpus().length, ramBytes: os.totalmem(), environment,
    backend: process.env.PG_BENCH_BACKEND ?? 'unspecified' }
  for (const size of sizes) {
    const cases = (phase3 ? ['http', 'authenticated'] : ['memory', 'postgres', 'http']).flatMap(path => operations.map(name => [path, name, 1, 100]))
    if (size === 10000) for (const vus of concurrency) {
      cases.push(['http', 'mixed', vus, 300])
      if (phase3) cases.push(['authenticated', 'mixed', vus, 300])
    }
    for (const [path, name, vus, count] of cases) {
      await run(db, path, name, size, vus, 20)
      for (let trial = 1; trial <= 3; trial++) results.push({ trial, ...await run(db, path, name, size, vus, count) })
    }
    await pool.query('ANALYZE')
    const reads = {
      list: "SELECT id,code,name,venue,category,starts_at,price,seats FROM events WHERE deleted_at IS NULL AND starts_at > to_timestamp(0) ORDER BY starts_at,id LIMIT 101",
      search: "SELECT id,code,name,venue,category,starts_at,price,seats FROM events WHERE deleted_at IS NULL AND starts_at > to_timestamp(0) AND strpos(lower(name),'show 2') > 0 AND strpos(lower(venue),'hall 2') > 0 AND lower(category)='music' AND starts_at BETWEEN to_timestamp(1) AND to_timestamp(1.02) AND price BETWEEN 100 AND 700 ORDER BY starts_at,id LIMIT 101",
      history: "SELECT id,event_id,user_id,tickets,total_price,booked_at,status FROM bookings WHERE user_id=$1 ORDER BY booked_at,id LIMIT 101",
      confirmed: "SELECT COALESCE(sum(tickets),0) FROM bookings WHERE event_id=$1 AND status='confirmed'",
    }
    plans[size] = {}
    for (const [name, sql] of Object.entries(reads)) plans[size][name] = (await pool.query(
      'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql, name === 'history' ? [owner] : name === 'confirmed' ? [id(0)] : [],
    )).rows[0]['QUERY PLAN'][0]
    const databaseStats = (await pool.query(`SELECT xact_commit,xact_rollback,blks_read,blks_hit,
      temp_files,temp_bytes,deadlocks,blk_read_time,blk_write_time FROM pg_stat_database WHERE datname=current_database()`)).rows[0]
    writeFileSync(output, JSON.stringify({ metadata, results, plans, databaseStats, authentication }, null, 2) + '\n')
    console.log('Completed', size, 'events')
  }
  if (results.some(r => r.unexpected || r.stateDiscrepancies ||
      (r.path !== 'memory' && !r.sql?.queriesPerOp))) process.exitCode = 1
} finally {
  if (secureServer) await new Promise(resolve => secureServer.close(() => resolve()))
  if (server) await new Promise(resolve => server.close(() => resolve()))
  if (pool) await pool.end()
  if (observer) await observer.end()
  if (created) await admin.query('DROP DATABASE "' + dbName + '"')
  await admin.end()
}
