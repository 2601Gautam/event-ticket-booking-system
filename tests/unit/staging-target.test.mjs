import test from 'node:test'
import assert from 'node:assert/strict'
import { stagingTargets } from '../../src/infrastructure/postgres/staging-target.ts'

const pair = name => ['pooler', 'direct'].map(kind =>
  'postgresql://user:placeholder@ep-' + name + (kind === 'pooler' ? '-pooler' : '') +
  '.region.aws.neon.tech/tickets?sslmode=require&channel_binding=require')
const [DATABASE_URL, DIRECT_URL] = pair('production')
const [STAGING_DATABASE_URL, STAGING_DIRECT_URL] = pair('staging')
const env = { DATABASE_URL, DIRECT_URL, STAGING_DATABASE_URL, STAGING_DIRECT_URL }
test('staging guard requires separate and internally consistent Neon endpoints', () => {
  assert.deepEqual(stagingTargets(env), { pooled: STAGING_DATABASE_URL, direct: STAGING_DIRECT_URL })
  for (const overrides of [
    { STAGING_DIRECT_URL: DIRECT_URL }, { STAGING_DATABASE_URL: DATABASE_URL },
    { STAGING_DATABASE_URL: STAGING_DATABASE_URL + '&host=elsewhere.neon.tech' },
    { STAGING_DIRECT_URL: STAGING_DIRECT_URL.replace('tickets', 'other') },
    { STAGING_DIRECT_URL: STAGING_DIRECT_URL.replace('sslmode=require', 'sslmode=disable') },
    { DIRECT_URL: undefined }, { NODE_ENV: 'production' },
  ]) assert.throws(() => stagingTargets({ ...env, ...overrides }), /staging/i)
})
