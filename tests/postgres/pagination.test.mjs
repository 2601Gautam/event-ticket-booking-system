import test from 'node:test'
import assert from 'node:assert/strict'
import { adminUrl } from './database.mjs'
import { apiFixture, eventBody } from './api-fixture.mjs'

test('catalog, filtered search and booking history are bounded and page in stable order', { skip: !adminUrl }, async t => {
  const { api, pool } = await apiFixture(t)
  const event = (await api.post('/api/events').send({ ...eventBody, seats: 4 }).expect(201)).body.data
  await pool.query(`INSERT INTO events (id, code, code_key, name, venue, category, starts_at, price, seats)
    SELECT gen_random_uuid(), 'PAGE' || n, 'page' || n, 'Summer Concert', 'Main Hall', 'Music',
      '2030-09-01T00:00:00Z'::timestamptz, 1200, 0 FROM generate_series(1, 101) AS n`)
  for (let index = 0; index < 3; index++) await api.post('/api/events/' + event.id + '/book').send({ tickets: 1 }).expect(201)

  for (const [path, filter] of [
    ['/api/events', {}],
    ['/api/events/search', { category: 'music' }],
    ['/api/bookings/me', {}],
  ]) {
    const first = (await api.get(path).query({ ...filter, limit: 2 }).expect(200)).body
    const second = (await api.get(path).query({ ...filter, limit: 2, offset: first.page.nextOffset }).expect(200)).body
    assert.equal(first.data.length, 2)
    assert.equal(first.page.nextOffset, 2)
    assert.ok(second.data.length > 0)
    assert.equal(first.data.some(row => second.data.some(other => other.id === row.id)), false)
    if (path.endsWith('/me')) assert.deepEqual(second.page, { nextOffset: null })
  }
  const defaultPage = (await api.get('/api/events').expect(200)).body
  assert.equal(defaultPage.data.length, 100)
  assert.equal(defaultPage.page.nextOffset, 100)
  for (const query of ['limit=0', 'limit=101', 'limit=1.5', 'offset=-1', 'limit=1&limit=2']) {
    await api.get('/api/events?' + query).expect(400)
  }
})
