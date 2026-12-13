// Manual, one-shot release check. No credentials, retries, scheduled probes or writes.
export async function sample(env, request = fetch) {
  const api = env.RENDER_SMOKE_URL
  const origin = env.FRONTEND_ORIGIN
  if (env.RENDER_SMOKE_APPROVED !== 'yes' || !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(api) ||
      !origin?.startsWith('https://') || URL.parse(origin)?.origin !== origin || origin.includes('*')) {
    throw Error('Confirm deployment, quotas and exact service and frontend origins first')
  }

  const requests = []
  async function check(label, path, status, method = 'GET') {
    const headers = method === 'OPTIONS' ? {Origin:origin,'Access-Control-Request-Method':'POST'} : {}
    const start = performance.now()
    const response = await request(api + path, {
      method, headers, redirect:'error', signal:AbortSignal.timeout(requests.length ? 15000 : 90000)
    })
    const body = await response.text()
    if (response.status !== status || !response.headers.get('x-request-id') ||
        (status === 200 && body !== 'OK') || (method === 'OPTIONS' &&
        (response.headers.get('access-control-allow-origin') !== origin ||
         response.headers.get('access-control-allow-credentials') !== 'true'))) {
      throw Error(label + ' failed with HTTP ' + response.status)
    }
    requests.push({label, status, ms:Math.round((performance.now()-start)*100)/100})
  }

  const started = new Date().toISOString()
  await check('first', '/livez', 200)
  await check('database', '/readyz', 200)
  await check('anonymous access denied', '/api/events', 401)
  await check('login preflight', '/api/auth/login', 204, 'OPTIONS')
  for (let i=0; i<3; i++) await check('warm', '/livez', 200)
  return {environment:'Render Free single instance', api, started, requests}
}

if (import.meta.main) console.log(JSON.stringify(await sample(process.env),null,2))
