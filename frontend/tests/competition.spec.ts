import {test,expect,type Page,type APIRequestContext} from '@playwright/test'
import {randomUUID} from 'node:crypto'
import {inspect} from '../qa/screen'

const password='Browser fixture only!'
async function buyer(request:APIRequestContext){
  const email=randomUUID()+'@example.test'
  expect((await request.post('/api/auth/register',{data:{email,password}})).ok()).toBe(true)
  return email
}
async function enter(page:Page,path:string,email:string){
  await page.goto(path)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password',{exact:true}).fill(password)
  await page.getByRole('button',{name:'Sign in',exact:true}).click()
}
async function fixture(request:APIRequestContext){
  const login=await request.post('/api/auth/login',{data:{email:'admin@example.test',password}})
  expect(login.ok()).toBe(true)
  const headers={Authorization:'Bearer '+(await login.json()).data.accessToken}
  const res=await request.post('/api/events',{headers,data:{name:'Last Seat',code:randomUUID(),category:'Theatre',venue:'Assembly',startsAt:'2040-02-12T19:30:00Z',price:1200,seats:1}})
  expect(res.ok()).toBe(true)
  const path='/events/'+(await res.json()).data.id
  const seats=async()=>(await (await request.get('/api'+path,{headers})).json()).data.seats
  return {path,seats}
}
test('two buyers race for the last seat and two owner sessions cancel the winner once',async({browser,request,baseURL})=>{
  const {path,seats}=await fixture(request)
  const emails=await Promise.all([buyer(request),buyer(request)])
  const contexts=await Promise.all([0,1,2].map(()=>browser.newContext({baseURL})))
  try{
    const [a,b,other]=await Promise.all(contexts.map(ctx=>ctx.newPage()))
    const buyers=[a,b]
    await Promise.all(buyers.map(async(page,i)=>{await enter(page,path,emails[i]);await expect(page.getByText('1 tickets available')).toBeVisible()}))
    const writes=await Promise.all(buyers.map(async page=>{
      const [res]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/book')),page.getByRole('button',{name:'Book tickets'}).click()])
      return res.status()
    }))
    expect([...writes].sort()).toEqual([201,409])
    const winner=writes.indexOf(201),loser=buyers[1-winner]
    await expect(loser.getByText('Sold out',{exact:true})).toBeVisible()
    await expect(loser.getByRole('alert')).toContainText('Availability changed')
    expect(await seats()).toBe(0)
    await buyers[winner].locator('main').getByRole('link',{name:'My bookings'}).click()
    await enter(other,'/bookings',emails[winner])
    const owners=[buyers[winner],other]
    await Promise.all(owners.map(p=>p.getByRole('button',{name:'Cancel booking'}).click()))
    const cancelled=await Promise.all(owners.map(async p=>{
      const [res]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/cancel')),p.getByRole('dialog').getByRole('button',{name:'Cancel booking'}).click()])
      await expect(p.getByRole('dialog')).toHaveCount(0)
      await expect(p.getByText('cancelled',{exact:true})).toBeVisible()
      return res.status()
    }))
    expect(cancelled.sort()).toEqual([200,409])
    expect(await seats()).toBe(1)
  }finally{await Promise.all(contexts.map(c=>c.close()))}
})

test('customer deep links enforce role and a rejected session returns to sign in',async({page,request})=>{
  const email=await buyer(request)
  await enter(page,'/admin/events/new',email)
  await expect(page.getByRole('heading',{name:'Access restricted'})).toBeVisible()
  await expect(page.getByRole('link',{name:'Manage events'})).toHaveCount(0)
  await page.route('**/api/bookings/me?**',route=>route.fulfill({status:401,json:{error:{code:'UNAUTHENTICATED',message:'Authentication required'}}}))
  await page.getByRole('link',{name:'My bookings'}).click()
  await expect(page.getByText('Your session expired. Sign in to continue.')).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
})

test('double submit with a lost booking response cannot repeat the purchase',async({page,request})=>{
  const {path,seats}=await fixture(request)
  await enter(page,path,await buyer(request))
  const book=page.getByRole('button',{name:'Book tickets'})
  await expect(book).toBeVisible()
  let key='',replayStatus=0,receipt='',replayReceipt=''
  let calls=0,release!:()=>void
  const gate=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/book',async route=>{
    calls++
    await gate
    key=route.request().headers()['idempotency-key']??''
    const original=await route.fetch()
    expect(original.status()).toBe(201)
    receipt=(await original.json()).data.id
    const replay=await route.fetch()
    replayStatus=replay.status()
    replayReceipt=(await replay.json()).data?.id
    await route.abort('failed')
  })
  await book.evaluate(el=>{
    const form=el.closest('form')!
    form.requestSubmit()
    form.requestSubmit()
  })
  await expect(page.getByRole('button',{name:'Booking…'})).toBeDisabled()
  release()
  await expect(page.getByRole('heading',{name:'Booking status unknown'})).toBeVisible()
  expect(calls).toBe(1)
  expect(key).toMatch(/^[0-9a-f-]{36}$/)
  expect(replayStatus).toBe(201)
  expect(replayReceipt).toBe(receipt)
  expect(await seats()).toBe(0)
  await page.locator('main').getByRole('link',{name:'My bookings'}).click()
  await expect(page.getByText('confirmed',{exact:true})).toHaveCount(1)
})

for(const width of [390,768,1440]) test('search recovery and keyboard at '+width,async({page,request})=>{
  await page.setViewportSize({width,height:900})
  await enter(page,'/events',await buyer(request))
  await expect(page.getByRole('heading',{name:'Upcoming events'})).toBeVisible()
  const filters=page.getByRole('button',{name:'Filters'})
  await filters.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Category')).toBeVisible()
  await page.getByLabel('Venue').fill('Assembly')
  await page.getByLabel('Category').fill('Rare music')
  await page.getByLabel('From date').fill('2039-01-01')
  await page.getByLabel('To date').fill('2040-12-31')
  await page.getByLabel('Minimum price').fill('12')
  await page.getByLabel('Maximum price').fill('20')
  let release!:()=>void
  const gate=new Promise<void>(r=>{release=r})
  await page.route('**/api/events/search?**',async route=>{await gate;await route.abort('failed')})
  await page.getByRole('button',{name:'Search',exact:true}).click()
  await expect(page.getByRole('status')).toContainText('Loading')
  await inspect(page,'search-loading')
  release()
  await expect(page.getByRole('alert')).toContainText('connection')
  await inspect(page,'search-error')
  await page.unroute('**/api/events/search?**')
  const [response]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/events/search?')),page.getByRole('button',{name:'Try again'}).click()])
  const query=new URL(response.url()).searchParams
  expect(Object.fromEntries(query)).toMatchObject({category:'Rare music',venue:'Assembly',minPrice:'1200',maxPrice:'2000'})
  expect(query.has('from')&&query.has('to')).toBe(true)
  await expect(page.getByRole('heading',{name:'No matching events'})).toBeVisible()
  await inspect(page,'search-empty')
})

test('reload restores a verified login and logout clears it',async({page,request})=>{
  await enter(page,'/bookings',await buyer(request))
  await expect(page.getByRole('heading',{name:'My bookings',exact:true})).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading',{name:'My bookings',exact:true})).toBeVisible({timeout:6000})
  expect(await page.evaluate(()=>localStorage.length+sessionStorage.length)).toBe(0)
  await page.getByRole('button',{name:'Log out'}).click()
  await expect(page.getByRole('heading',{name:'Sign in',exact:true})).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading',{name:'Sign in',exact:true})).toBeVisible()
  expect((await page.context().cookies()).some(cookie=>cookie.name.startsWith('house-list-session'))).toBe(false)
})
