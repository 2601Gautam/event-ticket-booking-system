import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const files = process.argv.slice(2)
const rows = files.flatMap(file => readFileSync(file,'utf8').trim().split(/\r?\n/).map(JSON.parse))
const trials = rows.filter(row=>row.samples)
const levels=[...new Set(trials.map(r=>r.vu))].sort((a,b)=>a-b)
const works=[...new Set(trials.map(r=>r.work))]
const f=(n,d=1)=>n.toFixed(d)
function pct(values,q) {
  const sorted=[...values].sort((a,b)=>a-b)
  return sorted[Math.ceil(sorted.length*q)-1]
}
function metrics(batch) {
  const ms=batch.flatMap(r=>r.samples.map(s=>s.ms))
  const calls=batch.flatMap(r=>r.redis)
  const remote=calls.filter(s=>s.remote)
  const reads=calls.filter(s=>s.op==='read')
  const sum=key=>batch.reduce((n,r)=>n+r[key],0)
  return {n:ms.length,rps:ms.length*1000/sum('elapsedMs'),p50:pct(ms,.5),p95:pct(ms,.95),p99:pct(ms,.99),
    ratio:reads.length?100*sum('validEnvelopes')/reads.length:null,sql:sum('sql'),catalog:sum('catalogSql'),
    calls:remote.length,remote95:pct(remote.map(c=>c.ms),.95),
    busy:Math.max(...batch.map(r=>r.activePeak)),wait:Math.max(...batch.map(r=>r.waitingPeak)),
    stale:sum('stale'),obs:sum('observations'),errors:sum('errors'),book:sum('booked')}
}
console.log('# Managed staging benchmark measurements\n')
console.log('Rates use total completions divided by total measured wall time. Latencies are pooled nearest-rank milliseconds. Three alternating-order trials per arm. SQL includes JWT actor lookups and transaction statements. Pool peaks are client-side samples at 5 ms intervals.\n')
for(const vu of levels) {
  console.log('## '+vu+' virtual user'+(vu===1?'':'s')+'\n')
  console.log('| Workload | Cache | Requests/s | p50 ms | p95 ms | p99 ms | SQL | Catalog SQL | Hit % | Remote calls | Remote p95 ms | Busy / waiting peak |\n|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  const pairs=[]
  for(const work of works) {
    const both=[]
    for(const enabled of [false,true]) {
      const b=trials.filter(r=>r.work===work && r.vu===vu && r.enabled===enabled)
      if(!b.length) continue
      assert.equal(b.length,3)
      const a=metrics(b)
      both.push(a)
      console.log('| '+[work,enabled?'on':'off',f(a.rps,2),f(a.p50),f(a.p95),f(a.p99),a.sql,a.catalog,a.ratio===null?'—':f(a.ratio),a.calls,a.remote95===undefined?'—':f(a.remote95),a.busy+' / '+a.wait].join(' | ')+' |')
    }
    if (both.length===2) pairs.push([work,...both])
  }
  console.log('\n| Workload | Change in requests/s | Change in p95 | SQL reduction |\n|---|---:|---:|---:|')
  for(const [work,a,b] of pairs) console.log('| '+[work,f(100*(b.rps/a.rps-1))+'%',f(100*(b.p95/a.p95-1))+'%',f(100*(1-b.sql/a.sql))+'%'].join(' | ')+' |')
  console.log()
}
const m=metrics(trials)
console.log(`Across ${m.n} requests in ${trials.length} trials there were ${m.errors} unexpected errors, ${m.book} acknowledged bookings, ${m.stale} detected stale observations in ${m.obs} checked listing responses, and ${trials.filter(r=>r.discrepancy||r.recordMismatch).length} trials with inventory or booking-count mismatches.\n`)
for(const e of [false,true]) {
 const a=trials.filter(r=>r.work==='cold-list' && r.vu===1 && r.enabled===e)
 if(a.length) console.log('First request of cold-start listing trials at 1 VU ('+(e?'on':'off')+'), ms: '+a.map(r=>f(r.samples.find(s=>s.index===0).ms)).join(', ')+'.\n')
}
const total=rows.filter(r=>r.kind==='cleanup').reduce((n,r)=>n+r.remoteAdapterCommands,0)
console.log('Measured remote adapter calls: '+m.calls+'. Including warm-up and generation resets: '+total+'. INFO and namespace cleanup are additional administrative requests. Provider billing and Lua subcommands are not inferred from client counters.')

