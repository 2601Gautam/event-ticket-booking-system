// Host controller. Accept only known worker IDs from this exact Compose project.
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {writeFileSync,appendFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const file=process.argv[2]
const compose=['compose','--env-file','infra/scale/.env.local','-f','infra/scale/compose.yaml','-f','benchmarks/scale8/lab.yaml']
const env={...process.env,LAB_CPU:'0.5',LAB_MEM:'768',SCALE_REPLICAS:'4',BALANCER_DIRECTIVE:''}
const call=(...args)=>execFileSync('docker',args,{env,encoding:'utf8',timeout:90000,stdio:['ignore','pipe','pipe']}).trim()
const project=(...args)=>call(...compose,...args)
function run(){
  writeFileSync(file,JSON.stringify({kind:'config',started:new Date().toISOString(),
    revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),replicas:4})+'\n',{flag:'wx'})
  project('up','-d','--force-recreate','--wait','redis','redis-http')
  project('up','-d','--wait')
  const workers=project('ps','-q','api').split(/\s+/)
  assert.equal(workers.length,4)
  const child=spawn('docker',[...compose,'exec','-T','driver','node','lab/failures.mjs'],{env,stdio:['pipe','pipe','ignore']})
  const input=createInterface({input:child.stdout})
  input.on('line',line=>{
    const msg=JSON.parse(line)
    if(!msg.action){
      appendFileSync(file,line+'\n')
      console.log(msg.kind,msg.label??msg.signal??msg.line??'')
      return
    }
    const started=performance.now()
    let exit
    try{
      if(msg.action==='stopBridge')project('stop','redis-http')
      else if(msg.action==='startBridge')project('start','redis-http')
      else{
        const id=workers.find(x=>x.slice(0,12)===msg.target)
        assert.ok(id)
        switch(msg.action){
          case 'KILL': case 'TERM':call('kill','--signal='+msg.action,id);break
          case 'wait':exit=Number(call('wait',id));break
          case 'start':call('start',id);break
          default:throw Error('Unknown action')
        }
      }
      child.stdin.write(JSON.stringify({ok:true,exit,ms:Math.round(performance.now()-started)})+'\n')
    }catch{child.stdin.write('{"ok":false}\n')}
  })
  child.on('close',code=>{process.exitCode=code??1})
}
try{run()}catch(e){console.error('Local recovery setup failed',e.code??e.name);process.exitCode=1}
