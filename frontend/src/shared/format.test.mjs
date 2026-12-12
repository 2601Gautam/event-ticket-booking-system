import test from 'node:test'
import assert from 'node:assert/strict'
import { minorUnits, quantity, safeReturn, searchQuery } from './format.ts'

test('money parses without binary rounding or unsafe amounts', () => {
  assert.equal(minorUnits('12.34'),1234)
  assert.equal(minorUnits('0.01'),1)
  for (const invalid of ['1.001','-1','', '1e2','90071992547409.92']) assert.throws(() => minorUnits(invalid))
})
test('quantity is a positive safe integer within availability', () => {
  assert.equal(quantity('2',2),2)
  for (const invalid of ['0','1.5','3','1e0']) assert.throws(() => quantity(invalid,2))
})
test('internal navigation and filter encoding preserve safe semantics', () => {
  assert.equal(safeReturn('//other.test'),'/events')
  assert.equal(safeReturn('/events/abc'),'/events/abc')
  assert.equal(new URLSearchParams(searchQuery({name:'J & J',minPrice:'12.34'})).get('minPrice'),'1234')
  assert.throws(() => searchQuery({minPrice:'5',maxPrice:'2'}))
})
