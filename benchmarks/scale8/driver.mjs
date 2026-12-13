import pg from 'pg'
import {randomUUID} from 'node:crypto'
import {passwords} from '../src/auth/passwords.ts'
export const pass=randomUUID()
import {lookup} from 'node:dns/promises'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {accessTokens} from '../src/auth/access-tokens.ts'
import {summary,round,stop,fairness,reconcile,discovered} from './metrics.mjs'

assert.equal(process.env.LAB_ONLY,'house-list-scale')
export const db=new pg.Client({host:'pg',database:'ticket_scale',user:'postgres',connectionTimeoutMillis:3000})
await db.connect()
export const sql=async(q,v)=>(await db.query(q,v)).rows
assert.equal((await sql('select current_database() as db'))[0].db,'ticket_scale')
const issuer=accessTokens(Buffer.from(process.env.LOCAL_KEY,'base64url'))
export const uid=n=>'80000000-0000-4000-8000-'+String(n).padStart(12,'0')
export const event=n=>'/api/events/'+uid(n+10000)
const auth=[]
export const emit=row=>console.log(JSON.stringify(row))
let endpoints=[]
const probe=action=>Promise.all(endpoints.map(async ip=>(await fetch('http://'+ip+':9777/'+action,{signal:AbortSignal.timeout(4000)})).json()))
export async function setup(n){
  let consecutive=0,meta
  for(let i=0;i<120 && consecutive<3;i++){
    endpoints=[...new Set((await lookup('api',{all:true,family:4})).map(a=>a.address))]
    if(endpoints.length!==n){consecutive=0;await sleep(250);continue}
    meta=await probe('check')
    const seen=await Promise.all(Array.from({length:4*n},async()=>{
      const response=await fetch('http://gateway:8080/readyz',{headers:{Connection:'close'}}).catch(()=>null)
      await response?.text()
      return response?.ok?response.headers.get('x-instance-id'):null
    }))
    consecutive=discovered(meta.map(m=>m.name),seen)?consecutive+1:0
    await sleep(250)
  }
  assert.equal(consecutive,3,'Gateway did not reach the exact set of current workers')
  assert.ok(meta.every(x=>x.quota>0 && x.limit>0))
  emit({kind:'workers',meta})
  await sql(`INSERT INTO users(id,email) SELECT ('80000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
    's'||i||'@scale.example.test' FROM generate_series(0,1999)i ON CONFLICT(id) DO NOTHING`)
  await sql("UPDATE users SET password_hash=$1 WHERE id BETWEEN $2 AND $3",[await passwords.hash(pass),uid(0),uid(1999)])
  await sql(`INSERT INTO events(id,name,code,code_key,venue,category,starts_at,price,seats)
    SELECT ('80000000-0000-4000-8000-'||lpad((i+10000)::text,12,'0'))::uuid,
    'Show '||i,'s-'||i,'s-'||i,'Hall '||(i%12),(array['Music','Sport','Art','Theatre'])[i%4+1],
    '2090-01-01'::timestamptz+i*interval '1 hour',100+i%25,100000
    FROM generate_series(0,999)i ON CONFLICT(id) DO NOTHING`)
  assert.equal((await sql('select count(*) n from events'))[0].n,'1000')
  for(let i=0;i<2000;i++)auth.push('Bearer '+(await issuer.issue(uid(i))).accessToken)
}
export async function request(path,user=0,body,key,headers={}){
  const begin=performance.now()
  try{
    const r=await fetch('http://gateway:8080'+path,{method:body?'POST':'GET',signal:AbortSignal.timeout(8000),
      headers:{Authorization:auth[user],'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{}),...headers},
      body:JSON.stringify(body)})
    const data=await r.json().catch(()=>null)
    return {status:r.status,ms:performance.now()-begin,worker:r.headers.get('x-instance-id'),id:data?.data?.id,
      retry:Number(r.headers.get('retry-after')),error:data?.error?.code}
  }catch{return {status:0,ms:performance.now()-begin}}
}
export async function reset(capacity=100000,seed=0){
  await sql("DELETE FROM bookings WHERE event_id BETWEEN $1 AND $2",[uid(10000),uid(10999)])
  await sql("UPDATE events SET seats=$1 WHERE id BETWEEN $2 AND $3",[capacity,uid(10000),uid(10999)])
  if(seed){
    await sql(`INSERT INTO bookings(id,event_id,user_id,tickets,total_price,booked_at,status)
      SELECT ('80000000-0000-4000-8000-'||lpad((i+50000)::text,12,'0'))::uuid,$1,$2,1,100,now(),'confirmed'
      FROM generate_series(0,$3::int-1)i`,[uid(10000),uid(0),seed])
    await sql('UPDATE events SET seats=seats-$1 WHERE id=$2',[seed,uid(10000)])
  }
}
export async function inventory(capacity,records,cancelled){
  const rows=await sql(`SELECT $1::int capacity, seats::int, count(b.id)::int records,
    coalesce(sum(tickets) filter(where status='confirmed'),0)::int confirmed,
    count(*) filter(where status='cancelled')::int cancelled FROM events e LEFT JOIN bookings b ON b.event_id=e.id GROUP BY e.id`,[capacity])
  assert.equal(rows.length,1000)
  return reconcile(rows,records,cancelled)
}
export async function begin(){await probe('begin')}
export async function end(){
  const readings=await probe('end')
  const raw={}
  for(const k of ['acquire','tx','lockSql','redis']){
    raw[k]=summary(readings.flatMap(w=>w[k]))
    for(const w of readings)delete w[k]
  }
  return {...raw,workers:readings}
}
function monitor(){
  const locks=new Map()
  let peak=0,observations=0,running=true
  const loop=(async()=>{
    while(running){
      const rows=await sql(`SELECT a.pid,a.state,l.waitstart::text,
       extract(epoch from clock_timestamp()-l.waitstart)*1000 AS elapsed
       FROM pg_stat_activity a LEFT JOIN pg_locks l ON l.pid=a.pid AND NOT l.granted
       WHERE a.usename='ticket_runtime'`)
      observations++
      peak=Math.max(peak,rows.filter(r=>r.state!=='idle').length)
      for(const row of rows)if(row.waitstart)locks.set(row.pid+row.waitstart,Number(row.elapsed))
      await sleep(20)
    }
  })()
  return async()=>{running=false;await loop;return {observations,peak,waitMs:summary([...locks.values()])}}
}
const read=i=>i%3===0?event(i%1000):i%3===1?'/api/events/search?category=Music&limit=10':'/api/events?limit=10'
async function trial(workload,vu,trialNo,duration=0){
  const flash=workload==='flash',duplicate=workload==='duplicate',race=workload==='race'
  const capacity=flash?10:100000
  const total=flash?vu:Math.max(200,vu*3)
  const seed=race?Math.floor(total/2):0
  await reset(capacity,seed)
  await begin()
  const finish=monitor(),latencies=[],byWorker={},codes={},ids=new Set()
  let next=0,rejections=0,unexpected=0,purchases=0,cancelled=0,successful=0
  const start=performance.now()
  await Promise.all(Array.from({length:vu},async()=>{
    while(duration ? performance.now()-start<duration : next<total){
      const i=next++,user=duplicate||race?0:i%vu
      const isRead=workload==='read'?i%10!==0:(workload==='balanced'||workload==='sustained') && i%2===1
      const cancel=race && i%2===1
      const target=flash||workload==='hot'||race||duplicate?0:(i*37)%997
      const result=isRead?await request(read(i),user):cancel?
        await request('/api/bookings/'+uid(50000+Math.floor(i/2))+'/cancel',0,{}):
        await request(event(target)+'/book',user,{tickets:1},'order-'+(duplicate?Math.floor(i/10):i))
      latencies.push(result.ms)
      const code=result.error||result.status
      codes[code]=(codes[code]||0)+1
      if(result.worker)byWorker[result.worker]=(byWorker[result.worker]||0)+1
      if(result.status===(isRead||cancel?200:201)){
        successful++
        if(cancel)cancelled++
        else if(!isRead){ids.add(result.id);purchases++}
      }else if(flash && result.error==='INSUFFICIENT_SEATS')rejections++
      else unexpected++
    }
  }))
  const ms=performance.now()-start
  const [metrics,pg]=await Promise.all([end(),finish()])
  const {workers}=metrics
  for(const w of workers)w.responses=byWorker[w.name]||0
  const state=await inventory(capacity,seed+ids.size,cancelled)
  const extra=ids.size-(duplicate?Math.ceil(total/10):purchases)
  const stats={kind:'trial',workload,vu,trial:trialNo,ms:round(ms),requests:next,rps:round(next*1000/ms),
    bookingRate:round(ids.size*1000/ms),successful,unique:ids.size,cancelled,rejections,unexpected,codes,
    unexpectedRate:unexpected/next,rejectionRate:rejections/next,latency:summary(latencies),pg,...metrics,
    fairness:fairness(workers.map(w=>w.responses)),state,extra}
  stats.stop=stop(stats)
  if(state.discrepancies || state.extraPurchases || state.extraCancellations || extra ||
    (flash && ids.size!==Math.min(10,vu))){emit(stats);throw Error('Inventory or receipt mismatch')}
  emit(stats)
  return stats
}
async function main(){
  const [n,mode]=process.argv.slice(2)
  await setup(Number(n))
  if(mode==='validation'){
    // Only for growing-budget configurations that passed the 10-client sustained screen.
    await trial('balanced',10,0)
    for(const vu of [50,100]){
      for(let i=1;i<=3;i++){
        const row=await trial('sustained',vu,i,15000)
        if(row.stop.length){await reset();return}
      }
    }
    await reset()
    return
  }
  const workloads=mode==='special'?['read','distributed','hot','race','duplicate','flash']:
    mode==='policy'?['balanced']:['balanced','sustained']
  let tenPassed=false
  for(const workload of workloads){
    if(workload==='sustained' && !tenPassed)continue
    const warm=await trial(workload,5,0)
    if(warm.unexpected)throw Error('Warmup failure')
    const levels=workload==='sustained'?[10]:[1,10,50,100,250,500,1000,2000]
    load:for(const vu of levels){
      for(let i=1;i<=3;i++){
        const row=await trial(workload,vu,i,workload==='sustained'?10000:0)
        if(row.stop.length)break load
        if(vu===10 && i===3)tenPassed=true
      }
    }
  }
  await reset()
}
if(process.argv[1].endsWith('/driver.mjs')){
  try{await main()}catch(e){emit({kind:'failed',code:e.code??e.name,line:e.stack?.match(/driver.mjs:(\d+)/)?.[1]});process.exitCode=1}
  finally{await db.end()}
}
