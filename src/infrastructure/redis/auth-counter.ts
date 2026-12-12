import { requireStagingDatabase } from './event-cache-config.ts'
import { createHmac, randomUUID } from 'node:crypto'
import { isIP } from 'node:net'
import { Redis } from '@upstash/redis'
import { ipKeyGenerator } from 'express-rate-limit'

// Shared hash tag places both counters in one Redis cluster slot.
const consume = `
local function increment(key, seconds)
  local count = redis.call('INCR', key)
  if count == 1 then redis.call('EXPIRE', key, seconds) end
  return count
end
if increment(KEYS[1], 60) > 60 then return math.max(1, redis.call('TTL', KEYS[1])) end
if increment(KEYS[2], 900) > tonumber(ARGV[1]) then return math.max(1, redis.call('TTL', KEYS[2])) end
return 0`

export function sharedAuthCounter(env: NodeJS.ProcessEnv, key: Uint8Array) {
  const mode = env.AUTH_LIMIT_MODE ?? 'memory'
  if (mode === 'memory') {
    if (env.REPLICA_COUNT && env.REPLICA_COUNT !== '1') throw Error('Replicas require shared authentication limits')
    return
  }
  if (mode !== 'redis') throw Error('Invalid AUTH_LIMIT_MODE')
  const stage = env.APP_ENV
  if (stage !== 'local' && stage !== 'staging') throw Error('Shared limits require local or staging configuration')
  if (stage === 'staging') requireStagingDatabase(env)
  const url = env[stage === 'local' ? 'LOCAL_LIMIT_URL' : 'STAGING_UPSTASH_REDIS_REST_URL'] ?? ''
  const token = env[stage === 'local' ? 'LOCAL_LIMIT_TOKEN' : 'STAGING_UPSTASH_REDIS_REST_TOKEN']
  if (!token || (stage === 'local' ? url !== 'http://redis-http:80' :
      !/^https:\/\/[a-z0-9-]+\.upstash\.io\/?$/.test(url))) throw Error('Invalid rate counter endpoint or credential')
  if (stage === 'staging' && env.PRODUCTION_UPSTASH_REDIS_REST_URL &&
      new URL(url).host === new URL(env.PRODUCTION_UPSTASH_REDIS_REST_URL).host) throw Error('Rate counter environments must be isolated')
  const redis = new Redis({url, token, retry:false, signal:()=>AbortSignal.timeout(500),
    enableTelemetry:false, enableAutoPipelining:false})
  const prefix = '{ticket-auth-' + stage + '}:'
  async function consumeIp(ip: string, limit: number) {
    if (!isIP(ip)) throw Error('Missing client address')
    const digest = createHmac('sha256',key).update(ipKeyGenerator(ip)).digest('hex')
    const retry = await redis.eval(consume,[prefix+'all',prefix+digest],[limit])
    if (typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0) throw Error('Invalid counter response')
    return retry
  }

  async function reserveAccount(email: string) {
    const account = prefix+'account:'+createHmac('sha256',key).update(email).digest('hex')
    const member = randomUUID()
    const retry = await redis.eval(`
      local now = tonumber(redis.call('TIME')[1])
      redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-900)
      if redis.call('ZCARD',KEYS[1]) >= 5 then
        local oldest = redis.call('ZRANGE',KEYS[1],0,0,'WITHSCORES')
        return math.max(1,tonumber(oldest[2])+900-now)
      end
      redis.call('ZADD',KEYS[1],now,ARGV[1])
      redis.call('EXPIRE',KEYS[1],900)
      return 0`,[account],[member])
    if (typeof retry !== 'number' || !Number.isInteger(retry) || retry < 0) throw Error('Invalid reservation')
    return {retry,release:async()=>{await redis.zrem(account,member)}}
  }
  return {consume:consumeIp,reserveAccount}
}
