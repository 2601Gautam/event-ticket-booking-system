import {expect,test} from '@playwright/test'
test('sign-in is ready without a serial route script on a cold production navigation',async({page})=>{
  test.skip(!process.env.PHASE5_AUDIT,'Checks the production bundle graph')
  await page.goto('/login')
  await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible()
  // The synchronous shell already contains React, routing and account identity.
  // Inspect late JavaScript requests without depending on Vite-generated asset names.
  const late=await page.evaluate(()=>{
    const entry=document.querySelector<HTMLScriptElement>('script[type=module]')!.src
    const resources=performance.getEntriesByType('resource') as PerformanceResourceTiming[]
    const end=resources.find(r=>r.name===entry)!.responseEnd
    return resources.filter(r=>new URL(r.name).pathname.endsWith('.js')&&r.startTime>end).map(r=>new URL(r.name).pathname)
  })
  expect(late).toEqual([])
})
