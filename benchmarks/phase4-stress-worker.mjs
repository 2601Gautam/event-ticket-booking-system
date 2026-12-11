import pg from 'pg'
import { createAuthenticatedApi } from '../src/http/authenticated-api.ts'

process.once('message', ({ url, max, key, date, cloud }) => {
  const pool = new pg.Pool({
    connectionString: url, max, connectionTimeoutMillis: 5000,
    ...(cloud ? {} : { lock_timeout: 2000, statement_timeout: 15000, idle_in_transaction_session_timeout: 10000 }),
  })
  let metrics
  let cpu
  const connect = pool.connect.bind(pool)
  pool.connect = callback => {
    if (!metrics) return callback ? connect(callback) : connect()
    const current = metrics
    const start = performance.now()
    const finish = error => {
      if (!error) current.acquisition.push(performance.now() - start)
      else current.acquireErrors++
      current.busy = Math.max(current.busy, pool.totalCount - pool.idleCount)
    }
    if (callback) {
      const result = connect((error, ...rest) => { finish(error); callback(error, ...rest) })
      current.queued = Math.max(current.queued, pool.waitingCount)
      return result
    }
    const result = connect()
    current.queued = Math.max(current.queued, pool.waitingCount)
    return result.then(client => { finish(); return client }, error => { finish(error); throw error })
  }
  pool.on('connect', client => {
    const query = client.query.bind(client)
    let tx
    client.query = (sql, ...args) => {
      if (!metrics || typeof sql !== 'string' || args.some(arg => typeof arg === 'function')) return query(sql, ...args)
      const current = metrics
      const start = performance.now()
      if (sql.startsWith('BEGIN')) tx = start
      return query(sql, ...args).catch(error => {
        const code = /^[A-Z0-9]{5}$/.test(error.code ?? '') ? error.code : 'other'
        current.sqlErrors[code] = (current.sqlErrors[code] ?? 0) + 1
        throw error
      }).finally(() => {
        const now = performance.now()
        if (sql.includes('FOR UPDATE')) current.lockQueries.push(now - start)
        if (sql === 'COMMIT' || sql === 'ROLLBACK') {
          if (tx !== undefined) current.transactions.push(now - tx)
          tx = undefined
        }
      })
    }
  })
  pool.on('error', () => {})
  const server = createAuthenticatedApi(pool, {
    signingKey: Buffer.from(key, 'hex'), clock: () => date,
  }).listen(0, '127.0.0.1', () => process.send({ port: server.address().port }))
  const sockets = new Set()
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  let timer
  process.on('message', async command => {
    if (command === 'start') {
      cpu = process.cpuUsage()
      metrics = { acquisition: [], transactions: [], lockQueries: [], sqlErrors: {},
        busy: 0, queued: 0, acquireErrors: 0, rss: process.memoryUsage.rss(), activeSamples: [] }
      timer = setInterval(() => {
        metrics.rss = Math.max(metrics.rss, process.memoryUsage.rss())
        metrics.activeSamples.push(pool.totalCount - pool.idleCount)
      }, 50).unref()
      process.send({ ready: true })
    }
    if (command === 'stop') {
      clearInterval(timer)
      process.send({ ...metrics, cpu: process.cpuUsage(cpu), rss: Math.max(metrics.rss, process.memoryUsage.rss()) })
      metrics = undefined
    }
    if (command === 'close') {
      for (const socket of sockets) socket.destroy()
      await new Promise(resolve => server.close(resolve))
      await pool.end()
      process.disconnect()
    }
  })
})
