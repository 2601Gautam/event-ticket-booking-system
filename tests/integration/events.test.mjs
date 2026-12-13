import test from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStore } from '../../src/infrastructure/memory-store.ts'
import { Events } from '../../src/events/event-service.ts'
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
test('edit details atomically and preserve identity',()=>{
  const e=setup(), a=e.create(draft), b=e.create({...draft,code:'B'})
  assert.throws(()=>e.update(a.id,{code:b.code}),/Duplicate code/)
  assert.throws(()=>e.update(a.id,{price:-1}),/price/)
  assert.deepEqual(e.update(a.id,{name:'Tour'}),{...a,name:'Tour'})
})
test('delete releases code and rejects missing events',()=>{
  const e=setup(), a=e.create(draft)
  e.delete(a.id)
  assert.throws(()=>e.delete(a.id),/Unknown event/)
  assert.notEqual(e.create(draft).id,a.id)
})
test('seat additions require positive whole numbers',()=>{
  const e=setup(), a=e.create(draft)
  for(const n of [0,-1,0.5]) assert.throws(()=>e.addSeats(a.id,n),/seats/)
  assert.equal(e.addSeats(a.id,5).seats,5)
})
test('upcoming excludes the start instant and includes sold-out events',()=>{
  const e=setup(), a=e.create(draft)
  e.create({...draft,code:'B',startsAt:now})
  assert.deepEqual(e.upcoming(),[a])
})
test('combine text, category, inclusive date and price filters',()=>{
  const e=setup(), a=e.create(draft)
  const filter={name:'MUS',venue:'hall',category:'music',from:a.startsAt,to:a.startsAt,minPrice:250,maxPrice:250}
  assert.deepEqual(e.search(filter),[a])
  for(const [key,value] of Object.entries({name:'film',venue:'park',category:'sport',from:a.startsAt+1,to:now,minPrice:251,maxPrice:249}))
    assert.deepEqual(e.search({...filter,[key]:value}),[])
})
