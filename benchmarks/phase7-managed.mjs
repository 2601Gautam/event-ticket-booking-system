// Run from the repository root. The output path must be new.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { openSync, writeSync, closeSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { Redis } from '@upstash/redis'
import { createPool } from '../src/infrastructure/postgres/pool.ts'
import { stagingTargets } from '../src/infrastructure/postgres/staging-target.ts'
import { createAuthenticatedApi } from '../src/http/authenticated-api.ts'
import { accessTokens } from '../src/auth/access-tokens.ts'
import { passwords } from '../src/auth/passwords.ts'
import { readEventCacheConfig } from '../src/infrastructure/redis/event-cache-config.ts'
import { createUpstashEventCache, catalogSlotCount } from '../src/infrastructure/redis/upstash-event-cache.ts'

const levels = process.argv.slice(3).map(Number)
assert.ok(levels.length && levels.every((n,i) => [1,5,10,25].includes(n) && (!i || n > levels[i-1])))
const target = stagingTargets(process.env)
const namespace = 'staging:bench-' + randomUUID()
const config = readEventCacheConfig({...process.env, APP_ENV:'staging', EVENT_CACHE_ENABLED:'true',
  DATABASE_URL:target.pooled, EVENT_CACHE_NAMESPACE:namespace, EVENT_CACHE_TIMEOUT_MS:'1000',
  EVENT_CACHE_TTL_MS:'15000'})
const redis = new Redis({url:config.url, token:config.token, retry:false, enableAutoPipelining:false,
  signal:()=>AbortSignal.timeout(4000), enableTelemetry:false})
const pool = createPool({DATABASE_URL:target.pooled, PG_CONNECTION_MODE:'transaction-pooler', PG_POOL_MAX:'5'})
const fixture = createPool({DATABASE_URL:target.direct, PG_POOL_MAX:'1'})
const signingKey = randomBytes(32)
const user = randomUUID()
const ids = Array.from({length:32},()=>randomUUID())
const prefix = 'P7-' + user.slice(0,8)
const baseSeats = 100
const reps = 3
const out = openSync(process.argv[2],'wx')
const save = data => writeSync(out, JSON.stringify(data)+'\n')
let m, server, seeded = false, usedRedis = false
pool.on('connect', client => {
  const query = client.query.bind(client)
  client.query = (sql,...args) => {
    if (m) {
      m.sql++
      if (String(sql).includes('ORDER BY starts_at, id LIMIT')) m.catalogSql++
    }
    return query(sql,...args)
  }
})
const cache = createUpstashEventCache(config)
// Refuse only this benchmark client's traffic; never disable or reconfigure the shared service.
const disconnected = createUpstashEventCache({...config, url:'http://127.0.0.1:1', token:'unused'})
let fault = false, commands = 0
const instrumented = {}
for (const op of ['read','write','invalidate']) {
  instrumented[op] = async (...args) => {
    const active = m
    const start = performance.now()
    if (!fault) {
      usedRedis = true
      if (++commands > 4950) throw Error('Campaign command limit')
    }
    try {
      const result = await (fault ? disconnected : cache)[op](...args)
      if (active && op === 'read' && result.value) {
        const v = JSON.parse(result.value)
        if (v.key === args[0] && v.generation === result.generation && v.expiresAt > Date.now()) active.validEnvelopes++
      }
      return result
    } finally {
      if (active) active.redis.push({op,ms:performance.now()-start,remote:!fault})
    }
  }
}
const endpoints = new Map()
const workloads = ['cold-list','warm-list','repeat-search','diverse-search','read-heavy','write-heavy','redis-refusal']
workloads.push('overlap')
const previous = process.env.PHASE7_PREVIOUS
  ? readFileSync(process.env.PHASE7_PREVIOUS,'utf8').trim().split(/\r?\n/).map(JSON.parse)
  : []
const selected = process.env.PHASE7_WORKLOADS?.split(',') ?? workloads
assert.ok(selected.length && selected.every(name=>workloads.includes(name)))
function overThreshold(row) {
  const sorted=row.samples.map(sample=>sample.ms).sort((a,b)=>a-b)
  const percentile=q=>sorted[Math.ceil(sorted.length*q)-1]
  return percentile(.95)>1800 || percentile(.99)>3000 || row.errors/sorted.length>.01
}
const stopped = new Map()
function recordThreshold(row) {
  if (overThreshold(row)) stopped.set(row.work, Math.min(row.vu,stopped.get(row.work)??Infinity))
}
for (const row of previous.filter(r=>r.samples)) recordThreshold(row)
let tokens
const list = '/api/events?limit=8'
const search = '/api/events/search?limit=8&category=Group0'
function plan(work, i) {
  if (work === 'overlap') return i%2===0?'book':list
  if (work === 'repeat-search') return search
  if (work === 'diverse-search') return '/api/events/search?limit=8&venue=Hall'+String(i).padStart(2,'0')
  if ((work === 'read-heavy' && i%8===4) || (work==='write-heavy' && i%4!==2)) return 'book'
  return list
}
async function trial(work, vu, rep, enabled) {
  const count = Math.max(8,work==='overlap'?2*vu:vu)
  const api = endpoints.get(enabled)
  const mutate = work === 'overlap' || work === 'read-heavy' || work === 'write-heavy'
  fault = false
  if (enabled) await instrumented.invalidate()
  if (mutate) {
    await fixture.query('DELETE FROM bookings WHERE event_id=$1 AND user_id=$2',[ids[0],user])
    await fixture.query('UPDATE events SET seats=$2 WHERE id=$1',[ids[0],baseSeats])
  }
  const request = async (path) => {
    const book = path==='book'
    const response = await fetch(api+(book?'/api/events/'+ids[0]+'/book':path), {
      method:book?'POST':'GET',headers:{authorization:'Bearer '+tokens,'content-type':'application/json'},
      body:book?'{"tickets":1}':undefined,signal:AbortSignal.timeout(45000)})
    return {status:response.status, data:(await response.json()).data}
  }
  if (work !== 'cold-list' && work !== 'diverse-search') assert.equal((await request(work==='repeat-search'?search:list)).status,200)
  fault = work === 'redis-refusal' && enabled
  let next = 0, acknowledged = 0
  const row = {work,vu,rep,enabled,sql:0,catalogSql:0,validEnvelopes:0,redis:[],activePeak:0,waitingPeak:0,
    samples:[],stale:0,observations:0,errors:0}
  m = row
  function samplePool() {
    row.activePeak=Math.max(row.activePeak,pool.totalCount-pool.idleCount)
    row.waitingPeak=Math.max(row.waitingPeak,pool.waitingCount)
  }
  const timer=setInterval(samplePool,5)
  const started=performance.now()
  try {
    async function issue() {
        const index=next++, path=plan(work,index), before=acknowledged, start=performance.now()
        let status=0
        try {
          const reply=await request(path)
          status=reply.status
          if (status!==(path==='book'?201:200)) row.errors++
          else if (path==='book') acknowledged++
          else {
            const expected = path===list ? 8 : path===search ? 8 : index<32 ? 1 : 0
            if (reply.data.length!==expected) row.errors++
            if (path===list) {
              row.observations++
              const item=reply.data.find(event=>event.id===ids[0])
              if (!item || item.seats>baseSeats-before || item.seats<baseSeats-count) row.stale++
            }
          }
        } catch {row.errors++}
        row.samples.push({index,book:path==='book',status,ms:performance.now()-start})
    }
    await Promise.all(Array.from({length:vu},async()=>{
      while (next<count) {
        if (work==='overlap') await Promise.all([issue(),issue()])
        else await issue()
      }
    }))
  } finally {
    row.elapsedMs=performance.now()-started
    clearInterval(timer)
    m=undefined
    fault=false
  }
  const {rows:[inventory]}=await fixture.query(`SELECT seats::int, (SELECT coalesce(sum(tickets),0)::int
    FROM bookings WHERE event_id=e.id AND status='confirmed') AS reserved FROM events e WHERE id=$1`,[ids[0]])
  row.discrepancy=Number(inventory.seats)+Number(inventory.reserved)-baseSeats
  row.booked=acknowledged
  if(mutate) {
    row.recordMismatch=Number(inventory.reserved)!==acknowledged
    // Start the following read-only case with the identical baseline.
    await fixture.query('DELETE FROM bookings WHERE event_id=$1 AND user_id=$2',[ids[0],user])
    await fixture.query('UPDATE events SET seats=$2 WHERE id=$1',[ids[0],baseSeats])
  }
  save(row)
  recordThreshold(row)
  assert.ok(!row.errors && !row.discrepancy && !row.recordMismatch && !row.stale && commands<4950,'Correctness or quota stop')
  assert.ok(row.elapsedMs/count*vu<15000,'Latency stop')
}
try {
  const response=await fetch(config.url,{method:'POST',headers:{authorization:'Bearer '+config.token},
    body:JSON.stringify(['INFO']),signal:AbortSignal.timeout(5000)})
  assert.equal(response.status,200)
  const info=(await response.json()).result
  const metric=name=>Number(info.match(new RegExp('^'+name+':(\\d+)','m'))?.[1])
  const opsLimit=metric('max_ops_per_sec')
  const {rows:[pg]}=await fixture.query(`SELECT current_setting('max_connections')::int AS connections,
    (SELECT count(*)::int FROM events WHERE deleted_at IS NULL AND starts_at>now()) AS upcoming`)
  assert.ok(opsLimit>=200 && pg.connections>=10 && pg.upcoming===0,'Require quiet, empty staging catalog and sufficient limits')
  save({kind:'config',start:new Date().toISOString(),commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    node:process.version,levels,selected,reps,events:ids.length,opsLimit,pgServerMax:pg.connections,pgPoolMax:5,
    ttlMs:config.ttlMs,timeoutMs:config.timeoutMs,apiLocation:'loopback',stores:['Neon staging','Upstash staging']})
  seeded=true
  await fixture.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)',[user,prefix+'@example.test',await passwords.hash(randomBytes(30).toString('hex'))])
  await fixture.query(`INSERT INTO events(id,code,code_key,name,venue,category,starts_at,price,seats)
    SELECT id,$2||n,lower($2||n),'Staging event '||n,'Hall'||lpad((n-1)::text,2,'0'),'Group'||((n-1)%4),
    timestamptz '2090-01-01'+n*interval '1 hour',100,$3 FROM unnest($1::uuid[]) WITH ORDINALITY AS t(id,n)`,[ids,prefix,baseSeats])
  tokens=(await accessTokens(signingKey).issue(user)).accessToken
  const servers=[]
  server=servers
  for(const enabled of [false,true]) {
    const api=createAuthenticatedApi(pool,{signingKey,...(enabled?{catalogCache:{cache:instrumented,ttlMs:config.ttlMs}}:{})})
    const s=api.listen(0,'127.0.0.1')
    servers.push(s)
    await once(s,'listening')
    endpoints.set(enabled,'http://127.0.0.1:'+s.address().port)
  }
  // Establish both the database pool and HTTP transport before recording trials.
  const clients=await Promise.all(Array.from({length:5},()=>pool.connect()))
  clients.forEach(c=>c.release())
  for(const url of endpoints.values()) {
    const r=await fetch(url+list,{headers:{authorization:'Bearer '+tokens}})
    assert.equal(r.status,200); await r.arrayBuffer()
  }
  for(const vu of levels) {
    for(const [w,work] of workloads.entries()) {
      if (!selected.includes(work)) continue
      if ((stopped.get(work)??Infinity)<vu) { save({kind:'load-stop',work,vu,failedAt:stopped.get(work)}); continue }
      for(let rep=0;rep<reps;rep++) {
        for(const enabled of (rep+w)%2 ? [true,false] : [false,true]) await trial(work,vu,rep,enabled)
      }
      console.log('Completed paired trials',vu,work)
    }
  }
} catch (err) {
  const reason=err.code==='ERR_ASSERTION' ? err.message.split('\n')[0] : String(err.code??err.name).replace(/[^a-zA-Z0-9_]/g,'')
  save({kind:'stop',reason})
  console.error('Benchmark stopped:',reason)
  process.exitCode=1
} finally {
  try {
    for (const s of server??[]) await new Promise(done=>s.close(done))
    if(seeded) {
      await fixture.query('DELETE FROM bookings WHERE user_id=$1 AND event_id=ANY($2::uuid[])',[user,ids])
      await fixture.query('DELETE FROM events WHERE id=ANY($1::uuid[])',[ids])
      await fixture.query('DELETE FROM users WHERE id=$1',[user])
    }
    if(usedRedis) {
      const key=namespace+':events:v1:'
      await redis.del(key+'generation',...Array.from({length:catalogSlotCount},(_,i)=>key+'slot:'+i))
    }
    save({kind:'cleanup',ok:true,remoteAdapterCommands:commands})
  } finally {
    await Promise.all([pool.end(),fixture.end()])
    closeSync(out)
  }
}



