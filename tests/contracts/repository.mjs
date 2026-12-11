import assert from 'node:assert/strict'

export const owner = '20000000-0000-4000-8000-000000000001'
export const other = '20000000-0000-4000-8000-000000000002'
export const event = Object.freeze({
  id: '10000000-0000-4000-8000-000000000001', code: 'Live', name: 'Show',
  venue: 'Hall', category: 'Music', startsAt: Date.parse('2030-01-01T20:00:00.123Z'),
  price: 4503599627370495, seats: 4,
})
export const purchase = Object.freeze({
  id: '30000000-0000-4000-8000-000000000001', eventId: event.id, userId: owner,
  tickets: 2, totalPrice: 9007199254740990, bookedAt: event.startsAt - 500, status: 'confirmed',
})

export async function repositoryContract(store) {
  assert.deepEqual(await store.all(), [])
  assert.equal(await store.findEvent(event.id), undefined)
  assert.equal(await store.findBooking(purchase.id), undefined)
  await store.save(event)
  await assert.rejects(async () => store.save({ ...event, id: owner, code: 'LIVE' }), { code: 'DUPLICATE_EVENT_CODE' })
  assert.deepEqual(await store.all(), [event])
  const otherEvent = { ...event, id: other, code: 'Other' }
  await store.save(otherEvent)
  await assert.rejects(async () => store.save({ ...otherEvent, code: 'live', seats: 0 }),
    { code: 'DUPLICATE_EVENT_CODE' })
  assert.deepEqual(await store.findEvent(other), otherEvent)
  await store.remove(other)

  await store.commitBooking({ ...event, seats: 2 }, purchase)
  assert.deepEqual(await store.findBooking(purchase.id), purchase)
  assert.equal(await store.confirmedTickets(event.id), 2)
  assert.deepEqual(await store.bookingsFor(owner), [purchase])
  assert.deepEqual(await store.bookingsFor(other), [])
  assert.equal((await store.findEvent(event.id)).seats, 2)

  const updated = { ...event, price: 100 }
  await store.save({ ...updated, seats: 2 })
  const cancelled = { ...purchase, status: 'cancelled' }
  await store.commitBooking(updated, cancelled)
  assert.equal(await store.confirmedTickets(event.id), 0)
  assert.equal((await store.findEvent(event.id)).seats, 4)
  await store.remove(event.id)
  assert.equal(await store.findEvent(event.id), undefined)
  assert.deepEqual(await store.all(), [])
  assert.deepEqual(await store.bookingsFor(owner), [cancelled])
  await store.save({ ...event, id: owner, code: 'LIVE' })
  assert.equal((await store.findEvent(owner)).code, 'LIVE')
}
