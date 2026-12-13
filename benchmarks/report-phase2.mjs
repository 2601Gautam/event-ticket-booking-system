import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const output = new URL('./generated/', import.meta.url)
mkdirSync(output, { recursive: true })
const writeReport = (file, data) => writeFileSync(new URL(file, output), data)
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const resources = JSON.parse(readFileSync(process.argv[2] + '.resources.json', 'utf8'))
const { results, metadata, plans, databaseStats } = raw
const average = values => values.reduce((a, b) => a + b, 0) / values.length
const max = xs => Math.max(0, ...xs)
const fmt = (value, digits = 3) => value.toFixed(digits)
const agg = (name, path, size, vus = 1, count = 100) => {
  const group = results.filter(r => r.name === name && r.path === path && r.size === size && r.vus === vus && r.count === count)
  if (group.length !== 3) throw new Error('Incomplete group')
  const lat = field => average(group.map(r => r.latency[field]))
  const avg = field => average(group.map(r => r[field]))
  const sq = getter => average(group.map(r => getter(r.sql) ?? 0))
  return { mean:lat('mean'), p50:lat('p50'), p95:lat('p95'), p99:lat('p99'),
    rate:avg('opsPerSecond'), cpu:avg('cpuOneCorePercent'), rss:avgRss(group),
    err:avg('unexpectedRate'), rejection:avg('rejectionRate'),
    sql: path === 'memory' ? null : { commands:sq(s => s.queriesPerOp), query:sq(s => s.roundTripMs?.mean),
      tx:sq(s => s.transactionMs?.mean), acquire:sq(s => s.acquisitionMs?.mean),
      busy:max(group.map(r=>r.sql.poolPeakBusy)), waiting:max(group.map(r=>r.sql.poolPeakWaiting)),
      locks:max(group.flatMap(r=>r.sql.lockSamples)), slow:group.reduce((a,r)=>a+Object.values(r.sql.slowQueries).reduce((x,y)=>x+y,0),0) } }
}
function avgRss(group) { return average(group.map(r=>r.memory.rssPeak))/1048576 }
const names = [...new Set(results.map(r => r.name))]
const largest = Math.max(...metadata.sizes)
const total = results.reduce((a,r)=>a+r.count,0)
const bad = results.reduce((a,r)=>a+r.unexpected,0)
const reject = results.reduce((a,r)=>a+r.rejected,0)
const discrepancies = results.reduce((a,r)=>a+r.stateDiscrepancies,0)
const sampleCount = resources.samples.length
const peakCpu = max(resources.samples.map(x=>parseFloat(x.docker.CPUPerc)))
const peakMemory = resources.samples.reduce((best,x)=>parseFloat(x.docker.MemPerc)>parseFloat(best?.MemPerc??'0')?x.docker:best,null)
const loadRows = metadata.concurrency.map(v => [v, agg('mixed','http',largest,v,300)])
const lines = [
'# Phase 2 performance baseline', '',
`Measured ${results.length} runs and ${total.toLocaleString('en-US')} operations on Docker PostgreSQL. Expected input rejections totaled ${reject}. Unexpected errors totaled ${bad}. Inventory and record discrepancies totaled ${discrepancies}.`, '',
'## Reproduction and environment', '',
`- Source commit \`${metadata.commit}\`. Clean working tree at benchmark startup ${metadata.clean ? 'yes' : 'no'}.`,
`- ${metadata.platform} ${metadata.release}, ${metadata.cpu}, ${metadata.logicalCpus} logical CPUs, ${fmt(metadata.ramBytes/1073741824,1)} GiB host RAM. Node ${metadata.node}, V8 ${metadata.v8}.`,
`- ${metadata.backend}, image \`${resources.image}\`, Docker ${resources.dockerServer}, VM ${resources.dockerCpus} CPUs and ${fmt(Number(resources.dockerMemoryBytes)/1073741824,1)} GiB RAM. PostgreSQL settings \`${JSON.stringify(metadata.environment)}\`.`,
'- Run from the repository root with PowerShell 7, Node 24, dependencies installed with `npm ci`, and Docker running. Use `pwsh -File benchmarks/run-phase2-docker.ps1`. The wrapper binds an ephemeral loopback port and provisions a disposable local database, leaving production credentials unused.',
`- Seed ${metadata.seed}. Each case has a separate ${metadata.warmupOperations}-operation warm-up and three measured runs. Catalogs contain 100, 1,000, or 10,000 events and one preloaded confirmed booking per starting event. PostgreSQL truncates bookings and events and reseeds outside timed intervals. The memory path constructs a fresh store. The 100,000-event tier was omitted to keep repeated resets practical.`,
'- Each sequential case uses 100 operations. Mixed HTTP load at 10,000 events uses 300 closed-loop operations at each VU count. The mix rotates list, search, book, cancel, seat addition and history. Every eleventh candidate index in the booking operation requests zero tickets, an expected validation rejection. VUs share one actor, consistent with Phase 2 local identity.',
'- Retrieval uses a one-row paginated list, the supported read route. There is no dedicated event-by-ID GET. Listing and history read the first page. Search combines literal text, category, date and price predicates. Phase 1 memory reads materialize lists before taking the same page-sized slice. Memory catalog ordering follows insertion order, while SQL orders by timestamp and UUID. Both query the same seeded records.',
'- The historical Phase 1 matrix included full collections, 100 to 10,000 operations, and a different mixed workload. Its original and indexed runs each covered 189 cases, with mean creation latency of 0.82124 ms and 0.00198 ms respectively at 10,000 starting events and 10,000 creations. The memory column below is a fresh run of the retained Phase 1 engine in this harness. Compare the columns below at the same workload and size.',
'- Latencies are milliseconds. Tables average per-run statistics, including nearest-rank percentiles. Throughput includes expected rejections. CPU is process user plus system time as a percentage of one logical core. RSS is the mean sampled process peak. The HTTP server and load driver share a Node process, so HTTP CPU and memory include client overhead. Loopback HTTP includes request parsing, serialization and transport.',
'- Inventory verification outside timing compares per-event seats, event counts, booking counts, and cancelled IDs against the completed operations. SQL command counts include transaction control. SQL timing is driver-observed round-trip time. Transaction time spans BEGIN through COMMIT or ROLLBACK. Pool acquisition includes waiting and connection setup when applicable.',
'',
'## A. Application-layer results', '',
'The memory and PostgreSQL columns exclude HTTP. See the raw data for individual trials.', '',
'![Application mean latency, logarithmic scale](phase2-application.svg)', '',
]
function table(paths) {
  for (const size of metadata.sizes) {
    lines.push(`### ${size.toLocaleString('en-US')} starting events`,'',
      '| Path | Operation | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % |',
      '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
    for (const name of names) for (const path of paths) {
      const r=agg(name,path,size)
      lines.push('| '+[path,name,...[r.mean,r.p50,r.p95,r.p99].map(x=>fmt(x,4)),fmt(r.rate,0),fmt(r.cpu,1),fmt(r.rss,1),fmt(r.rejection*100,1),fmt(r.err*100,1)].join(' | ')+' |')
    }
    lines.push('')
  }
}
table(['memory','postgres'])
lines.push('## B. REST API results','','![HTTP mixed-load throughput](phase2-http-load.svg)','')
table(['http'])
lines.push('### Preliminary mixed HTTP load at 10,000 events','',
'| VUs | Mean | p50 | p95 | p99 | Ops/s | CPU % | RSS MiB | Expected rejection % | Unexpected % | Pool busy peak | Pool waiting peak | Observed lock waiters peak |',
'|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
for (const [vu,r] of loadRows) lines.push('| '+[vu,...[r.mean,r.p50,r.p95,r.p99].map(x=>fmt(x)),fmt(r.rate,0),fmt(r.cpu,1),fmt(r.rss,1),fmt(r.rejection*100,1),fmt(r.err*100,1),r.sql.busy,r.sql.waiting,r.sql.locks].join(' | ')+' |')
lines.push('', 'Lock waits were sampled every 100 ms with a separate connection during multi-VU cases. Zero observed waiters can miss short waits. These short local runs do not establish production readiness.','',
'## C. Database results','',
'| Path at 10,000 events, 1 VU | Workload | Commands/op | Mean SQL round trip ms | Mean transaction ms | Mean acquisition ms | Peak busy | SQL round trips ≥10 ms |',
'|---|---|---:|---:|---:|---:|---:|---:|')
for(const path of ['postgres','http']) for(const name of names){
  const s=agg(name,path,largest).sql
  lines.push('| '+[path,name,fmt(s.commands,2),fmt(s.query),s.tx?fmt(s.tx):'—',fmt(s.acquire),s.busy,s.slow].join(' | ')+' |')
}
lines.push('',`Docker sampled the database container ${sampleCount} times during the campaign, including reseeds and warm-ups. Peak sampled CPU was ${fmt(peakCpu,1)}%. Memory at the highest reported memory percentage was ${peakMemory?.MemUsage??'unavailable'}. These are campaign-level container readings, which include PostgreSQL and its container memory accounting. They cannot be attributed to individual short operations.`,'',
 'Cumulative database counters include setup, measured operations and verification reads.','',
 '    '+JSON.stringify(databaseStats),'',
 '| Catalog size | Read plan | Root node | Server execution ms | Shared hits | Shared reads |',
 '|---:|---|---|---:|---:|---:|')
for (const [size,group] of Object.entries(plans)) for(const [name,p] of Object.entries(group)){
 const n=p.Plan
 lines.push('| '+[size,name,n['Node Type'],p['Execution Time'],n['Shared Hit Blocks'],n['Shared Read Blocks']].join(' | ')+' |')
}
const booking=agg('book','postgres',largest), cancellation=agg('cancel','postgres',largest)
const search=agg('search','postgres',largest), deep=agg('retrieve','postgres',largest), list=agg('list','postgres',largest)
lines.push('','## Interpretation','',
`- At 10,000 events, mean PostgreSQL booking and cancellation latency was ${fmt(booking.mean)} ms and ${fmt(cancellation.mean)} ms. Their command counts include row reads, writes and transaction control. Cancellation requires the booking reference and a second booking read under locks to preserve event-first locking order.`,
`- At the same size, mean SQL-backed list, filtered search and one-row offset retrieval were ${fmt(list.mean)} ms, ${fmt(search.mean)} ms and ${fmt(deep.mean)} ms. Literal substring filters can inspect many candidates. An offset request still makes PostgreSQL walk preceding rows even when sending one result.`,
`- From 5 to 50 VUs, mixed throughput moved from ${fmt(loadRows[1][1].rate,0)} to ${fmt(loadRows.at(-1)[1].rate,0)} ops/s while p95 rose from ${fmt(loadRows[1][1].p95)} to ${fmt(loadRows.at(-1)[1].p95)} ms. The 10-connection pool reached its cap and its waiting queue peaked at ${loadRows.at(-1)[1].sql.waiting}. The queue and flattening throughput identify a bottleneck under this mix. They do not establish that a larger pool would improve throughput.`,
'- Persistence adds connection checkout, PostgreSQL round trips, transaction durability and locking. HTTP adds transport and JSON work on top. The in-memory engine avoids those costs and loses inventory and history on process exit.',
'- Server plans and client-observed times measure different boundaries. The slow-query threshold includes client scheduling and transport. Independent runs can also produce a lower HTTP number for some operations. Invalid HTTP requests stop at validation, while direct invalid purchases reach an application transaction. Treat apparent reversals as observed measurements, rather than as evidence that adding HTTP makes successful database work faster. A dedicated serialization microbenchmark would be required to isolate JSON costs.',
'- A native PostgreSQL smoke run exposed incomplete query instrumentation for already-open connections. The harness was corrected before the Docker baseline. The smoke run is excluded from the comparison. No application optimization was applied in this campaign. Pagination, locking, pool size, and indexes were held constant. Cloud measurements and contention optimization remain separate.',
'')
writeReport('PHASE2-PERFORMANCE.md',lines.join('\n'))
function chart(file,title,labels,series,maxValue,transform,axisText,ticks){
 const width=850,height=350,left=75,bottom=292,top=60
 const group=(width-left-30)/labels.length
 const contents=labels.flatMap((label,i)=>{
  const x=left+i*group
  return [`<text x="${x+group/2}" y="314" text-anchor="middle">${label}</text>`,...series.map((r,k)=>{
    const value=r.values[i],bar=(bottom-top)*transform(value)/maxValue
    return `<rect x="${x+group*.18+k*(group*.65/series.length)}" y="${bottom-bar}" width="${group*.58/series.length}" height="${bar}" fill="${r.color}"><title>${r.name}: ${fmt(value,4)}</title></rect>`
  })]
 })
 const grid=ticks.filter(v=>transform(v)<=maxValue).map(v=>{const y=bottom-(bottom-top)*transform(v)/maxValue;return `<path d="M${left} ${y}H820" stroke="#d9e1eb"/><text x="${left-5}" y="${y+4}" text-anchor="end">${v}</text>`}).join('')
 const legend=series.map((r,k)=>`<text x="${left+k*180}" y="49" fill="${r.color}">${r.name}</text>`).join('')
 writeReport(file,`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="${title}"><rect width="100%" height="100%" fill="white"/><g font-family="sans-serif" font-size="13" fill="#172436"><text x="25" y="26" font-weight="bold" font-size="19">${title}</text>${legend}${grid}<path d="M${left} ${top}V${bottom}H820" fill="none" stroke="#607080"/><text x="9" y="55">${axisText}</text>${contents.join('')}<text x="425" y="338" text-anchor="middle">Exact values in the report tables and bar tooltips</text></g></svg>\n`)
}
const series = ['memory','postgres'].map((path,i)=>({ name:path,color:['#285EB1','#C05327'][i],values:names.map(n=>agg(n,path,largest).mean) }))
const logarithm = n=>Math.max(0,Math.log10(n*10000))
chart('phase2-application.svg','Mean application latency at 10,000 events',names,series,max(series.flatMap(r=>r.values.map(logarithm))),logarithm,'ms',[.0001,.001,.01,.1,1,10])
const load = loadRows.map(([,r])=>r.rate)
chart('phase2-http-load.svg','Mixed HTTP throughput at 10,000 events',loadRows.map(([v])=>v+' VU'),[{name:'Operations per second',color:'#285EB1',values:load}],max(load),n=>n,'ops/s',[0,250,500,750,1000,1250,1500,1750,2000,2500,3000,4000])
