import { defineConfig } from '@playwright/test'
const apiPort = Number(process.env.PLAYWRIGHT_API_PORT ?? 3019)
const webPort = Number(process.env.PLAYWRIGHT_WEB_PORT ?? 5180)
const apiUrl = 'http://127.0.0.1:'+apiPort
const webUrl = 'http://127.0.0.1:'+webPort
export default defineConfig({
 testDir:'./tests',workers:1,timeout:process.env.PHASE5_AUDIT?180000:45000,
 use:{channel:process.env.PLAYWRIGHT_CHANNEL,baseURL:webUrl,trace:'retain-on-failure'},
 webServer:[
  ...(process.env.PHASE5_AUDIT?[]:[{command:'node tests/api-server.mjs',url:apiUrl+'/api/auth/me',timeout:60000}]),
  {command:(process.env.PHASE5_AUDIT?'npm exec -- vite preview':'npm run dev --')+' --host 127.0.0.1 --port '+webPort+' --strictPort',url:webUrl,env:{LOCAL_API_TARGET:apiUrl}},
 ],
})
