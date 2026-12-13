import {fork} from 'node:child_process'
import {once} from 'node:events'
import {build} from 'vite'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
process.env.LOCAL_API_TARGET='http://127.0.0.1:'+(process.env.PLAYWRIGHT_API_PORT ?? 3019)
process.env.VITE_API_URL=''
const child=fork('tests/api-server.mjs',[],{stdio:['ignore','inherit','inherit','ipc']})
try{
  await Promise.race([once(child,'message'),once(child,'exit').then(()=>{throw Error('Fixture failed')})])
  await build()
  const cli=fork(require.resolve('@playwright/test/cli'),['test',...process.argv.slice(2)],{stdio:'inherit',env:{...process.env,PHASE5_AUDIT:'1'}})
  const [code]=await once(cli,'exit')
  process.exitCode=code??1
}finally{if(child.connected){const stopped=once(child,'exit');child.send('close');await stopped}}
