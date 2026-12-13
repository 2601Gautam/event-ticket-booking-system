// Run from frontend/. All HTTP traffic and fixture writes stay on loopback.
import {build,preview} from 'vite'
import {chromium} from '@playwright/test'
import lighthouse from 'lighthouse'
import desktop from 'lighthouse/core/config/desktop-config.js'
import {fork,execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdir,writeFile,readFile,readdir} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
import {cpus,totalmem,release} from 'node:os'
import assert from 'node:assert/strict'

const label=process.argv[2]
if(!/^[a-z][a-z0-9-]*$/.test(label??'')) throw new Error('Supply a new measurement directory name')
const out='../qa/phase5/'+label
await mkdir(out) // refuse to overwrite a baseline
const save=(name,data)=>writeFile(out+'/'+name,JSON.stringify(data,null,2))
const base='http://127.0.0.1:5180'
process.env.LOCAL_API_TARGET='http://127.0.0.1:3019'
process.env.VITE_API_URL=''
const profiles={
  desktop:{width:1440,height:900,rtt:20,kbps:10000,cpu:1,dpr:1},
  mobile:{width:390,height:844,rtt:150,kbps:1600,cpu:4,dpr:2},
}
const channel=process.env.PLAYWRIGHT_CHANNEL||'chromium'
const password='Browser fixture only!'
const port=19338
let api,server,browser
async function req(path,data,token){
  const res=await fetch(base+'/api'+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:data?JSON.stringify(data):undefined})
  assert(res.ok,path+' '+res.status)
  return (await res.json()).data
}
async function seed(){
  const {accessToken}=await req('/auth/login',{email:'admin@example.test',password})
  for(let i=0;i<24;i++) await req('/events',{code:'QA'+i,name:'Session '+String(i).padStart(2,'0'),category:'Music',venue:'Assembly Hall',startsAt:'2040-01-'+String(i+1).padStart(2,'0')+'T19:00:00Z',price:2400,seats:10},accessToken)
}
async function serve(dir){
  const app=await preview({build:{outDir:dir},preview:{host:'127.0.0.1',port:5180,strictPort:true}})
  return app.httpServer
}
async function stopServer(){if(server){await new Promise(r=>server.close(r));server=null}}
async function journey(device,profile,run,profiling=false){
  const context=await browser.newContext({viewport:{width:profile.width,height:profile.height},deviceScaleFactor:profile.dpr,isMobile:device==='mobile'})
  try{
    const page=await context.newPage()
    const cdp=await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:profile.rtt,downloadThroughput:profile.kbps*125,uploadThroughput:profile.kbps*125})
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:profile.cpu})
    await page.addInitScript(({profiling})=>{
      window.qaEvents=[]
      new PerformanceObserver(list=>{for(const e of list.getEntries()) if(e.interactionId) window.qaEvents.push({type:e.name,ms:e.duration})}).observe({type:'event',buffered:true,durationThreshold:16})
      if(profiling){
        window.qaCommits=[]
        window.__REACT_DEVTOOLS_GLOBAL_HOOK__={supportsFiber:true,inject:()=>1,onCommitFiberRoot:(_id,root)=>window.qaCommits.push({path:location.pathname,ms:root.current.actualDuration}),onCommitFiberUnmount:()=>{},checkDCE:()=>{}}
      }
    },{profiling})
    const email='qa-'+(profiling?'profile-':'')+device+'-'+run+'@example.test'
    await req('/auth/register',{email,password})
    await page.goto(base+'/login')
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password',{exact:true}).fill(password)
    // Capture the click inside the renderer and the first frame after the target appears.
    async function timing(button,selector){
      await page.evaluate(({selector})=>{
        window.qaTiming=new Promise(resolve=>document.addEventListener('click',()=>{
          const start=performance.now()
          const observer=new MutationObserver(check)
          observer.observe(document.body,{subtree:true,childList:true,attributes:true})
          function check(){if(document.querySelector(selector)){observer.disconnect();requestAnimationFrame(()=>{
            const end=performance.now()
            if(selector==='.lead h2'){
              const resource=performance.getEntriesByType('resource').findLast(r=>new URL(r.name).pathname==='/api/events')
              if(!resource) throw Error('Missing catalog resource timing')
              window.qaListing={apiToFrameMs:end-resource.startTime,responseToFrameMs:end-resource.responseEnd}
            }
            resolve(end-start)
          })}}
          check()
        },{capture:true,once:true}))
      },{selector})
      await page.getByRole('button',{name:button,exact:true}).click()
      await page.locator(selector).first().waitFor()
      return page.evaluate(()=>window.qaTiming)
    }
    const listing=await timing('Sign in','.lead h2')
    await page.getByLabel('Event name').fill('Session 08')
    const search=await timing('Search','.filters:has(.quiet) ~ section .row-title')
    await page.getByRole('link',{name:'Session 08',exact:true}).click()
    const booking=await timing('Book tickets','.purchase [role=status]')
    await page.getByText('Booking confirmed',{exact:true}).waitFor()
    const metrics=await page.evaluate(()=>({listing:window.qaListing,events:window.qaEvents,commits:window.qaCommits}))
    const heap=await cdp.send('Runtime.getHeapUsage')
    // Restore inventory through the real application after the timed interval.
    await page.locator('main').getByRole('link',{name:'My bookings'}).click()
    await page.getByRole('button',{name:'Cancel booking'}).click()
    await page.getByRole('dialog').getByRole('button',{name:'Cancel booking'}).click()
    await page.getByText('cancelled',{exact:true}).waitFor()
    return {device,run,loginToListingMs:listing,searchMs:search,bookingMs:booking,jsHeapBytes:heap.usedSize,...metrics}
  }finally{await context.close()}
}
try{
  api=fork('tests/api-server.mjs',[],{stdio:['ignore','inherit','inherit','ipc']})
  await Promise.race([once(api,'message'),once(api,'exit').then(()=>{throw Error('Fixture failed')})])
  await build()
  const assets=await Promise.all((await readdir('dist/assets')).map(async name=>{
    const data=await readFile('dist/assets/'+name)
    return {name,bytes:data.length,gzipBytes:gzipSync(data,{level:9}).length}
  }))
  await save('bundle.json',assets)
  server=await serve('dist')
  await seed()
  browser=await chromium.launch({channel,args:['--remote-debugging-port='+port,'--remote-debugging-address=127.0.0.1']})
  await save('environment.json',{commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),node:process.version,os:release(),cpu:cpus()[0].model,logicalCpus:cpus().length,ramBytes:totalmem(),browser:browser.version(),profiles,channel})
  const results=[]
  for(const [device,profile] of Object.entries(profiles)){
    await journey(device,profile,'warmup')
    for(let i=1;i<=3;i++){
      const row=await journey(device,profile,i)
      const config=device==='desktop'?desktop:{extends:'lighthouse:default'}
      const {lhr}=await lighthouse(base+'/login',{port,onlyCategories:['performance','accessibility'],output:'json',logLevel:'error',throttlingMethod:'simulate'},config)
      assert(!lhr.runtimeError,lhr.runtimeError?.message)
      await writeFile(out+'/lighthouse-'+device+'-'+i+'.json.gz',gzipSync(JSON.stringify(lhr)))
      const value=id=>lhr.audits[id].numericValue
      Object.assign(row,{performance:lhr.categories.performance.score*100,accessibility:lhr.categories.accessibility.score*100,lcp:value('largest-contentful-paint'),fcp:value('first-contentful-paint'),cls:value('cumulative-layout-shift'),tbt:value('total-blocking-time'),transfer:value('total-byte-weight'),requests:lhr.audits['network-requests'].details.items.length})
      results.push(row);await save('journeys.json',results)
      console.log(device,i,row.performance,row.lcp,row.bookingMs)
    }
  }
  await stopServer()
  // Separate profiling renderer. It never enters the shipping bundle or Lighthouse timing.
  await build({resolve:{alias:[{find:'react-dom/client',replacement:'react-dom/profiling'}]},build:{outDir:'dist-qa-profile'}})
  server=await serve('dist-qa-profile')
  const renders=[]
  for(const [device,profile] of Object.entries(profiles)) for(let i=1;i<=3;i++){
    const row=await journey(device,profile,i,true)
    assert(row.commits.some(c=>c.ms>0),'React renderer did not supply durations')
    renders.push({device,run:i,commits:row.commits})
    await save('react.json',renders)
  }
}finally{
  await browser?.close()
  await stopServer()
  if(api?.connected){const exited=once(api,'exit');api.send('close');await exited}
}
