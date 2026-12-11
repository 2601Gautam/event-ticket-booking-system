import test from 'node:test'
import assert from 'node:assert/strict'
import { Events, MemoryStore } from './events.ts'
const now = Date.UTC(2030,0,1)
const draft = {code:'LIVE', name:'Live Music', venue:'Main Hall', category:'Music', startsAt:now+1000, price:250, seats:0}
const setup = () => new Events(new MemoryStore(), () => now)
test('create assigns distinct IDs and rejects duplicate codes', () => {
  const events = setup()
  const a = events.create(draft)
  assert.deepEqual(a,{...draft,id:a.id})
  assert.ok(a.id)
  assert.throws(()=>events.create({...draft,code:' live '}),/Duplicate code/)
  assert.notEqual(events.create({...draft,code:'B'}).id,a.id)
})
test('reject invalid details', () => {
  for(const [key,value] of Object.entries({code:' ',name:'',venue:'',category:'',startsAt:NaN,price:-1,seats:0.5}))
    assert.throws(()=>setup().create({...draft,[key]:value}),new RegExp(key))
})
