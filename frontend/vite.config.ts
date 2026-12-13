import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig(({mode}) => {
  const { LOCAL_API_TARGET } = loadEnv(mode, process.cwd(), '')
  return {plugins:[react(),tailwind()],server:{fs:{allow:['.', '../src/auth/new-password.ts']},proxy:{'/api':{
    target:LOCAL_API_TARGET || 'http://127.0.0.1:3000', changeOrigin:true,
    configure(proxy) {
      proxy.on('proxyReq', request => request.removeHeader('origin'))
    },
  }}}}
})
