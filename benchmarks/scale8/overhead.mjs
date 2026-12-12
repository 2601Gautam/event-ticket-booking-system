// Isolate the cost of rejecting an already limited request on a loopback HTTP server.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import express from 'express'
import {securityMiddleware} from '../src/http/security.ts'
import {sharedAuthCounter} from '../src/infrastructure/redis/auth-counter.ts'
import {summary} from './metrics.mjs'
assert.equal(process.env.APP_ENV,'local')
assert.equal(process.env.LOCAL_LIMIT_URL,'http://redis-http:80')
const counter=sharedAuthCounter(process.env,Buffer.from(process.env.JWT_SIGNING_KEY,'base64url'))
const servers=[]
try{
  for(const shared of [false,true]){
    const server=express().use(securityMiddleware([],10,shared?counter.consume:undefined))
      .post('/api/auth/register',(_req,res)=>res.sendStatus(204)).listen(0,'127.0.0.1')
    servers.push(server)
    await once(server,'listening')
  }
  async function check(server,expected){
    const start=performance.now()
    const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/auth/register',{method:'POST'})
    await res.text()
    assert.equal(res.status,expected)
    return performance.now()-start
  }
  for(const server of servers){
    for(let i=0;i<10;i++)await check(server,204)
    for(let i=0;i<5;i++)await check(server,429)
  }
  for(let trial=1;trial<=3;trial++){
    const times=[[],[]]
    for(let i=0;i<12;i++){
      for(const k of i%2?[0,1]:[1,0]) times[k].push(await check(servers[k],429))
    }
    console.log(JSON.stringify({trial,memory:summary(times[0]),shared:summary(times[1])}))
  }
}finally{servers.forEach(server=>server.close())}
