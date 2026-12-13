import {db,sql,setup,request,uid,event,begin,end,inventory,reset,emit,pass} from './driver.mjs'
import {round,summary} from './metrics.mjs'
import {createInterface} from 'node:readline'
import {networkInterfaces} from 'node:os'
import {createHmac} from 'node:crypto'
import {createConnection} from 'node:net'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'

const input=createInterface({input:process.stdin})[Symbol.asyncIterator]()
async function action(command,target){
  emit({action:command,target})
  const ack=JSON.parse((await input.next()).value)
  assert.ok(ack.ok)
  return ack
}
// Only the private lab service. Never read host Redis configuration.
async function redis(...args){
  const socket=createConnection(6379,'redis')
  socket.setTimeout(2000,()=>socket.destroy(Error('timeout')))
  socket.write('*'+args.length+'\r\n'+args.map(x=>'$'+x.length+'\r\n'+x+'\r\n').join(''))
  let buf=''
  try{
    for await(const data of socket){
      buf+=data
      const cut=buf.indexOf('\r\n')
      if(cut<0)continue
      const head=buf.slice(1,cut)
      if(buf[0]===':')return Number(head)
      if(buf[0]!=='$')throw Error('unexpected Redis reply')
      if(buf.length>=cut+4+Number(head))return buf.slice(cut+2,-2)
    }
  }finally{socket.destroy()}
}
async function commands(){
  const info=await redis('INFO','commandstats')
  return Object.fromEntries([...info.matchAll(/cmdstat_(\w+):calls=(\d+)/g)].map(([,cmd,count])=>[cmd,Number(count)]))
}
const digest=value=>createHmac('sha256',Buffer.from(process.env.LOCAL_KEY,'base64url')).update(value).digest('hex')
const ip=Object.values(networkInterfaces()).flat().find(a=>!a.internal&&a.family==='IPv4').address
const prefix='{ticket-auth-local}:',all=prefix+'all',bucket=prefix+digest(ip)
const email=i=>'s'+i+'@scale.example.test'
const login=(i,extra={})=>request('/api/auth/login',0,{email:email(i),password:pass},undefined,extra)
const statusCounts=rows=>Object.fromEntries([...new Set(rows.map(r=>r.status))].map(k=>[k,rows.filter(r=>r.status===k).length]))
async function burst(label,n,call){
  const before=await commands()
  await begin()
  const start=performance.now()
  const replies=await Promise.all(Array.from({length:n},(_,i)=>call(i)))
  const ms=performance.now()-start
  const metrics=await end(),after=await commands()
  const usage={}
  for(const cmd of ['eval','incr','expire','ttl','time','zcard','zadd','zrem','zremrangebyscore','zrange']){
    const delta=(after[cmd]||0)-(before[cmd]||0)
    if(delta)usage[cmd]=delta
  }
  for(const w of metrics.workers)w.responses=replies.filter(r=>r.worker===w.name).length
  emit({kind:'auth',label,requests:n,status:statusCounts(replies),ms:round(ms),rps:round(n*1000/ms),
    latency:summary(replies.map(r=>r.ms)),commands:usage,...metrics})
  assert.ok(replies.every(r=>r.status!==429||r.retry>0))
  return replies
}
async function rates(){
  assert.equal(await redis('EXISTS',all,bucket),0)
  assert.equal((await login(0)).status,200)
  assert.ok(await redis('TTL',bucket)>890)
  assert.ok(await redis('TTL',all)>55)
  await redis('DEL',bucket,all)
  for(let trial=1;trial<=3;trial++){
    const replies=await burst('login',20,i=>login(i,{'X-Forwarded-For':'192.0.2.'+(i+1)}))
    assert.deepEqual(statusCounts(replies),{200:10,429:10})
    assert.equal(new Set(replies.map(r=>r.worker)).size,4)
    const denied=await burst('limited',20,i=>login(i))
    assert.deepEqual(statusCounts(denied),{429:20})
    const ttl=await redis('TTL',bucket)
    assert.ok(ttl>890 && ttl<=900)
    // Advance only our local IP bucket expiry. Leave the 60 s global window untouched.
    await redis('EXPIRE',bucket,'1')
    await sleep(1150)
    assert.equal(await redis('EXISTS',bucket),0)
    assert.equal((await login(0)).status,200)
    emit({kind:'expiry',trial,ttl,acceleratedSeconds:1,restored:200})
    await redis('DEL',bucket,all)
  }
  const attempts=await burst('account',10,()=>request('/api/auth/login',0,{email:email(1),password:pass+'-fixture'}))
  assert.deepEqual(statusCounts(attempts),{401:5,429:5})
  const account=prefix+'account:'+digest(email(1))
  assert.equal(await redis('ZCARD',account),5)
  assert.ok(await redis('TTL',account)>890)
  await redis('DEL',bucket,all,account)
  const started=performance.now()
  const results=await burst('global',64,()=>request('/api/auth/register',0,{}))
  assert.deepEqual(statusCounts(results),{400:10,429:54})
  assert.equal(await redis('GET',all),'64')
  assert.equal(await redis('GET',bucket),'60')
  await redis('DEL',bucket)
  assert.equal((await login(0)).status,429)
  return started
}
async function recover(check,limit=15000){
  const start=performance.now(),probes=[]
  do{
    const r=await check()
    probes.push(r.status)
    if(r.ok)return {ms:round(performance.now()-start),probes}
    await sleep(120)
  }while(performance.now()-start<limit)
  throw Error('Recovery deadline')
}
async function outage(){
  await action('stopBridge')
  const denied=await Promise.all(Array.from({length:8},()=>login(0)))
  assert.deepEqual(statusCounts(denied),{503:8})
  const reads=await Promise.all(Array.from({length:32},()=>request(event(0))))
  assert.deepEqual(statusCounts(reads),{200:32})
  const ack=await action('startBridge')
  const recovery=await recover(async()=>{const r=await login(0);return {...r,ok:r.status===429 && r.retry>0}})
  emit({kind:'outage',startMs:ack.ms,auth:statusCounts(denied),read:statusCounts(reads),recovery})
}
async function workerFailure(signal){
  await reset()
  await sql(`CREATE FUNCTION lab_delay() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_sleep(3); RETURN NEW; END; $$;
    CREATE TRIGGER lab_delay BEFORE INSERT ON bookings FOR EACH ROW
    WHEN (NEW.event_id='${uid(10000)}') EXECUTE FUNCTION lab_delay()`)
  const buy=()=>request(event(0)+'/book',0,{tickets:1},'interrupt')
  let purchase
  try{
    purchase=buy()
    let ip
    for(let i=0;i<60&&!ip;i++){
      await sleep(25)
      ip=(await sql("SELECT host(client_addr) ip FROM pg_stat_activity WHERE usename='ticket_runtime' AND wait_event='PgSleep'"))[0]?.ip
    }
    assert.ok(ip)
    const name=(await (await fetch('http://'+ip+':9777/check')).json()).name
    const start=performance.now(),traffic=[]
    let moving=true
    const monitor=(async()=>{
      while(moving){
        const r=await request(event(1))
        traffic.push({at:Math.round(performance.now()-start),status:r.status,worker:r.worker})
        await sleep(40)
      }
    })()
    try{
      const ack=await action(signal,name)
      if(signal==='TERM')assert.equal((await sql("SELECT count(*)::int n FROM pg_stat_activity WHERE usename='ticket_runtime' AND wait_event='PgSleep'"))[0].n,1)
      const response=await purchase
      const exited=await action('wait',name)
      if(signal==='TERM'){assert.equal(response.status,201);assert.equal(exited.exit,0)}
      else assert.notEqual(response.status,201)
      await sleep(3200)
      const previous=await inventory(100000,signal==='TERM'?1:0,0)
      assert.equal(previous.discrepancies+Math.abs(previous.extraPurchases),0)
      const replay=await buy()
      assert.equal(replay.status,201)
      assert.notEqual(replay.worker,name)
      if(signal==='TERM')assert.equal(replay.id,response.id)
      const restarted=await action('start',name)
      const recovery=await recover(async()=>{
        const r=await request(event(2),0,undefined,undefined,{Connection:'close'})
        return {...r,ok:r.status===200 && r.worker===name}
      })
      const state=await inventory(100000,1,0)
      assert.equal(state.discrepancies+Math.abs(state.extraPurchases),0)
      emit({kind:'worker',signal,interruptStatus:response.status,interruptMs:round(response.ms),signalMs:ack.ms,
        exit:exited.exit,waitMs:exited.ms,restartMs:restarted.ms,reads:statusCounts(traffic),
        firstPeerMs:traffic.find(r=>r.at>=ack.ms&&r.worker!==name&&r.status===200)?.at,
        recovery,previous,state})
    }finally{moving=false;await monitor}
  }finally{
    await purchase
    await sql('DROP TRIGGER lab_delay ON bookings; DROP FUNCTION lab_delay()')
  }
}
async function poolPressure(label,n,delay){
  await reset()
  await begin()
  await sql('BEGIN')
  const started=performance.now()
  let blocked
  try{
    await sql('LOCK TABLE users IN ACCESS EXCLUSIVE MODE')
    blocked=Array.from({length:n},(_,i)=>request(event(i)+'/book',i,{tickets:1},'hold-'+i))
    await sleep(delay)
  }finally{await sql('ROLLBACK')}
  const recovery=await recover(async()=>{const r=await request(event(0));return {...r,ok:r.status===200}})
  const replies=await Promise.all(blocked)
  const ms=performance.now()-started,metrics=await end()
  const state=await inventory(100000,replies.filter(r=>r.status===201).length,0)
  emit({kind:'pressure',label,n,delay,status:statusCounts(replies),ms:round(ms),latency:summary(replies.map(r=>r.ms)),
    recovery,state,...metrics})
  assert.equal(state.discrepancies+Math.abs(state.extraPurchases),0)
  if(label==='exhaustion')assert.ok(metrics.workers.some(w=>w.queued>1))
}
try{
  await setup(4)
  await reset()
  const start=await rates()
  await outage()
  await poolPressure('slow',8,250)
  await poolPressure('exhaustion',48,2250)
  await workerFailure('TERM')
  await workerFailure('KILL')
  const ttl=await redis('PTTL',all)
  if(ttl>0)await sleep(ttl+100)
  assert.equal(await redis('EXISTS',all),0)
  assert.equal((await login(0)).status,200)
  emit({kind:'global-expiry',observedMs:round(performance.now()-start),restored:200})
  await reset()
}catch(e){
  emit({kind:'failed',code:e.code??e.name,line:e.stack?.match(/failures.mjs:(\d+)/)?.[1]})
  process.exitCode=1
}finally{await db.end();process.stdin.destroy()}
