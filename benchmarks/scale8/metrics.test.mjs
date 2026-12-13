import test from 'node:test'
import assert from 'node:assert/strict'
import { summary, fairness, stop, reconcile } from './metrics.mjs'

test('nearest rank and fairness include idle replicas',()=>{
  assert.deepEqual(summary([2,1,5,4]),{n:4,avg:3,p50:2,p95:5,p99:5,max:5})
  assert.equal(fairness([10,10]),1)
  assert.equal(fairness([10,0]),.5)
})
test('stop progression at the first failed latency, error or resource gate',()=>{
  const trial={latency:{p95:350,p99:900},unexpectedRate:.01,workers:[{memoryFraction:.6,cpuFraction:.4}],ms:2000}
  assert.deepEqual(stop(trial),[])
  assert.deepEqual(stop({...trial,unexpectedRate:.011}),['errors'])
  assert.deepEqual(stop({...trial,workers:[{memoryFraction:.91,cpuFraction:.98}]}),['memory','cpu'])
  assert.deepEqual(stop({...trial,latency:{p95:351,p99:910}}),['p95','p99'])
})
test('per-event invariants and duplicate effects cannot cancel each other out',()=>{
  const a={capacity:10,seats:8,confirmed:2,records:3,cancelled:1}
  assert.equal(reconcile([a],3,1).discrepancies,0)
  assert.equal(reconcile([{...a,seats:7},{...a,seats:9}],6,2).discrepancies,2)
  assert.equal(reconcile([a],2,1).extraPurchases,1)
  assert.equal(reconcile([a],3,0).extraCancellations,1)
})

test('a benchmark cannot start while the gateway routes to stale or missing workers',async()=>{
  const {discovered}=await import('./metrics.mjs')
  assert.equal(discovered(['a','b'],['a','a']),false)
  assert.equal(discovered(['a','b'],['a','old']),false)
  assert.equal(discovered(['a','b'],['a','b','old']),false)
  assert.equal(discovered(['a','b'],['a','b','a']),true)
})
