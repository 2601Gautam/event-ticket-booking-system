import pg from '../../node_modules/pg/lib/index.js'
import { fileURLToPath } from 'node:url'
import { randomUUID,randomBytes } from 'node:crypto'
import { createAuthenticatedApi } from '../../src/http/authenticated-api.ts'
import { passwords } from '../../src/auth/passwords.ts'
import { localWorkloadUrl } from '../../src/infrastructure/postgres/database-target.ts'
import { migrate } from '../../tests/postgres/database.mjs'

process.chdir(fileURLToPath(new URL('../../',import.meta.url)))
const adminUrl=localWorkloadUrl(process.env,'PG_TEST_ADMIN_URL')
const name='ticket_test_'+randomUUID().replaceAll('-','')
const admin=new pg.Pool({connectionString:adminUrl})
const url=new URL(adminUrl)
url.pathname='/'+name
let pool,server,created=false,closing=false
async function close(){
  if(closing)return
  closing=true
  if(server) await new Promise(resolve=>server.close(resolve))
  if(pool) await pool.end()
  if(created) await admin.query('DROP DATABASE "'+name+'"')
  await admin.end()
}
process.once('message', message => { if(message === 'close') void close().finally(()=>process.disconnect()) })
process.once('disconnect', () => void close())
process.once('SIGINT',()=>void close())
process.once('SIGTERM',()=>void close())
try {
  await admin.query('CREATE DATABASE "'+name+'"')
  created=true
  pool=new pg.Pool({connectionString:url.href})
  await migrate(pool)
  await pool.query("INSERT INTO users(id,email,role,password_hash) VALUES ($1,'admin@example.test','ADMIN',$2)",
    [randomUUID(),await passwords.hash('Browser fixture only!')])
  server=createAuthenticatedApi(pool,{signingKey:randomBytes(32),authAttemptLimit:60}).listen(Number(process.env.PLAYWRIGHT_API_PORT ?? 3019),'127.0.0.1',()=>process.send?.('ready'))
} catch(error){await close();throw error}
