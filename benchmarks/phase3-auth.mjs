import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { accessTokens } from '../src/auth/access-tokens.ts'
import { passwords } from '../src/auth/passwords.ts'
import { postgresAccounts } from '../src/infrastructure/postgres/accounts.ts'
import { Authentication } from '../src/auth/authentication.ts'
import { createAuthenticatedApi } from '../src/http/authenticated-api.ts'

export async function measureAuthentication(pool, { key, clock, hash, owner, stats }) {
  const secret = 'Disposable benchmark passphrase!'
  const password = secret
  const tokens = accessTokens(key, clock)
  const account = postgresAccounts(pool)
  const authentication = new Authentication(account, passwords, tokens)
  const token = (await tokens.issue(owner)).accessToken
  const test = async (name, vus, count, operation) => {
    const times = Array(count), accepted = [], limited = []
    let unexpected = 0, cursor = 0
    const cpuStart = process.cpuUsage()
    const rssBefore = process.memoryUsage().rss
    let rssPeak = rssBefore
    const start = performance.now()
    await Promise.all(Array.from({ length: vus }, async () => {
      while (cursor < count) {
        const i = cursor++, then = performance.now()
        try {
          const status = await operation(i)
          const duration = performance.now() - then
          if (status === 429) limited.push(duration)
          else if (!status || status === 200 || status === 201) accepted.push(duration)
          else unexpected++
        } catch { unexpected++ }
        times[i] = performance.now() - then
        rssPeak = Math.max(rssPeak, process.memoryUsage().rss)
      }
    }))
    const wallMs = performance.now() - start
    const cpu = process.cpuUsage(cpuStart)
    if (unexpected) throw new Error(name + ' had unexpected benchmark outcomes')
    return { name, vus, count, latency: stats(times), accepted: stats(accepted), rateLimited: stats(limited),
      unexpected, opsPerSecond: count * 1000 / wallMs, wallMs, cpu, rssBefore, rssPeak }
  }
  const micro = {
    hash: () => passwords.hash(secret).then(() => undefined),
    'password-verify': () => passwords.verify(hash, secret).then(valid => { if (!valid) throw new Error('Bad fixture') }),
    'jwt-sign': () => tokens.issue(owner).then(() => undefined),
    'jwt-verify': () => tokens.verify(token).then(() => undefined),
    'actor-query': () => account.actor(owner).then(() => undefined),
    'authenticate-service': () => authentication.authenticate(token).then(() => undefined),
  }
  const results = []
  for (const [name, operation] of Object.entries(micro)) {
    await test(name, 1, 5, operation)
    for (const vus of [1, 10, 25, 50, 100]) {
      for (let trial = 1; trial <= 3; trial++) results.push({ trial, ...await test(name, vus, 100, operation) })
    }
  }

  async function endpoint(name, vus, count) {
    const server = createAuthenticatedApi(pool, { signingKey: key, clock }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const prefix = randomUUID()
    const email = i => prefix + '-' + i + '@example.test'
    try {
      if (name === 'login') {
        await pool.query(`INSERT INTO users(id,email,password_hash)
          SELECT gen_random_uuid(),$1 || '-' || n || '@example.test',$2 FROM generate_series(0,$3::int - 1) n`,
          [prefix, hash, count])
      }
      return await test(name, vus, count, async i => {
        const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/auth/' + name, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: email(i), password }),
        })
        await response.arrayBuffer()
        return response.status
      })
    } finally {
      await new Promise(resolve => server.close(resolve))
      await pool.query("DELETE FROM users WHERE email LIKE $1", [prefix + '-%@example.test'])
    }
  }
  for (const name of ['register','login']) {
    await endpoint(name, 1, 5)
    for (const vus of [1, 10, 25, 50, 100]) {
      for (let trial = 1; trial <= 3; trial++) {
        const count = vus === 1 ? 10 : vus
        const result = await endpoint(name, vus, count)
        if (result.accepted?.n !== 10 || (result.rateLimited?.n ?? 0) !== count - 10) {
          throw new Error('Unexpected authentication rate-limit count')
        }
        results.push({ trial, ...result })
      }
    }
  }
  return results
}
