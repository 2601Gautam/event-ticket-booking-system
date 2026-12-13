import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const file=name=>readFileSync(new URL('../../'+name,import.meta.url),'utf8')

test('EC2 publishes HTTPS alone and bounds worker resources',()=>{
  const config=file('infra/ec2/compose.yaml')
  assert.equal(config.match(/ports:/g)?.length,1)
  assert.match(config,/443:443/)
  assert.doesNotMatch(config,/5432|6379|privileged:|network_mode: host|docker\.sock/)
  for(const item of ['mem_limit','cpus','stop_grace_period','healthcheck','max-size','max-file','restart: unless-stopped','PG_TOTAL_BUDGET','REPLICA_COUNT'])assert.ok(config.includes(item),item)
})
test('edge denies non-customer operations and preserves overload responses',()=>{
  const config=file('infra/ec2/nginx.conf')
  assert.match(config,/default 0;/)
  assert.match(config,/if \(\$customer = 0\) \{ return 404; \}/)
  assert.doesNotMatch(config,/add-seats|proxy_next_upstream .*http_503/)
  assert.match(config,/proxy_next_upstream off;/)
  assert.match(config,/X-Forwarded-For \$remote_addr/)
  assert.match(config,/ssl_certificate_key/)
})
test('manual deployment requires a pinned release and host approval',()=>{
  const workflow=file('infra/ec2/ec2.yml.disabled')
  assert.match(workflow,/workflow_dispatch:/)
  assert.doesNotMatch(workflow,/pull_request|push:|uses:|secrets\./)
  assert.match(workflow,/StrictHostKeyChecking=yes/)
  assert.match(workflow,/refs\/heads\/main/)
  const script=file('infra/ec2/release.sh')
  assert.match(script,/approved-release/)
  assert.match(script,/git .*merge-base --is-ancestor/)
  assert.match(script,/rollback/)
  assert.doesNotMatch(script,/aws ec2 run-instances|--privileged/)
})
test('recurring EC2 probes allow Neon to idle while releases verify readiness',()=>{
  const compose=file('infra/ec2/compose.yaml')
  assert.ok(compose.includes('3000/livez'))
  assert.ok(!compose.includes('3000/readyz'))
  const release=file('infra/ec2/release.sh')
  assert.ok(release.includes("['livez','readyz']"))
})
