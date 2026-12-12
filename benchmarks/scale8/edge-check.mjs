import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {lookup} from 'node:dns/promises'
import {hostname} from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'

if(process.argv[2]==='serve'){
  let busyCalls=0
  createServer((req,res)=>{
    res.setHeader('X-Instance-Id',hostname())
    if(req.url==='/busy'){
      busyCalls++
      res.statusCode=503
      res.setHeader('Retry-After','1')
    }
    res.end(String(busyCalls))
  }).listen(3000)
}else{
  async function call(path){
    const res=await fetch('http://gateway:8080/'+path,{headers:{Connection:'close'}})
    await res.text()
    return res
  }
  const names=new Set()
  for(let i=0;i<60&&names.size<2;i++){
    await sleep(100)
    const ready=await call('ok').catch(()=>null)
    if(ready?.ok)names.add(ready.headers.get('x-instance-id'))
  }
  assert.equal(names.size,2)
  const busy=await call('busy')
  const health=await call('ok')
  console.log('Admission response',busy.status,'subsequent healthy response',health.status)
  const nodes=await lookup('api',{family:4,all:true})
  const counts=await Promise.all(nodes.map(async n=>Number(await (await fetch('http://'+n.address+':3000/count')).text())))
  assert.equal(counts.reduce((s,n)=>s+n,0),1,'One busy response should consume one upstream request')
  assert.equal(busy.status,503)
  assert.equal(busy.headers.get('retry-after'),'1')
  assert.equal(health.status,200,'Temporary backpressure must not remove healthy workers')
}
