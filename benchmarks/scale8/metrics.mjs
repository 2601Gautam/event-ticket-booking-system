export const round=n=>Math.round(n*1000)/1000
export function summary(samples) {
  if(!samples.length) return {n:0}
  const ordered=samples.slice().sort((a,b)=>a-b)
  const pct=q=>round(ordered[Math.ceil(q*samples.length)-1])
  return {n:samples.length,avg:round(samples.reduce((a,b)=>a+b,0)/samples.length),
    p50:pct(.5),p95:pct(.95),p99:pct(.99),max:pct(1)}
}
export function fairness(counts) {
  const sum=counts.reduce((a,b)=>a+b,0)
  return sum ? round(sum**2/(counts.length*counts.reduce((a,b)=>a+b*b,0))) : 0
}
export function stop({latency,unexpectedRate,workers,ms}) {
  const reasons=[]
  if(latency.p95>350) reasons.push('p95')
  if(latency.p99>900) reasons.push('p99')
  if(unexpectedRate>.01) reasons.push('errors')
  if(workers.some(w=>w.memoryFraction>=.9)) reasons.push('memory')
  if(ms>=1000 && workers.some(w=>w.cpuFraction>=.95)) reasons.push('cpu')
  return reasons
}
export function reconcile(events,purchases,cancellations) {
  const sum=field=>events.reduce((n,e)=>n+e[field],0)
  const records=sum('records'),cancelled=sum('cancelled')
  return {records,cancelled,confirmed:sum('confirmed'),
    discrepancies:events.filter(e=>e.seats<0 || e.capacity!==e.seats+e.confirmed || e.records!==e.confirmed+e.cancelled).length,
    extraPurchases:records-purchases,extraCancellations:cancelled-cancellations}
}

export function discovered(workers,replies){
  const unique=new Set(replies)
  return workers.length>0 && workers.length===unique.size && workers.every(name=>unique.has(name))
}
