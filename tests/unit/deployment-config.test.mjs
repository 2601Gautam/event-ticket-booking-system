import test from 'node:test'
import assert from 'node:assert/strict'
import { readApiConfig } from '../../src/http/lifecycle.ts'

const key=Buffer.alloc(32,26).toString('base64url')
test('Render binds to the platform port only with an exact HTTPS origin',()=>{
  assert.throws(()=>readApiConfig({JWT_SIGNING_KEY:key,RENDER:'true',PORT:'10000'}),/HTTPS CORS_ORIGINS/)
  const deploy=readApiConfig({JWT_SIGNING_KEY:key,RENDER:'true',PORT:'10000',CORS_ORIGINS:'https://house-list.example.test'})
  assert.equal(deploy.host,'0.0.0.0')
  assert.equal(deploy.port,10000)
  assert.equal(readApiConfig({JWT_SIGNING_KEY:key}).host,'127.0.0.1')
})
