import { defineConfig } from '@playwright/test'
export default defineConfig({
 testDir:'./tests',workers:1,timeout:45000,
 use:{channel:process.env.PLAYWRIGHT_CHANNEL,baseURL:'http://127.0.0.1:5180',trace:'retain-on-failure'},
 webServer:[
  {command:'node tests/api-server.mjs',url:'http://127.0.0.1:3019/api/auth/me',timeout:60000},
  {command:'npm run dev -- --host 127.0.0.1 --port 5180 --strictPort',url:'http://127.0.0.1:5180',env:{LOCAL_API_TARGET:'http://127.0.0.1:3019'}},
 ],
})
