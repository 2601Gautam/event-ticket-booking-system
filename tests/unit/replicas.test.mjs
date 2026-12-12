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
