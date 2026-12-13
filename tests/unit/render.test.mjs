import test from 'node:test'
import assert from 'node:assert/strict'
import { runtimeSettings } from '../../src/http/lifecycle.ts'

const env = {
  RENDER:'true', NODE_ENV:'production', APP_ENV:'production', PORT:'10000',
  JWT_SIGNING_KEY:Buffer.alloc(32,9).toString('base64url'),
  CORS_ORIGINS:'https://house-list.vercel.app',
  DATABASE_URL:'postgresql://runtime:placeholder@ep-example-pooler.ap-south-1.aws.neon.tech/events?sslmode=verify-full',
  PG_CONNECTION_MODE:'transaction-pooler'
}

test('Render bounds requests and database slots without changing the local lab', () => {
  const settings = runtimeSettings(env)
  assert.equal(settings.maxActive,16)
  assert.equal(settings.database.PG_POOL_MAX,'4')
  assert.equal(settings.api.host,'0.0.0.0')
  assert.equal(settings.api.port,10000)
  const local = runtimeSettings({JWT_SIGNING_KEY:env.JWT_SIGNING_KEY})
  assert.equal(local.database.PG_POOL_MAX,undefined)
  assert.equal(local.maxActive,undefined)
})

test('Render refuses unsafe environment mixes before connecting', () => {
  for (const patch of [
    {NODE_ENV:'development'}, {APP_ENV:'local'}, {CORS_ORIGINS:'https://*.vercel.app'},
    {DIRECT_URL:'private'}, {PG_TEST_ADMIN_URL:'private'}, {PG_POOL_MAX:'5'},
    {PG_CONNECTION_MODE:'direct'}, {DATABASE_URL:env.DATABASE_URL.replace('-pooler','')},
    {DATABASE_URL:env.DATABASE_URL.replace('verify-full','disable')},
    {DATABASE_URL:env.DATABASE_URL+'&host=localhost'}, {DATABASE_URL:env.DATABASE_URL+'&sslmode=disable'},
  ]) assert.throws(() => runtimeSettings({...env,...patch}), /Render/)
})
