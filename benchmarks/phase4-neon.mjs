import { writeFileSync } from 'node:fs'
import pg from 'pg'
import { stagingTargets } from '../src/infrastructure/postgres/staging-target.ts'

const output=process.argv[2]
if (!output) throw new Error('Provide a staging output filename')
const target=stagingTargets(process.env)
const results=[]
for(const [mode,connectionString] of Object.entries(target)){
  const pool=new pg.Pool({connectionString,max:5,connectionTimeoutMillis:8000})
  try{
    const {rows:[limits]}=await pool.query(`SELECT current_setting('max_connections')::int AS server_max,
      current_setting('superuser_reserved_connections')::int AS superuser_reserved,
      current_setting('reserved_connections')::int AS reserved,
      (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database()) AS visible_database_sessions`)
    const workloads=[]
    for(const concurrency of [1,5]){
      for(let trial=1;trial<=3;trial++){
        const batch=await Promise.all(Array.from({length:concurrency},async()=>{
          const started=performance.now()
          const session=await pool.connect()
          const acquired=performance.now()
          try{
            await session.query('BEGIN READ ONLY')
            const {rows:[row]}=await session.query('SELECT pg_backend_pid() AS pid, 1 AS marker')
            await session.query('COMMIT')
            if(row.marker!==1) throw new Error('Unexpected read marker')
            return {backend:row.pid,acquisitionMs:acquired-started,wallMs:performance.now()-started}
          }catch(error){
            await session.query('ROLLBACK').catch(()=>{})
            throw error
          }finally{session.release()}
        }))
        const distinctBackends = new Set(batch.map(row=>row.backend)).size
        workloads.push({concurrency,trial,distinctBackends,samples:batch.map(({acquisitionMs,wallMs})=>({acquisitionMs,wallMs}))})
      }
    }
    results.push({mode,limits,workloads})
  }finally{await pool.end()}
}
writeFileSync(output,JSON.stringify({configuration:{maxClientPool:5,readOnly:true,runs:3,concurrency:[1,5]},results},null,2)+'\n')
console.log('Guarded Neon staging read-only probe complete')
