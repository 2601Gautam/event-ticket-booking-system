import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import pg from 'pg'
import { createAuthenticatedApi } from '../src/http/authenticated-api.ts'
import { accessTokens } from '../src/auth/access-tokens.ts'
import { passwords } from '../src/auth/passwords.ts'
import { localWorkloadUrl } from '../src/infrastructure/postgres/database-target.ts'

const output = process.argv[2]
if (!output) throw new Error('Provide a local benchmark output path')
const adminUrl = localWorkloadUrl(process.env, 'PG_BENCH_ADMIN_URL')
const name = 'ticket_bench_' + randomUUID().replaceAll('-', '')
const admin = new pg.Pool({ connectionString: adminUrl, max: 2, connectionTimeoutMillis: 5000 })
const date = Date.UTC(2030,0,1), clock = () => date
const key = randomBytes(32)
const tokens = accessTokens(key, clock)
const actors = Array.from({length:100}, () => randomUUID())
const poolSizes = [5,10,20,40]
const workloads = ['hot','distributed']
const results = []
let seedPool, created = false

function summary(values) {
  const sorted = [...values].sort((a,b)=>a-b)
  if (!sorted.length) return null
  const at = p => sorted[Math.ceil(sorted.length*p)-1]
  return { n:sorted.length, mean:sorted.reduce((a,b)=>a+b,0)/sorted.length,p50:at(.5),p95:at(.95),p99:at(.99) }
}

function observePool(pool) {
  let sample
  pool.on('connect', client => {
    const query = client.query.bind(client)
    let begin
    client.query = (text,...args) => {
      const measurement=sample
      if (!measurement || typeof text !== 'string') return query(text,...args)
      if (text.startsWith('BEGIN')) begin=performance.now()
      if (text==='COMMIT'||text==='ROLLBACK') {
        return query(text,...args).finally(()=>{
          if (begin!==undefined) measurement.transactions.push(performance.now()-begin)
          begin=undefined
        })
      }
      return query(text,...args)
    }
  })
  const connect=pool.connect.bind(pool)
  pool.connect=callback=>{
    if (!sample) return callback ? connect(callback) : connect()
    const current=sample, start=performance.now()
    const acquired=()=>{
      current.acquisition.push(performance.now()-start)
      current.busy=Math.max(current.busy,pool.totalCount-pool.idleCount)
    }
    if (callback) {
      const result=connect((...args)=>{acquired();callback(...args)})
      current.waiting=Math.max(current.waiting,pool.waitingCount)
      return result
    }
    const result=connect()
    current.waiting=Math.max(current.waiting,pool.waitingCount)
    return result.finally(acquired)
  }
  return {
    start(){ sample={transactions:[],acquisition:[],busy:0,waiting:0};return sample },
    stop(){ sample=undefined },
  }
}

async function run(pool, tracking, base, jwt, size, workload, trial) {
  await seedPool.query('TRUNCATE bookings, events')
  const events = Array.from({length:workload==='hot'?1:100},()=>randomUUID())
  await seedPool.query(`INSERT INTO events(id,code,code_key,name,venue,category,starts_at,price,seats)
    SELECT id,id::text,id::text,'Pool fixture','Hall','Music',$2,200,10 FROM unnest($1::uuid[]) id`,
    [events,new Date(date+60000)])
  const metric = tracking.start()
  const lockWaiters=[]
  let observation=Promise.resolve()
  const timer=setInterval(()=>{
    observation=observation.then(async()=>{
      const {rows:[row]}=await admin.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1 AND wait_event_type='Lock'",[name])
      lockWaiters.push(row.n)
    })
  },10)
  const start=performance.now()
  let responses
  try {
    responses=await Promise.all(jwt.map(async (token,i)=>{
      const tick=performance.now()
      const response=await fetch(base+'/api/events/'+events[i%events.length]+'/book',{
        method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{"tickets":1}',
      })
      const parsed=await response.json()
      return {status:response.status,code:parsed.error?.code,ms:performance.now()-tick}
    }))
  } finally {
    clearInterval(timer)
  }
  const durationMs=performance.now()-start
  await observation
  tracking.stop()
  const booked=responses.filter(r=>r.status===201).length
  const rejected=responses.filter(r=>r.status===409&&r.code==='INSUFFICIENT_SEATS').length
  const unexpected=responses.length-booked-rejected
  const {rows} = await seedPool.query(`SELECT e.seats,COALESCE(sum(b.tickets) FILTER(WHERE b.status='confirmed'),0) AS confirmed
    FROM events e LEFT JOIN bookings b ON b.event_id=e.id GROUP BY e.id`)
  const discrepancies=rows.filter(r=>Number(r.seats)<0||Number(r.seats)+Number(r.confirmed)!==10).length
  assert.equal(unexpected,0)
  assert.equal(discrepancies,0)
  assert.equal(rows.reduce((a,r)=>a+Number(r.confirmed),0),booked)
  assert.equal(booked,workload==='hot'?10:100)
  return {size,workload,trial,requests:responses.length,booked,rejected,unexpected,discrepancies,
    durationMs,opsPerSecond:responses.length*1000/durationMs,latencyMs:summary(responses.map(r=>r.ms)),
    acquisitionMs:summary(metric.acquisition),transactionMs:summary(metric.transactions),
    busy:metric.busy,waiting:metric.waiting,lockSamples:lockWaiters}
}

try {
  await admin.query('CREATE DATABASE "'+name+'"')
  created=true
  const url=new URL(adminUrl);url.pathname='/'+name
  const prisma=createRequire(import.meta.url).resolve('prisma/build/index.js')
  execFileSync(process.execPath,[prisma,'migrate','deploy'],{
    env:{...process.env,DATABASE_URL:url.href,DIRECT_URL:url.href},stdio:'ignore',timeout:60000,
  })
  seedPool=new pg.Pool({connectionString:url.href,max:2})
  await seedPool.query(`INSERT INTO users(id,email,password_hash)
    SELECT id,id::text||'@example.test',$2 FROM unnest($1::uuid[]) id`,
    [actors,await passwords.hash('Disposable benchmark passphrase')])
  const jwt=await Promise.all(actors.map(async id=>(await tokens.issue(id)).accessToken))
  const {rows:[database]}=await seedPool.query(`SELECT version() AS version,current_setting('max_connections') AS max_connections,
    current_setting('shared_buffers') AS shared_buffers`)
  for(const size of poolSizes){
    const pool=new pg.Pool({connectionString:url.href,max:size,connectionTimeoutMillis:5000,
      lock_timeout:2000,statement_timeout:15000,idle_in_transaction_session_timeout:10000})
    const tracking=observePool(pool)
    const server=createAuthenticatedApi(pool,{signingKey:key,clock}).listen(0,'127.0.0.1')
    await once(server,'listening')
    const base='http://127.0.0.1:'+server.address().port
    try{
      const warmed=await Promise.all(Array.from({length:size},()=>pool.connect()))
      for(const client of warmed)client.release()
      for(const workload of workloads){
        await run(pool,tracking,base,jwt,size,workload,0)
        for(let trial=1;trial<=3;trial++)results.push(await run(pool,tracking,base,jwt,size,workload,trial))
      }
    } finally {
      await new Promise(resolve=>server.close(resolve))
      await pool.end()
    }
  }
  writeFileSync(output,JSON.stringify({metadata:{commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    node:process.version,platform:os.platform(),cpu:os.cpus()[0].model.trim(),logicalCpus:os.cpus().length,
    ramBytes:os.totalmem(),database,poolSizes,workloads,repetitions:3,warmupsPerCase:1},results},null,2)+'\n')
  console.log('Completed',results.length,'pool trials')
} finally {
  if(seedPool) await seedPool.end()
  if(created) await admin.query('DROP DATABASE "'+name+'"')
  await admin.end()
}
