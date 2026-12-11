import test from 'node:test'
import assert from 'node:assert/strict'
import { adminUrl } from './database.mjs'
import { apiFixture, eventBody } from './api-fixture.mjs'

test('event REST lifecycle preserves catalog, filters and seat inventory', { skip: !adminUrl }, async t => {
  const { api } = await apiFixture(t)
  const made = await api.post('/api/events').send(eventBody).expect(201)
  const event = made.body.data
  const url = '/api/events/' + event.id
  assert.equal(event.startsAt, '2030-01-01T20:00:00.000Z')
  const other = (await api.post('/api/events').send({
    ...eventBody, code: 'OTHER', name: 'Other Concert', price: 500, seats: 0,
  }).expect(201)).body.data
  await api.post('/api/events').send({ ...eventBody, code: ' live ' }).expect(409)
  await api.post('/api/events').send({ ...eventBody, code: 'PAST', startsAt: '2028-01-01T00:00:00Z' }).expect(201)
  const upcoming = (await api.get('/api/events').expect(200)).body.data
  assert.deepEqual(new Set(upcoming.map(value => value.id)), new Set([event.id, other.id]))
  const matches = await api.get('/api/events/search').query({
    name: '100%', venue: 'hall', category: 'music', from: event.startsAt, to: event.startsAt,
    minPrice: 1200, maxPrice: 1200,
  }).expect(200)
  assert.deepEqual(matches.body.data, [event])
  assert.deepEqual((await api.get('/api/events/search').query({ name: '10_' }).expect(200)).body.data, [])
  assert.equal((await api.put(url).send({ code: 'other' }).expect(409)).body.error.code, 'DUPLICATE_EVENT_CODE')
  assert.equal((await api.put(url).send({ price: 999 }).expect(200)).body.data.seats, 3)
  assert.equal((await api.post(url + '/add-seats').send({ seats: 2 }).expect(200)).body.data.seats, 5)
  await api.delete(url).expect(204)
  await api.delete(url).expect(404)
  assert.deepEqual((await api.get('/api/events').expect(200)).body.data, [other])
})

test('REST rejects malformed input, unsupported media and oversize requests consistently', { skip: !adminUrl }, async t => {
  const { api } = await apiFixture(t)
  const submissions = [
    api.post('/api/events').send({ ...eventBody, startsAt: '2030-02-30T00:00:00Z' }),
    api.post('/api/events').send({ ...eventBody, startsAt: '2030-01-01T00:00:00' }),
    api.post('/api/events').send({ ...eventBody, seats: 0.5 }),
    api.put('/api/events/not-a-uuid').send({ name: 'Bad' }),
    api.get('/api/events/search?minPrice=4&maxPrice=2'),
    api.get('/api/events/search?name=one&name=two'),
    api.get('/api/events/search?typo=1'),
  ]
  for (const request of submissions) assert.equal((await request.expect(400)).body.error.code, 'INVALID_INPUT')
  assert.equal((await api.post('/api/events').type('json').send('{"broken":').expect(400)).body.error.code, 'INVALID_JSON')
  assert.equal((await api.post('/api/events').type('text').send('plain').expect(415)).body.error.code, 'UNSUPPORTED_MEDIA_TYPE')
  assert.equal((await api.post('/api/events').send({ ...eventBody, name: 'x'.repeat(17000) }).expect(413)).body.error.code, 'PAYLOAD_TOO_LARGE')
  assert.equal((await api.get('/missing').expect(404)).body.error.code, 'ROUTE_NOT_FOUND')
  assert.deepEqual((await api.get('/api/events').expect(200)).body.data, [])
})
