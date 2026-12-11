import assert from 'node:assert/strict'
import { fork, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes, randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import pg from 'pg'
import { passwords } from '../src/auth/passwords.ts'
import { accessTokens } from '../src/auth/access-tokens.ts'
import { stagingTargets } from '../src/infrastructure/postgres/staging-target.ts'
import { localWorkloadUrl } from '../src/infrastructure/postgres/database-target.ts'

const [output, mode = 'local'] = process.argv.slice(2)
if (!output || !['local', 'staging', 'smoke'].includes(mode)) throw new Error('Specify output and local, staging, or smoke mode')
const cloud = mode === 'staging'
const targets = cloud ? stagingTargets(process.env) : null
const admin = new pg.Pool({ connectionString: targets?.direct ?? localWorkloadUrl(process.env, 'PG_BENCH_ADMIN_URL'),
  max: 2, connectionTimeoutMillis: 8000 })
const runId = randomBytes(8).toString('hex')
const database = 'ticket_stress_' + runId
const role = 'ticket_stress_' + runId
const date = Date.UTC(2030, 0, 1)
const key = randomBytes(32)
const actors = Array.from({ length: cloud ? 25 : 1000 }, randomUUID)
const events = Array.from({ length: 100 }, randomUUID)
const levels = cloud ? [1, 5, 10, 25] : mode === 'smoke' ? [1, 10] : [1, 10, 50, 100, 250, 500, 1000]
const limits = { p95Ms: cloud ? 1800 : 500, p99Ms: cloud ? 3000 : 1000, unexpectedRate: .01 }
const results = [], stops = []
const workers = []
let seed, url, createdRole = false, createdDb = false, dockerId, info
let stage = 'setup'
const commit = execFileSync('git', ['rev-parse','HEAD'], { encoding:'utf8' }).trim()
const save = () => writeFileSync(output, JSON.stringify({
  mode, commit, node:process.version, os:os.platform(), cpu:os.cpus()[0].model.trim(),
  logicalCpu:os.cpus().length, ramBytes:os.totalmem(), database:info, levels, limits,
  source: 'closed loop, deterministic operation schedule; flash uses a simultaneous one-request burst',
  results, stops
}, null, 2) + '\n')

function stats(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a,b) => a-b)
  const p = q => sorted[Math.ceil(sorted.length*q)-1]
  return { n:sorted.length, mean:sorted.reduce((a,b)=>a+b,0)/sorted.length, p50:p(.5), p95:p(.95), p99:p(.99), max:sorted.at(-1) }
}
function ipc(child, payload) {
  return new Promise((resolve, reject) => {
    const closed = () => { child.off('message', received); reject(new Error('Benchmark worker exited')) }
    const received = data => { child.off('exit', closed); resolve(data) }
    child.once('exit', closed)
    child.once('message', received)
    child.send(payload, error => { if (error) { child.off('message', received); child.off('exit', closed); reject(error) } })
  })
}
async function addWorker(max) {
  const child = fork(new URL('./phase4-stress-worker.mjs', import.meta.url), {
    execArgv:[], env:{ SystemRoot:process.env.SystemRoot, PATH:process.env.PATH }, stdio:['ignore','ignore','inherit','ipc'],
  })
  workers.push(child)
  const {port} = await ipc(child, { url, max, key:key.toString('hex'), date, cloud })
  return { child, base:'http://127.0.0.1:' + port }
}
async function removeWorkers() {
  await Promise.all(workers.splice(0).map(async child => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const closed = once(child,'exit')
    child.send('close', () => {})
    await closed
  }))
}
async function clean() {
  await seed.query('DELETE FROM bookings WHERE event_id=ANY($1::uuid[]) AND user_id=ANY($2::uuid[])', [events,actors])
  await seed.query('DELETE FROM events WHERE id=ANY($1::uuid[]) AND code LIKE $2', [events, 'stress-' + runId + '-%'])
}
async function reset(count, capacity) {
  await clean()
  await seed.query(`INSERT INTO events(id, code, code_key, name, venue, category, starts_at, price, seats)
    SELECT id, $2 || i, $2 || i, 'Phase 4 Stress', 'Fixture Hall', 'Music', $3, 200, $4
    FROM unnest($1::uuid[]) WITH ORDINALITY AS t(id,i)`,
    [events.slice(0,count), 'stress-' + runId + '-', new Date(date+60000),capacity])
}
function databaseResources() {
  if (!dockerId) return null
  const [usage, memory] = execFileSync('docker',['exec',dockerId,'sh','-c',
    'awk \'$1=="usage_usec" {print $2}\' /sys/fs/cgroup/cpu.stat; cat /sys/fs/cgroup/memory.current'],
    {encoding:'utf8',timeout:5000}).trim().split(/\s+/).map(Number)
  return { usage, memory }
}
const schedule = ['list','search','book','history','book','cancel','list','search','book','cancel']
async function trial(group, workload, users, trialNumber, duration, quota, tokens) {
  const flash = workload === 'flash'
  const mixed = workload === 'mixed' || workload === 'sustained'
  const count = flash || workload === 'hot' ? 1 : 100
  const capacity = flash ? 10 : 1000000
  await reset(count,capacity)
  const responses = [], bookingIds = new Set(), cancelledIds = new Set()
  const lockWaiters = []
  let observing = Promise.resolve()
  let dbBefore = null, dbAfter = null
  if (trialNumber) dbBefore = databaseResources()
  await Promise.all(group.map(({child})=>ipc(child,'start')))
  const timer = !cloud && trialNumber ? setInterval(() => {
    observing = observing.then(async () => {
      const {rows:[row]} = await admin.query(`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname=$1 AND wait_event_type='Lock'`,[database])
      lockWaiters.push(row.n)
    })
  }, 50) : null
  const start = performance.now()
  const deadline = start + duration
  async function user(i) {
    const personal = []
    for(let n=0; quota ? n<quota : n===0 || performance.now()<deadline; n++) {
      let op = mixed ? schedule[(n+i)%schedule.length] : 'book'
      if (op==='cancel' && !personal.length) op='book'
      const base = group[(i+n)%group.length].base
      const event = events[(i*17+n*7)%count]
      const path = op==='book' ? '/api/events/'+event+'/book'
        : op==='cancel' ? '/api/bookings/'+personal.at(-1)+'/cancel'
        : op==='history' ? '/api/bookings/me?limit=20'
        : op==='search' ? '/api/events/search?name=Phase%204%20Stress&limit=20' : '/api/events?limit=20'
      const method = op==='book'||op==='cancel' ? 'POST' : 'GET'
      const at = performance.now()
      let status=0, code='NETWORK', effect
      try {
        const response = await fetch(base+path, { method, signal:AbortSignal.timeout(10000),
          headers:{ authorization:'Bearer '+tokens[i], 'content-type':'application/json' },
          body:op==='book' ? '{"tickets":1}' : undefined })
        const data = await response.json()
        status=response.status
        code=data.error?.code
        effect=data.data?.id
      } catch { /* counted as an unexpected request error */ }
      const successful = op==='book' ? status===201 && Boolean(effect) : status===200
      const rejected = flash && status===409 && code==='INSUFFICIENT_SEATS'
      if (successful && op==='book') {
        personal.push(effect)
        bookingIds.add(effect)
      }
      if (successful && op==='cancel') cancelledIds.add(personal.pop())
      responses.push({ op, status, code, successful, rejected, ms:performance.now()-at })
    }
  }
  try { await Promise.all(Array.from({length:users}, (_,i)=>user(i))) }
  finally { clearInterval(timer) }
  const seconds = (performance.now()-start)/1000
  const observed = await Promise.all(group.map(({child})=>ipc(child,'stop')))
  if (trialNumber) dbAfter = databaseResources()
  await observing
  const {rows} = await seed.query(`SELECT e.seats::int, coalesce(sum(b.tickets) FILTER(WHERE b.status='confirmed'),0)::int AS confirmed,
    count(b.id)::int AS bookings, count(b.id) FILTER(WHERE b.status='cancelled')::int AS cancellations
    FROM events e LEFT JOIN bookings b ON b.event_id=e.id WHERE e.id=ANY($1::uuid[]) GROUP BY e.id`,[events.slice(0,count)])
  const booked=responses.filter(r=>r.successful && r.op==='book').length
  const cancelled=responses.filter(r=>r.successful && r.op==='cancel').length
  const rejected=responses.filter(r=>r.rejected).length
  const errors=responses.filter(r=>!r.successful && !r.rejected)
  const total=(column)=>rows.reduce((n,r)=>n+r[column],0)
  const oversold=rows.reduce((n,r)=>n+Math.max(0,r.confirmed-capacity,-r.seats),0)
  const discrepancies=rows.filter(r=>r.seats+r.confirmed!==capacity).length + Math.abs(count-rows.length)
    + Number(total('bookings')!==booked) + Number(total('cancellations')!==cancelled)
    + Number(bookingIds.size!==booked) + Number(cancelledIds.size!==cancelled)
    + Number(flash && booked!==Math.min(10,users))
  const latency=stats(responses.map(r=>r.ms))
  const sqlErrors=Object.create(null)
  for(const metric of observed) for(const [code,n] of Object.entries(metric.sqlErrors)) sqlErrors[code]=(sqlErrors[code]??0)+n
  const unexpected=Object.create(null)
  for(const row of errors) {
    const code=row.status+':'+(row.code??'UNCLASSIFIED')
    unexpected[code]=(unexpected[code]??0)+1
  }
  const cpuUs=observed.reduce((n,m)=>n+m.cpu.user+m.cpu.system,0)
  return { workload, users, trial:trialNumber, pool:group.length===2?20:undefined, processes:group.length, seconds,
    requests:responses.length, throughput:responses.length/seconds, booked, bookingsPerSecond:booked/seconds,
    cancelled, rejected, unexpected, unexpectedRate:errors.length/responses.length, latency,
    operations:Object.fromEntries([...new Set(responses.map(r=>r.op))].map(op=>[op,stats(responses.filter(r=>r.op===op).map(r=>r.ms))])),
    oversold, discrepancies, duplicateBookingResponses:booked-bookingIds.size, duplicateCancellationResponses:cancelled-cancelledIds.size,
    sqlErrors, deadlocks:sqlErrors['40P01']??0,retries:0, poolPeakBusy:observed.map(m=>m.busy), poolPeakQueued:observed.map(m=>m.queued),
    poolMeanBusy:observed.map(m=>m.activeSamples.length?m.activeSamples.reduce((a,b)=>a+b,0)/m.activeSamples.length:null),
    acquisitionFailures:observed.reduce((n,m)=>n+m.acquireErrors,0),
    acquisition:stats(observed.flatMap(m=>m.acquisition)), transaction:stats(observed.flatMap(m=>m.transactions)),
    lockStatement:stats(observed.flatMap(m=>m.lockQueries)), lockWaiterSamples:stats(lockWaiters),
    sampledLockWaiterSeconds:timer?lockWaiters.reduce((a,b)=>a+b,0)*.05:null,
    appCpuCorePercent:cpuUs/1e4/seconds, appRssBytes:observed.map(m=>m.rss),
    databaseCpuCorePercent:dbAfter?(dbAfter.usage-dbBefore.usage)/1e4/seconds:null,
    databaseMemoryBytes:dbAfter?Math.max(dbBefore.memory,dbAfter.memory):null }
}
async function series(group, name, pool, workload, users, durations, quotas, tokens) {
  const [warm, measured] = durations
  await trial(group,workload,users,0,warm,quotas[0],tokens)
  const selection=[]
  for(let round=1;round<=3;round++){
    const entry=await trial(group,workload,users,round,measured,quotas[1],tokens)
    Object.assign(entry,{ name,pool,durationLimitMs:measured,requestQuotaPerUser:quotas[1]??null })
    results.push(entry)
    selection.push(entry)
    save()
    if(entry.discrepancies||entry.oversold) throw new Error('Inventory reconciliation failed')
    if(entry.unexpectedRate>.10) break
  }
  const pass=selection.length===3 && selection.every(r=>r.unexpectedRate<=limits.unexpectedRate
    && r.latency.p95<=limits.p95Ms && r.latency.p99<=limits.p99Ms)
  console.log(mode,name,workload,users,pool,pass?'within thresholds':'outside thresholds',
    selection.map(r=>Math.round(r.throughput)).join('/'))
  return pass
}
try {
  if (cloud) {
    seed=admin
    stage='staging runtime role'
    const password=randomBytes(24).toString('hex')
    await admin.query("CREATE ROLE "+role+" LOGIN PASSWORD '"+password+"'")
    createdRole=true
    await admin.query('GRANT USAGE ON SCHEMA public TO '+role)
    await admin.query('GRANT SELECT ON users, events, bookings TO '+role)
    await admin.query('GRANT INSERT ON bookings TO '+role)
    await admin.query('GRANT UPDATE (seats) ON events TO '+role)
    await admin.query('GRANT UPDATE (status) ON bookings TO '+role)
    for (const [setting,value] of [['lock_timeout','2s'],['statement_timeout','5s'],['idle_in_transaction_session_timeout','10s']])
      await admin.query("ALTER ROLE "+role+" SET "+setting+" = '"+value+"'")
    const pooled=new URL(targets.pooled)
    pooled.username=role
    pooled.password=password
    pooled.searchParams.set('sslmode','verify-full')
    url=pooled.href
  } else {
    dockerId=process.env.PG_STRESS_DOCKER_ID
    if(dockerId&&!/^[a-f0-9]{12,64}$/.test(dockerId)) throw new Error('Invalid isolated container ID')
    await admin.query('CREATE DATABASE "'+database+'"')
    createdDb=true
    const local=new URL(localWorkloadUrl(process.env,'PG_BENCH_ADMIN_URL'))
    local.pathname='/'+database
    url=local.href
    const prisma=createRequire(import.meta.url).resolve('prisma/build/index.js')
    execFileSync(process.execPath,[prisma,'migrate','deploy'],{env:{...process.env,DATABASE_URL:url,DIRECT_URL:url},
      stdio:'ignore',timeout:60000})
    seed=new pg.Pool({ connectionString:url,max:2 })
  }
  const {rows:[row]}=await seed.query(`SELECT version(),current_setting('max_connections')::int AS max_connections,
    current_setting('shared_buffers') AS shared_buffers`)
  info=row
  if(cloud) {
    stage='staging pooled role verification'
    const verify=new pg.Pool({connectionString:url,max:1,connectionTimeoutMillis:8000})
    try {
      const {rows:[settings]}=await verify.query(`SELECT current_setting('lock_timeout') AS lock,
        current_setting('statement_timeout') AS statement, current_setting('idle_in_transaction_session_timeout') AS idle,
        has_table_privilege('bookings','DELETE') AS can_delete, has_schema_privilege('public','CREATE') AS can_create`)
      info.runtime=settings
      assert.deepEqual(settings,{lock:'2s',statement:'5s',idle:'10s',can_delete:false,can_create:false})
    } finally { await verify.end() }
  }
  stage='fixture'
  await seed.query(`INSERT INTO users(id,email,password_hash) SELECT id,id::text || '@stress.example.test',$2 FROM unnest($1::uuid[]) id`,[actors,await passwords.hash('Disposable benchmark fixture passphrase')])
  const tokens=await Promise.all(actors.map(async id=>(await accessTokens(key,()=>date).issue(id)).accessToken))
  stage='workloads'
  const base=await addWorker(10)
  const bounds=cloud?[1,4]:mode==='smoke'?[1,2]:[null,null]
  const durations=cloud?[0,0]:mode==='smoke'?[100,200]:[650,2000]
  for(const workload of cloud ? ['mixed'] : ['hot','distributed','mixed','flash']) {
    for(const users of levels){
      const pass=await series([base],'progression',10,workload,users,durations,workload==='flash'?[1,1]:bounds,tokens)
      if(!pass){stops.push({workload,users,reason:'threshold exceeded'});save();break}
    }
  }
  if(!cloud && mode==='local') {
    const mixed=results.filter(r=>r.name==='progression'&&r.workload==='mixed')
    const stable=levels.filter(n=>mixed.filter(r=>r.users===n).length===3 && mixed.filter(r=>r.users===n)
      .every(r=>r.unexpectedRate<=limits.unexpectedRate&&r.latency.p95<=limits.p95Ms&&r.latency.p99<=limits.p99Ms)).at(-1)
    const comparisonUsers=Math.min(100,stable??1)
    await series([base],'sustained',10,'sustained',stable??1,[2500,15000],[null,null],tokens)
    const peer=await addWorker(10)
    await series([base,peer],'two-process',20,'flash',100,[0,0],[1,1],tokens)
    await series([base,peer],'two-process',20,'mixed',comparisonUsers,durations,[null,null],tokens)
    await removeWorkers()
    for(const size of [5,10,20,30]) {
      const worker=await addWorker(size)
      for(const workload of ['hot','distributed','mixed'])
        await series([worker],'pool-comparison',size,workload,comparisonUsers,durations,[null,null],tokens)
      await removeWorkers()
    }
    const parity=await addWorker(10)
    for(const users of [1,5,10,25]) await series([parity],'cloud-parity',10,'mixed',users,[0,0],[1,4],tokens)
  }
  save()
} catch(error) {
  console.error('Benchmark failed at',stage, /^[A-Z0-9_]{3,32}$/.test(error.code??'')?error.code:'unclassified')
  if(!cloud) console.error(error.message)
  process.exitCode=1
} finally {
  await removeWorkers()
  if(cloud && createdRole) {
    try {
      await clean()
      await seed.query('DELETE FROM users WHERE id=ANY($1::uuid[]) AND email LIKE $2',[actors,'%@stress.example.test'])
      await admin.query('REVOKE UPDATE (status) ON bookings FROM '+role)
      await admin.query('REVOKE UPDATE (seats) ON events FROM '+role)
      await admin.query('REVOKE INSERT ON bookings FROM '+role)
      await admin.query('REVOKE SELECT ON users, events, bookings FROM '+role)
      await admin.query('REVOKE USAGE ON SCHEMA public FROM '+role)
      await admin.query('DROP ROLE '+role)
      const {rows:[remaining]}=await admin.query(`SELECT
        (SELECT count(*)::int FROM users WHERE id=ANY($1::uuid[])) AS users,
        (SELECT count(*)::int FROM events WHERE id=ANY($2::uuid[])) AS events,
        (SELECT count(*)::int FROM pg_roles WHERE rolname=$3) AS roles`,[actors,events,role])
      assert.deepEqual(remaining,{users:0,events:0,roles:0})
      info.cleanup=remaining
      save()
      console.log('Staging fixture and runtime role removed')
    } catch(error) {
      console.error('Scoped staging cleanup failed', /^[A-Z0-9]{5}$/.test(error.code??'')?error.code:'unclassified')
      process.exitCode=1
    }
  }
  if(seed && seed!==admin) await seed.end()
  if(createdDb) await admin.query('DROP DATABASE "'+database+'"')
  await admin.end()
}
