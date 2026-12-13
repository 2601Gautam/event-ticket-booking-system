import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'

test('single free Render service gates deployment on CI and never migrates at startup',()=>{
  const yaml=readFileSync('render.yaml','utf8')
  assert.equal(yaml.match(/- type: web/g)?.length,1)
  for(const field of ['plan: free','healthCheckPath: /livez','autoDeployTrigger: checksPass','npm ci --omit=dev','startCommand: npm start']) assert.ok(yaml.includes(field),field)
  assert.doesNotMatch(yaml,/DIRECT_URL|migrate|disk:|preDeployCommand/)
  assert.equal(existsSync('.github/workflows/ec2.yml'),false)
  assert.match(readFileSync('.github/workflows/ci.yml','utf8'),/node --test/)
})

const env={RENDER_SMOKE_URL:'https://house-list.onrender.com',FRONTEND_ORIGIN:'https://house-list.vercel.app',RENDER_SMOKE_APPROVED:'yes'}

test('one bounded read-only hosted sample checks application responses and CORS',async()=>{
  const {sample}=await import('../../scripts/render-smoke.mjs')
  const calls=[]
  const request=async(url,options)=>{
    const path=new URL(url).pathname
    calls.push([options.method,path])
    assert.equal(options.redirect,'error')
    const headers={'x-request-id':'test','access-control-allow-origin':env.FRONTEND_ORIGIN,'access-control-allow-credentials':'true'}
    if(path==='/api/auth/login') return new Response(null,{status:204,headers})
    if(path==='/api/events') return new Response('{}',{status:401,headers})
    return new Response('OK',{headers})
  }
  for(const patch of [{RENDER_SMOKE_APPROVED:''},{RENDER_SMOKE_URL:'https://wrong.example'},{FRONTEND_ORIGIN:'http://localhost'}])
    await assert.rejects(sample({...env,...patch},request))
  assert.equal(calls.length,0)
  const result=await sample(env,request)
  assert.equal(result.requests.length,7)
  assert.equal(calls.length,7)
  assert.ok(calls.every(([method])=>['GET','OPTIONS'].includes(method)))
  await assert.rejects(sample(env,async()=>new Response('Starting service')))
})
