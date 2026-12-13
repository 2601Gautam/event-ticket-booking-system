// Imported exclusively by the disposable Compose overlay. No public port.
import {createServer} from 'node:http'
import {hostname} from 'node:os'
import {readFileSync} from 'node:fs'
import pg from 'pg'
import {round} from './metrics.mjs'

const read=file=>readFileSync('/sys/fs/cgroup/'+file,'utf8').trim()
const cpu=()=>Number(read('cpu.stat').match(/usage_usec (\d+)/)[1])/1000
const memory=()=>Number(read('memory.current'))
const cores=()=>{const [q,p]=read('cpu.max').split(' ');return Number(q)/Number(p)}
let state
function peak(pool){
  if(!state) return
  state.busy=Math.max(state.busy,pool.totalCount-pool.idleCount)
  state.queued=Math.max(state.queued,pool.waitingCount)
}
const connect=pg.Pool.prototype.connect
pg.Pool.prototype.connect=function(cb){
  const m=state,begin=performance.now()
  if(!m) return connect.call(this,cb)
  const finish=error=>{
    peak(this)
    if(error) m.timeouts++
    else m.acquire.push(round(performance.now()-begin))
  }
  if(cb){
    const result=connect.call(this,(err,...args)=>{finish(err);cb(err,...args)})
    peak(this)
    return result
  }
  const pending=connect.call(this)
  peak(this)
  return pending.then(c=>{finish();return c},e=>{finish(e);throw e})
}
const query=pg.Client.prototype.query
pg.Client.prototype.query=function(sql,...args){
  const m=state,start=performance.now()
  const result=query.call(this,sql,...args)
  if(!m || typeof sql!=='string' || !result?.finally) return result
  if(sql.startsWith('BEGIN'))this.labTx=start
  if(sql.includes('FOR UPDATE'))return result.finally(()=>m.lockSql.push(round(performance.now()-start)))
  if((sql==='COMMIT'||sql==='ROLLBACK') && this.labTx)
    return result.finally(()=>m.tx.push(round(performance.now()-this.labTx)))
  return result
}
const send=globalThis.fetch
globalThis.fetch=async(...args)=>{
  const m=state,start=performance.now()
  try{return await send(...args)}finally{if(m)m.redis.push(round(performance.now()-start))}
}
if(process.argv[1]?.endsWith('/server.ts')){
  const name=hostname(),limit=Number(read('memory.max')),quota=cores()
  setInterval(()=>{if(state)state.bytes=Math.max(state.bytes,memory())},100).unref()
  createServer((req,res)=>{
    if(req.url==='/begin'){
      state={at:performance.now(),initial:cpu(),bytes:memory(),busy:0,queued:0,timeouts:0,acquire:[],lockSql:[],tx:[],redis:[]}
    }else if(req.url==='/end' && state){
      const {at,initial,...m}=state
      state=undefined
      const elapsed=performance.now()-at,cpuMs=cpu()-initial
      m.bytes=Math.max(m.bytes,memory())
      res.end(JSON.stringify({...m,name,quota,limit,cpuMs:round(cpuMs),cores:round(cpuMs/elapsed),
        cpuFraction:round(cpuMs/elapsed/quota),memoryFraction:round(m.bytes/limit)}))
      return
    }
    res.end(JSON.stringify({name,limit,quota}))
  }).listen(9777,'0.0.0.0').unref()
}
