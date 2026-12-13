import {mkdirSync, readFileSync,writeFileSync} from 'node:fs'
const output = new URL('./generated/', import.meta.url)
mkdirSync(output, { recursive: true })
const writeReport = (file, data) => writeFileSync(new URL(file, output), data)
const read = (file, phase = 3) => JSON.parse(readFileSync(new URL(`./results/phase${phase}/${file}`, import.meta.url), 'utf8'))
const local=read('phase3-benchmark-local.json')
const docker=read('phase3-benchmark-local.json.resources.json')
const phase2=read('phase2-benchmark-docker.json', 2)
const cloud=read('phase3-benchmark-cloud.json')
const loopback=read('phase3-benchmark-loopback.json')
const jwtRuns=['before','after'].map(p=>read('phase3-jwt-'+p+'.json'))
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length
const f=(v,n=3)=>v.toFixed(n)
const sum=(xs,key)=>xs.reduce((a,r)=>a+r[key],0)
const ops = [...new Set(local.results.map(x=>x.name))]
const select=(list,path,name,size,vus,count)=>list.filter(x=>x.path===path&&x.name===name&&x.size===size&&x.vus===vus&&x.count===count)
const summary=rows=>{
  if(rows.length!==3) throw Error('Incomplete benchmark set')
  return [...['mean','p50','p95','p99'].map(k=>f(mean(rows.map(x=>x.latency[k])))),
    f(mean(rows.map(x=>x.opsPerSecond)),1), f(mean(rows.map(x=>x.cpuOneCorePercent)),1),
    f(mean(rows.map(x=>x.memory.rssPeak))/1048576,1),f(mean(rows.map(x=>x.sql.queriesPerOp)),2),
    f(mean(rows.map(x=>x.sql.acquisitionMs?.p95??0))),Math.max(...rows.map(x=>x.sql.poolPeakBusy)),
    Math.max(...rows.map(x=>x.sql.poolPeakWaiting)), sum(rows,'rejected'),sum(rows,'unexpected')]
}
const lines=[
'# Phase 3 testing and performance baseline','',
`Docker PostgreSQL protected workload campaign measured ${local.results.length} trials and ${sum(local.results,'count')} requests. There were ${sum(local.results,'unexpected')} unexpected failures, ${sum(local.results,'rejected')} expected input rejections and ${sum(local.results,'stateDiscrepancies')} inventory or record discrepancies. Auth and crypto microbenchmarks are reported separately.`,'',
'## Configuration and reproducibility','',
`- Source commit \`${local.metadata.commit}\`, host ${local.metadata.cpu}, ${local.metadata.logicalCpus} logical CPUs, ${f(local.metadata.ramBytes/1073741824,1)} GiB RAM, ${local.metadata.platform} ${local.metadata.release}, Node ${local.metadata.node}. Docker ${docker.dockerServer}, image \`${docker.image}\`, PostgreSQL ${local.metadata.environment.postgres}. A pre-existing package metadata edit was present in the working tree and was excluded from these commits.`,
'- Run `pwsh -File benchmarks/run-phase2-docker.ps1 phase3-benchmark-local.json -Phase3`. The runner uses a disposable Docker database and never uses hosted credentials. Pool max is 10. The harness uses seed 20261211, the Phase 2 catalog and workload mixes, 20 warm-up requests per protected case, and three measured trials per case. Each measured trial resets event and booking state.',
'- The HTTP control uses the retained Phase 2 routing behavior and the same PostgreSQL instance and data shape as Phase 3. The authenticated path adds header processing, JWT verification, and an authoritative actor lookup. Both paths share a Node process with the load driver, so process CPU and RSS include that driver. The historical Phase 2 baseline remains in its original files.',
'- Protected requests use pre-issued valid tokens. Expected invalid-ticket requests remain in the workload. The historical 5-VU case was outside this Phase 3 matrix. The 100-VU mixed case uses 300 total operations and is preliminary.',
'- The tables average the per-trial means and percentiles. CPU is percent of one logical core. RSS is the average per-trial peak. Pool busy and waiting are peak observed counts. The raw results retain per-trial SQL command counts, acquisition times, and lock samples. Both successful and rejected requests are included in protected throughput. No authentication rejections are expected on those paths because their tokens were issued before timing.',
'',
'![Mixed throughput before and after authentication](phase3-mixed.svg)','',
'## Protected sequential HTTP','',
]
const header='| Path | Operation | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s | CPU % | RSS MiB | SQL/op | Acquire p95 ms | Busy | Waiting | Expected rejections | Errors |'
const aligns='|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|'
for(const size of local.metadata.sizes){
 lines.push('### '+size+' events','',header,aligns)
 for(const op of ops) for(const path of ['http','authenticated']){
   lines.push('| '+[path==='http'?'Phase 2 control':'Phase 3',op,...summary(select(local.results,path,op,size,1,100))].join(' | ')+' |')
 }
 lines.push('')
}
lines.push('## Mixed HTTP at 10,000 events','',header.replace('Operation','VUs'),aligns)
const vus=[1,10,25,50,100], rates = [[],[]]
for(const v of vus) for(const [index,path] of ['http','authenticated'].entries()){
 const rows=select(local.results,path,'mixed',10000,v,300)
 rates[index].push(mean(rows.map(r=>r.opsPerSecond)))
 lines.push('| '+[path==='http'?'Phase 2 control':'Phase 3',v,...summary(rows)].join(' | ')+' |')
}
const old = vus.filter(v=>v!==100).map(v=>[v,mean(select(phase2.results,'http','mixed',10000,v,300).map(r=>r.opsPerSecond))])
lines.push('', 'The historical Phase 2 mixed baseline recorded '+old.map(([v,n])=>f(n,1)+' ops/s at '+v+' VUs').join(', ')+'. Use the same-campaign control for comparisons because host and workload execution can vary between runs.','')
lines.push('## Authentication-only measurements','',
'Argon2id used 19,456 KiB, two iterations and one lane. Endpoint tests have a fresh application limiter per trial and use distinct accounts with preloaded hashes for login. Burst results keep successful latency separate from throttled responses. Throughput below counts all responses, including explicit rejections.','',
'| Operation | VUs | Mean ms | p50 ms | p95 ms | p99 ms | Successful p95 ms | Ops/s | CPU % | RSS MiB | Expected 429s across trials | Errors |',
'|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
for(const name of [...new Set(local.authentication.map(r=>r.name))]) for(const v of vus){
 const r=local.authentication.filter(x=>x.name===name&&x.vus===v)
 const vstats=['mean','p50','p95','p99'].map(k=>f(mean(r.map(x=>x.latency[k]))))
 lines.push('| '+[name,v,...vstats,f(mean(r.map(x=>x.accepted.p95))),f(mean(r.map(x=>x.opsPerSecond)),1),
 f(mean(r.map(x=>(x.cpu.user+x.cpu.system)/(x.wallMs*10))),1),f(mean(r.map(x=>x.rssPeak))/1048576,1),
 r.reduce((a,x)=>a+(x.rateLimited?.n??0),0),sum(r,'unexpected')].join(' | ')+' |')
}
lines.push('','## Read-only cloud probe','',
'The Neon probe checks the staging target before connecting and only executes a read-only transaction containing SELECT 1. It compares reused client connections with new client connections. Fresh-connection time includes TCP, TLS, authentication and the read transaction. It does not establish whether Neon compute was cold. The loopback reference is native local PostgreSQL, separate from the Docker HTTP baseline.','',
'| Transport | Connection mode | Samples | Mean ms | p50 ms | p95 ms | p99 ms |',
'|---|---|---:|---:|---:|---:|---:|')
for(const [transport,d] of [['Neon staging',cloud],['Native loopback',loopback]]) for(const name of [...new Set(d.results.map(r=>r.connection))]) {
 const group=d.results.filter(r=>r.connection===name)
 for(const [mode,field] of [['reused','warmReadOnlyMs'],['fresh','freshConnectionAndReadOnlyMs']]){
  const x=group.flatMap(r=>r[field]).sort((a,b)=>a-b)
  lines.push('| '+[transport+' '+name,mode,x.length,f(mean(x)),...[.5,.95,.99].map(p=>f(x[Math.ceil(p*x.length)-1]))].join(' | ')+' |')
 }
}
lines.push('','## Matched JWT key import optimization','',
  'The crypto-only probe preserves the raw-key baseline and repeats the same calls after reusing a single non-extractable HMAC key. The key snapshot also prevents mutation of caller-owned bytes from invalidating previously issued tokens. The HTTP table records the pre-optimization campaign. The crypto result does not establish a whole-API speedup.','',
  '| Version | Operation | VUs | Mean ms | p50 ms | p95 ms | p99 ms | Ops/s |','|---|---|---:|---:|---:|---:|---:|---:|')
for(const [i,d] of jwtRuns.entries()) for(const operation of ['issue','verify']) for(const v of [1,25,100]) {
 const rows=d.results.filter(x=>x.operation===operation&&x.vus===v)
 lines.push('| '+[i?'Reused key':'Raw key',operation,v,...['meanMs','p50Ms','p95Ms','p99Ms','opsPerSecond'].map((k,j)=>f(mean(rows.map(x=>x[k])),j===4?0:4))].join(' | ')+' |')
}
lines.push('','## Bottlenecks and limits','',
'- Argon2id hashing and verification are intentionally expensive and queue under bursts. The request and account limits cap this work rather than reducing hash cost.',
'- Protected reads add one authoritative role lookup on the successful path. Actor lookup pressure and the 10-connection pool affect tail latency at high concurrency. The role is deliberately read on each request so demotion takes effect immediately.',
'- These are short loopback campaigns with synthetic data and one actor. They do not establish production capacity. Cloud timings are network probes and exclude HTTP and password hashing.','')
writeReport('PHASE3-PERFORMANCE.md',lines.join('\n'))
const max=Math.max(...rates.flat()), width=800, height=315
const bars=vus.map((v,i)=>{
 const x=85+i*135
 return '<text x="'+(x+35)+'" y="278" text-anchor="middle">'+v+' VU</text>'+rates.map((rs,k)=>{
  const h=175*rs[i]/max
  return '<rect x="'+(x+k*35)+'" y="'+(252-h)+'" width="29" height="'+h+'" fill="'+['#295faa','#b85528'][k]+'"><title>'+f(rs[i],1)+' ops/s</title></rect>'
 }).join('')
}).join('')
writeReport('phase3-mixed.svg','<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" role="img" aria-label="Mixed HTTP throughput"><rect width="100%" height="100%" fill="white"/><g font-family="sans-serif" fill="#152339"><text x="30" y="30" font-size="21" font-weight="bold">Mixed HTTP throughput at 10,000 events</text><text x="30" y="55" fill="#295faa">Phase 2 control</text><text x="180" y="55" fill="#b85528">Phase 3 authenticated</text><text x="30" y="80">ops/s</text><path d="M70 75V252H765" stroke="#506078" fill="none"/>'+bars+'<text x="30" y="303">Scale maximum '+f(max,1)+' ops/s. Exact values are in the report.</text></g></svg>\n')
