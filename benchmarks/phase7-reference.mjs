import {readFileSync} from 'node:fs'

const {metadata, results}=JSON.parse(readFileSync(new URL('./results/phase6/phase6-original.json',import.meta.url)))
const groups=new Map()
for(const row of results.filter(row=>row.path==='authenticated'&&['list','search','mixed'].includes(row.name))){
  if(row.name!=='mixed'&&row.count!==100) continue
  const key=[row.size,row.name,row.vus,row.count].join(' | ')
  if(!groups.has(key)) groups.set(key,[])
  groups.get(key).push(row)
}
const mean=(rows,value)=>(rows.reduce((sum,row)=>sum+value(row),0)/rows.length).toFixed(2)
console.log('Source commit: '+metadata.commit)
console.log('| Events | Operation | VUs | Requests/trial | Trials | Requests/s | Mean ms | p50 ms | p95 ms | p99 ms | SQL/request | Unexpected errors | Inventory discrepancies |')
console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
for(const [key,trials] of groups){
  const fields=[trials.length,mean(trials,r=>r.opsPerSecond),...['mean','p50','p95','p99'].map(metric=>mean(trials,r=>r.latency[metric])),mean(trials,r=>r.sql.queriesPerOp),trials.reduce((sum,r)=>sum+r.unexpected,0),trials.reduce((sum,r)=>sum+r.stateDiscrepancies,0)]
  console.log('| '+key+' | '+fields.join(' | ')+' |')
}
