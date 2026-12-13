// Dedicated disposable Compose project only. Run from the repository root.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { appendFileSync, writeFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'

const output = process.argv[2]
assert.ok(output, 'Supply a new JSONL result path')
const compose = ['compose','--env-file','infra/scale/.env.local','-f','infra/scale/compose.yaml']
function docker(args, env = {}) {
  return execFileSync('docker',args,{encoding:'utf8',timeout:120000,
    env:{...process.env,...env},stdio:['ignore','pipe','pipe']}).trim()
}
function sql(statement) {
  return docker([...compose,'exec','-T','pg','psql','-v','ON_ERROR_STOP=1','-U','postgres',
    '-d','ticket_scale','-Atqc',statement])
}
function save(data) {
  appendFileSync(output,JSON.stringify(data)+'\n')
  console.log(data.kind, data.replicas ?? '',data.strategy ?? '',data.rps ?? '')
}
const base = 'http://127.0.0.1:18088'
let token
async function send(path, body, headers = {}) {
  const response = await fetch(base+path,{
    headers:{'content-type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...headers},
    method:body?'POST':'GET',body:JSON.stringify(body),signal:AbortSignal.timeout(16000),redirect:'error',
  })
  const data = await response.json().catch(()=>null)
  return {status:response.status,cookie:response.headers.get('set-cookie')?.split(';')[0],instance:response.headers.get('x-instance-id'),
    requestId:response.headers.get('x-request-id'),retry:Number(response.headers.get('retry-after')),data:data?.data}
}
async function expect(path,body,status=200,headers) {
  const reply = await send(path,body,headers)
  assert.equal(reply.status,status,path+' returned '+reply.status)
  assert.ok(reply.requestId && reply.instance)
  return reply
}
async function start(replicas,strategy) {
  docker([...compose,'up','-d','--wait','--wait-timeout','90'],{
    SCALE_REPLICAS:String(replicas),BALANCER_DIRECTIVE:strategy==='least_conn'?'least_conn;':''})
  const seen=new Set()
  for(let i=0;i<100 && seen.size<replicas;i++) {
    const checks=await Promise.all(Array.from({length:replicas*2},()=>send('/readyz',undefined,{Connection:'close'}).catch(()=>({status:0}))))
    for(const reply of checks) {
      if(reply.status===200 && reply.instance) seen.add(reply.instance)
    }
    await pause(100)
  }
  assert.equal(seen.size,replicas,'Gateway did not discover all replicas')
  await pause(400)
}
const run=randomUUID()
const account={email:run+'@example.test',password:randomUUID()+"A!"}
const eventId=randomUUID()
const path='/api/events/'+eventId
const reserve=path+'/book'
let actor
function reset(seats) {
  sql(`BEGIN;
    DELETE FROM bookings WHERE user_id='${actor}' AND event_id='${eventId}';
    UPDATE events SET seats=${seats} WHERE id='${eventId}'; COMMIT;`)
}
function reconcile(capacity,expected) {
  const data=sql(`SELECT seats,coalesce(sum(tickets) FILTER (WHERE status='confirmed'),0)
    FROM events e LEFT JOIN bookings b ON e.id=b.event_id WHERE e.id='${eventId}' GROUP BY seats`)
  const [available,confirmed]=data.split('|').map(Number)
  assert.equal(available+confirmed,capacity)
  assert.equal(confirmed,expected)
  assert.ok(available>=0)
  return {available,confirmed}
}
async function exercise(replicas,strategy,trial) {
  reset(200)
  const requests=trial===0?32:160
  const durations=[],instances={},ids=new Set()
  let next=0
  const start=performance.now()
  await Promise.all(Array.from({length:16},async()=>{
    while(next<requests) {
      const i=next++
      const begin=performance.now()
      const result=i%4===0 ? await expect(reserve,{tickets:1},201,{'Idempotency-Key':randomUUID()})
        : await expect(i%4===1?'/api/events/search?category=Music':i%4===2?path:'/api/events')
      durations.push(performance.now()-begin)
      instances[result.instance]=(instances[result.instance]??0)+1
      ids.add(result.requestId)
    }
  }))
  const elapsed=performance.now()-start
  assert.equal(ids.size,requests)
  const inventory=reconcile(200,requests/4)
  if(trial===0) return
  durations.sort((a,b)=>a-b)
  const pct=q=>Number(durations[Math.ceil(requests*q)-1].toFixed(2))
  const sessions=Number(sql("SELECT count(*) FROM pg_stat_activity WHERE usename='ticket_runtime'"))
  assert.ok(sessions<=16)
  save({kind:'mixed',replicas,strategy,trial,requests,elapsedMs:elapsed,rps:Math.round(1000*requests/elapsed),
    p50:pct(.5),p95:pct(.95),p99:pct(.99),sessions,distribution:Object.values(instances),inventory})
}
async function reliability(cookie) {
  const authorization = {Cookie:cookie,Authorization:'',Connection:'close'}
  const restored = await Promise.all(Array.from({length:16},()=>expect('/api/auth/session',{},200,authorization)))
  assert.ok(restored.every(r=>r.data.actor.id===actor))
  const count = new Set(restored.map(r=>r.instance)).size
  assert.ok(count>1)
  const denied = await Promise.all(Array.from({length:16},()=>expect('/api/events',{},403,{Connection:'close'})))
  const enforcing = new Set(denied.map(r=>r.instance)).size
  assert.ok(enforcing>1)
  save({kind:'authorization',sessionInstances:count,adminDenials:denied.length,denyingInstances:enforcing})
  reset(10)
  const headers={'Idempotency-Key':randomUUID()}
  const buys=await Promise.all(Array.from({length:16},()=>expect(reserve,{tickets:1},201,headers)))
  assert.equal(new Set(buys.map(r=>r.data.id)).size,1)
  assert.ok(new Set(buys.map(r=>r.instance)).size>1)
  await expect(reserve,{tickets:2},409,headers)
  reconcile(10,1)
  const cancel='/api/bookings/'+buys[0].data.id+'/cancel'
  const cancellations=await Promise.all(Array.from({length:12},()=>send(cancel,{})))
  assert.equal(cancellations.filter(r=>r.status===200).length,1)
  assert.equal(cancellations.filter(r=>r.status===409).length,11)
  reconcile(10,0)
  const sales=await Promise.all(Array.from({length:100},()=>send(reserve,{tickets:1})))
  assert.equal(sales.filter(r=>r.status===201).length,10)
  assert.equal(sales.filter(r=>r.status===409).length,90)
  save({kind:'correctness',replays:16,uniquePurchases:1,cancellations:12,restorations:1,
    attempts:100,sold:10,rejected:90,inventory:reconcile(10,10)})
  const authInstances=new Set()
  const login={...account,password:randomUUID()+"A!"}
  for(let i=0;i<6;i++) {
    const reply=await expect('/api/auth/login',login,i===5?429:401,{Connection:'close','X-Forwarded-For':'192.0.2.'+(i+1)})
    if(i===5) assert.ok(reply.retry>0)
    authInstances.add(reply.instance)
  }
  assert.ok(authInstances.size>1)
  // Registration plus login plus six attempts above consumed eight of ten IP slots.
  for(let i=0;i<3;i++){
    const result=await expect('/api/auth/register',{},i===2?429:400,{'X-Forwarded-For':'192.0.2.'+(i+10)})
    if(i===2) assert.ok(result.retry>0)
  }
  save({kind:'auth',accountLimit:5,ipLimit:10,instances:authInstances.size})
  docker([...compose,'stop','redis-http'])
  try {
    await expect('/api/auth/login',account,503)
    await expect(path)
  } finally {docker([...compose,'start','redis-http'])}
  // Check recovery with an invalid registration body so no credentials are processed.
  const restart=performance.now()
  const probes=[]
  do {
    const probe=await send('/api/auth/register',{})
    probes.push(probe.status)
    if(probe.status===429 && probe.retry>0) break
    assert.equal(probe.status,503)
    await pause(300)
  } while(performance.now()-restart<15000)
  assert.equal(probes.at(-1),429)
  save({kind:'counter-outage',login:503,ordinaryRead:200,probes,recoveryObservedMs:Math.round(performance.now()-restart)})
  reset(10)
  const victim=docker([...compose,'ps','-q','api']).split(/\s+/)[0]
  const recoveryKey={'Idempotency-Key':randomUUID()}
  const during=Array.from({length:20},()=>send(reserve,{tickets:1},recoveryKey).catch(()=>({status:0})))
  await pause(4)
  try {
    const stopping=promisify(execFile)('docker',['stop','--time','35',victim],{timeout:45000})
    const replies=await Promise.all(during)
    await stopping
    await pause(3500)
    const after=await expect(reserve,{tickets:1},201,recoveryKey)
    const success=replies.filter(r=>r.status===201)
    assert.ok(success.every(r=>r.data.id===after.data.id))
    await expect(path)
    save({kind:'termination',attempts:20,completed:success.length,otherStatuses:replies.filter(r=>r.status!==201).map(r=>r.status),
      inventory:reconcile(10,1)})
  } finally {docker(['start',victim])}
}

// Hold the insert after deduction, locate its actual worker, and send SIGTERM
// while PostgreSQL confirms that the transaction is in flight.
async function drainDuringInsert() {
  const workers=docker([...compose,'ps','-q','api']).split(/\s+/)
  const addresses=new Map(workers.map(worker=>[
    docker(['inspect','-f','{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}',worker]),worker]))
  assert.equal(addresses.size,2)
  const key={'Idempotency-Key':randomUUID()}
  const fixture='delay_'+run.replaceAll('-','')
  sql(`CREATE FUNCTION ${fixture}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(3); RETURN NEW; END; $$;
    CREATE TRIGGER ${fixture} BEFORE INSERT ON bookings FOR EACH ROW
    WHEN (NEW.event_id='${eventId}') EXECUTE FUNCTION ${fixture}()`)
  const purchase=send(reserve,{tickets:1},key).catch(()=>({status:0}))
  let victim
  try {
    for(let i=0;i<6 && !victim;i++){
      await pause(100) // let fetch dispatch before the synchronous observation
      const ip=sql("SELECT host(client_addr) FROM pg_stat_activity WHERE usename='ticket_runtime' AND wait_event='PgSleep' AND query LIKE 'INSERT INTO bookings%'")
      victim=addresses.get(ip)
    }
    assert.ok(victim,'No sleeping insert observed on a replica')
    docker(['kill','--signal=TERM',victim])
    const stillWaiting=sql("SELECT count(*) FROM pg_stat_activity WHERE usename='ticket_runtime' AND wait_event='PgSleep'")
    assert.equal(stillWaiting,'1','Signal arrived after insert completed')
    const reply=await purchase
    assert.equal(reply.status,201)
    assert.equal(docker(['wait',victim]),'0')
    await pause(3500)
    const replay=await expect(reserve,{tickets:1},201,key)
    assert.notEqual(reply.instance,replay.instance)
    assert.equal(reply.data.id,replay.data.id)
    save({kind:'drain',replicas:2,signal:'SIGTERM',duringInsert:true,exitCode:0,replayedOnPeer:true,
      inventory:reconcile(200,1)})
  } finally {
    await purchase
    sql(`DROP TRIGGER ${fixture} ON bookings; DROP FUNCTION ${fixture}()`)
    if(victim) docker(['start',victim])
  }
}

async function main(){
  const drainOnly=process.argv[3]==='--drain'
  const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
  assert.equal(docker([...compose,'exec','-T','redis','redis-cli','DBSIZE']),'0','Require a fresh local Redis fixture')
  const pgMax=Number(sql("SHOW max_connections"))
  writeFileSync(output,JSON.stringify({kind:'config',commit,pgMax,apiBudget:16,users:drainOnly?1:16,node:process.version,
    started:new Date().toISOString(),database:'local Compose PostgreSQL',redis:'local Redis 7'})+'\n',{flag:'wx'})
  await start(drainOnly?2:1,'round_robin')
  actor=(await expect('/api/auth/register',account,201)).data.id
  assert.match(actor,/^[0-9a-f-]{36}$/)
  const login=await expect('/api/auth/login',{...account,persistSession:true})
  assert.ok(login.cookie)
  token=login.data.accessToken
  await expect('/api/events',{},403)
  sql(`INSERT INTO events (id,name,code,code_key,venue,category,starts_at,price,seats)
    VALUES ('${eventId}','Scale test','${run}','${run}','Test Hall','Music',now()+interval '1 day',100,200)`)
  try {
    if(drainOnly) return await drainDuringInsert()
    for(const replicas of [1,2,4,8]){
      for(const strategy of replicas===1?['round_robin']:['round_robin','least_conn']){
        if(replicas>1) await start(replicas,strategy)
        for(let trial=0;trial<=3;trial++) await exercise(replicas,strategy,trial)
      }
    }
    await reliability(login.cookie)
  } finally {
    sql(`BEGIN; DELETE FROM bookings WHERE event_id='${eventId}' AND user_id='${actor}';
      DELETE FROM events WHERE id='${eventId}'; DELETE FROM users WHERE id='${actor}'; COMMIT;`)
    save({kind:'cleanup',removed:true})
  }
}
main().catch(error=>{
  console.error(error.stack?.split('\n').filter(line=>line.includes('phase8-scale.mjs:')).map(line=>line.split('phase8-scale.mjs:')[1]))
  console.error(error.code==='ERR_ASSERTION'?error.message:'Experiment failed: '+(error.code??error.name))
  process.exitCode=1
})
