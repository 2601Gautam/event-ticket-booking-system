import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'

interface Options {
  instance: string
  probe: () => Promise<void>
  log: (entry: Record<string, unknown>) => void
  maxActive?: number
}

export function edgeRuntime({instance, probe, log, maxActive = 64}: Options) {
  let draining = false
  let active = 0
  const middleware: RequestHandler = async (req, res, next) => {
    const requestId = randomUUID()
    const started = performance.now()
    res.set('X-Request-Id', requestId)
    res.set('X-Instance-Id', instance)
    // Count an aborted connection exactly once. Never log bodies, URLs or credentials.
    let admitted = false
    res.once('close', () => {
      if (admitted) active--
      log({ instance, requestId, method: req.method, status: res.writableFinished ? res.statusCode : 499,
        elapsedMs: Math.round(performance.now() - started) })
    })
    if (req.method === 'GET' && req.path === '/livez') {
      res.set('Cache-Control','no-store').sendStatus(200)
      return
    }
    if (draining || active >= maxActive) {
      res.set('Retry-After','1').status(503).json({error:{code:'SERVICE_BUSY',message:'Service temporarily unavailable'}})
      return
    }
    admitted = true
    active++
    if (req.method === 'GET' && req.path === '/readyz') {
      res.set('Cache-Control','no-store')
      try { await probe(); res.sendStatus(draining ? 503 : 200) }
      catch { res.sendStatus(503) }
      return
    }
    next()
  }
  return {middleware, drain: () => { draining = true }}
}
