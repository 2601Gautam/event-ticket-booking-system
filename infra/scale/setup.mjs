import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
const path=new URL('.env.local',import.meta.url)
const names=['SCALE_SIGNING_KEY','SCALE_DB_PASSWORD','SCALE_RUNTIME_PASSWORD','SCALE_REDIS_TOKEN']
writeFileSync(path,names.map(name=>name+'='+randomBytes(32).toString('base64url')).join('\n')+'\n',
  {flag:'wx',mode:0o600})
console.log('Created local experiment environment.')
