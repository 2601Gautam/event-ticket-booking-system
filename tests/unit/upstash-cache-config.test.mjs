import assert from 'node:assert/strict'
import test from 'node:test'
import { readEventCacheConfig } from '../../src/infrastructure/redis/event-cache-config.ts'

const enabled = {
  EVENT_CACHE_ENABLED: 'true', APP_ENV: 'staging',
  STAGING_UPSTASH_REDIS_REST_URL: 'https://isolated-stage.upstash.io',
  STAGING_UPSTASH_REDIS_REST_TOKEN: 'fixture-value',
}

test('cache is off by default and explicit activation only accepts staging resources', () => {
  assert.equal(readEventCacheConfig({ UPSTASH_REDIS_REST_TOKEN: 'ignored' }), undefined)
  assert.equal(readEventCacheConfig({ ...enabled, EVENT_CACHE_ENABLED: 'false' }), undefined)
  assert.throws(() => readEventCacheConfig({ ...enabled, APP_ENV: 'production' }), /staging/)
  assert.throws(() => readEventCacheConfig({ ...enabled, EVENT_CACHE_NAMESPACE: 'production:events' }), /namespace/i)
  assert.throws(() => readEventCacheConfig({ ...enabled, PRODUCTION_UPSTASH_REDIS_REST_URL: enabled.STAGING_UPSTASH_REDIS_REST_URL + '/' }), /distinct/)
  assert.throws(() => readEventCacheConfig({ ...enabled, STAGING_UPSTASH_REDIS_REST_URL: 'http://isolated-stage.upstash.io' }), /URL/)
  assert.throws(() => readEventCacheConfig({ ...enabled, EVENT_CACHE_TTL_MS: '50000' }), /TTL/)
  assert.throws(() => readEventCacheConfig({ ...enabled, EVENT_CACHE_TIMEOUT_MS: '0' }), /TIMEOUT/)
  assert.equal(readEventCacheConfig(enabled).ttlMs, 15_000)
})
