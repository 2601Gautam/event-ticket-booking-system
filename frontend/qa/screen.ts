import {expect,type Page} from '@playwright/test'
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'
import type {AxeStatic} from 'axe-core'
const require=createRequire(import.meta.url)
declare global { interface Window { axe:AxeStatic } }
export async function inspect(page:Page,name:string) {
  if(!process.env.PHASE5_AUDIT) return
  const width=page.viewportSize()!.width
  const dir=(process.env.UI_AUDIT_DIR ?? '../qa/phase5/screens')+'/'+width
  await mkdir(dir,{recursive:true})
  await page.evaluate(()=>document.fonts.ready.then(()=>undefined))
  await page.screenshot({path:dir+'/'+name+'.png',fullPage:true,animations:'disabled'})
  await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')})
  const audit=await page.evaluate(async()=>{
    const {violations,passes,incomplete,testEngine}=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
    return {testEngine,passes:passes.length,incomplete:incomplete.map(v=>v.id),violations:violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),scrollWidth:document.documentElement.scrollWidth}
  })
  await writeFile(dir+'/'+name+'.json',JSON.stringify(audit,null,2))
  expect(audit.scrollWidth,name+' overflows').toBeLessThanOrEqual(width)
  expect(audit.violations.filter(v=>v.impact==='critical'),name+' critical accessibility').toEqual([])
}
