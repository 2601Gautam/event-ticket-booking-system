import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import { edgeRuntime } from '../../src/http/edge-runtime.ts'
import { securityMiddleware } from '../../src/http/security.ts'
import { errorHandler } from '../../src/http/http-error.ts'

test('draining changes readiness and admission while liveness stays available',async()=>{
  let ready=true
  const records=[]
  const edge=edgeRuntime({instance:'one',probe:async()=>{if(!ready) throw Error()},log:r=>records.push(r)})
  const app=express().use(edge.middleware).get('/ok',(_req,res)=>res.sendStatus(204))
  const first=await request(app).get('/ok').expect(204)
  assert.match(first.headers['x-request-id'],/^[0-9a-f-]{36}$/)
  assert.equal(records.at(-1).requestId,first.headers['x-request-id'])
  await request(app).get('/readyz').expect(200)
  ready=false
  await request(app).get('/readyz').expect(503)
  edge.drain()
  await request(app).get('/livez').expect(200)
  await request(app).get('/readyz').expect(503)
  await request(app).get('/ok').expect(503)
})

test('both replicas enforce a shared authentication decision and fail closed on store loss',async()=>{
  let count=0, unavailable=false
  const shared=async()=>{if(unavailable)throw Error();return ++count>1?7:0}
  const replica=()=>express().use(securityMiddleware([],10,shared))
    .post('/api/auth/login',(_req,res)=>res.sendStatus(204))
    .get('/api/events',(_req,res)=>res.sendStatus(204)).use(errorHandler(()=>{}))
  const a=replica(),b=replica()
  await request(a).post('/api/auth/login').expect(204)
  await request(b).post('/api/auth/login').expect('Retry-After','7').expect(429)
  unavailable=true
  await request(a).post('/api/auth/login').expect(503)
  await request(b).get('/api/events').expect(204)
})

test('login reserves a shared account attempt and releases successful attempts',async()=>{
  const {authRoutes}=await import('../../src/http/auth-routes.ts')
  let released=0
  const accounts=async mail=>{
    assert.equal(mail,'buyer@example.test')
    return {retry:0,release:async()=>{released++}}
  }
  const app=express().use(express.json(),authRoutes({login:async()=>({accessToken:'fixture'})},false,accounts))
  await request(app).post('/login').send({email:'buyer@example.test',password:'a valid passphrase'}).expect(200)
  assert.equal(released,1)
})

test('warm catalog reads preserve public artwork metadata',async()=>{
  const {CachedEventCatalog}=await import('../../src/events/cached-event-catalog.ts')
  let value
  const cache={read:async()=>({generation:'one',value}),write:async(_k,_g,v)=>{value=v}}
  const event={id:'cca23456-1234-1234-1234-123456789012',code:'T',name:'Ticket',venue:'Hall',category:'Music',
    price:10,seats:3,startsAt:Date.now()+60000,hasImageFile:true}
  const catalog=new CachedEventCatalog(cache,async()=>[event],{ttlMs:5000})
  const page={offset:0,limit:4}
  assert.deepEqual(await catalog.upcoming({},page),await catalog.upcoming({},page))
})

test('aggregate pool budget is divided across replicas and rejects infeasible budgets',async()=>{
  const {createPool}=await import('../../src/infrastructure/postgres/pool.ts')
  for(const n of [1,2,4,8]){
    const env={DATABASE_URL:'postgresql://localhost/test',REPLICA_COUNT:String(n),PG_TOTAL_BUDGET:'16'}
    const pool=createPool(env)
    assert.equal(pool.options.max,16/n)
    await pool.end()
    assert.throws(()=>createPool({...env,PG_POOL_MAX:'17'}))
  }
  assert.throws(()=>createPool({DATABASE_URL:'postgresql://localhost/test',REPLICA_COUNT:'8',PG_TOTAL_BUDGET:'4'}))
})

test('shared counters require explicit isolation and refuse memory-only multi-instance startup',async()=>{
  const {sharedAuthCounter}=await import('../../src/infrastructure/redis/auth-counter.ts')
  const key=Buffer.alloc(32,45)
  const staging={AUTH_LIMIT_MODE:'redis',APP_ENV:'staging',
    STAGING_UPSTASH_REDIS_REST_URL:'https://stage.upstash.io',STAGING_UPSTASH_REDIS_REST_TOKEN:'fixture',
    DATABASE_URL:'postgresql://ep-live-pooler.test.neon.tech/ticket?sslmode=require',
    STAGING_DATABASE_URL:'postgresql://ep-stage-pooler.test.neon.tech/ticket?sslmode=require'}
  assert.throws(()=>sharedAuthCounter({REPLICA_COUNT:'2'},key))
  assert.throws(()=>sharedAuthCounter({...staging,APP_ENV:'production'},key))
  assert.throws(()=>sharedAuthCounter(staging,key))
  const isolated={...staging,DATABASE_URL:staging.STAGING_DATABASE_URL}
  assert.ok(sharedAuthCounter(isolated,key))
  assert.throws(()=>sharedAuthCounter({...isolated,PRODUCTION_UPSTASH_REDIS_REST_URL:isolated.STAGING_UPSTASH_REDIS_REST_URL},key))
})

test('bounded admission rejects overload and releases slots after completion',async()=>{
  const edge=edgeRuntime({instance:'test',probe:async()=>{},maxActive:1,log:()=>{}})
  const entered=Promise.withResolvers(),finish=Promise.withResolvers()
  const app=express().use(edge.middleware).get('/slow',async(_req,res)=>{
    entered.resolve()
    await finish.promise
    res.sendStatus(204)
  })
  const pending=request(app).get('/slow').expect(204).then(()=>{})
  await entered.promise
  try {
    await request(app).get('/readyz').expect('Retry-After','1').expect(503)
    await request(app).get('/livez').expect(200)
  } finally {finish.resolve();await pending}
  await request(app).get('/readyz').expect(200)
})
