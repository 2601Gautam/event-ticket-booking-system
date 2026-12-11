import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { adminUrl } from './database.mjs'
import { apiFixture, eventBody } from './api-fixture.mjs'
import { owner, other } from '../contracts/repository.mjs'

test('booking endpoints enforce actor ownership and preserve price and history', { skip: !adminUrl }, async t => {
  const { api, otherApi } = await apiFixture(t)
  const event = (await api.post('/api/events').send(eventBody).expect(201)).body.data
  const eventPath = '/api/events/' + event.id
  await api.post(eventPath + '/book').send({ tickets: 0.5 }).expect(400)
  await api.post(eventPath + '/book').send({ tickets: 1, userId: other }).expect(400)
  assert.equal((await api.post(eventPath + '/book').send({ tickets: 4 }).expect(409)).body.error.code, 'INSUFFICIENT_SEATS')
  const booking = (await api.post(eventPath + '/book').set('X-User-Id', other)
    .send({ tickets: 2 }).expect(201)).body.data
  assert.equal(booking.userId, owner)
  assert.equal(booking.totalPrice, 2400)
  assert.equal(booking.bookedAt, '2029-01-01T00:00:00.000Z')
  assert.equal(booking.status, 'confirmed')
  assert.equal((await api.get('/api/events').expect(200)).body.data[0].seats, 1)
  await api.put(eventPath).send({ price: 10 }).expect(200)
  assert.equal((await api.delete(eventPath).expect(409)).body.error.code, 'EVENT_HAS_BOOKINGS')
  assert.deepEqual((await api.get('/api/bookings/me').set('X-User-Id', other).expect(200)).body.data, [booking])
  assert.deepEqual((await otherApi.get('/api/bookings/me').set('X-User-Id', owner).expect(200)).body.data, [])
  const cancel = '/api/bookings/' + booking.id + '/cancel'
  assert.equal((await otherApi.post(cancel).set('X-User-Id', owner).expect(403)).body.error.code, 'BOOKING_FORBIDDEN')
  assert.equal((await api.post('/api/bookings/' + randomUUID() + '/cancel').expect(404)).body.error.code, 'BOOKING_NOT_FOUND')
  const cancelled = { ...booking, status: 'cancelled' }
  assert.deepEqual((await api.post(cancel).expect(200)).body.data, cancelled)
  assert.equal((await api.post(cancel).expect(409)).body.error.code, 'BOOKING_CANCELLED')
  assert.equal((await api.get('/api/events').expect(200)).body.data[0].seats, 3)
  await api.delete(eventPath).expect(204)
  assert.deepEqual((await api.get('/api/bookings/me').expect(200)).body.data, [cancelled])
})

test('booking rejects started events and unexpected database errors remain private', { skip: !adminUrl }, async t => {
  const { api, pool, logged } = await apiFixture(t)
  const past = (await api.post('/api/events').send({
    ...eventBody, code: 'PAST', startsAt: '2029-01-01T00:00:00Z',
  }).expect(201)).body.data
  assert.equal((await api.post('/api/events/' + past.id + '/book').send({ tickets: 1 }).expect(409)).body.error.code,
    'EVENT_STARTED')
  const event = (await api.post('/api/events').send(eventBody).expect(201)).body.data
  await pool.query(`CREATE FUNCTION api_fail_booking() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'private database detail'; END;
    $$;
    CREATE TRIGGER api_fail_booking BEFORE INSERT ON bookings FOR EACH ROW EXECUTE FUNCTION api_fail_booking()`)
  const response = await api.post('/api/events/' + event.id + '/book').send({ tickets: 1 }).expect(500)
  assert.deepEqual(response.body, { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } })
  assert.equal(logged.length, 1)
  assert.equal((await api.get('/api/events').expect(200)).body.data[0].seats, 3)
  assert.deepEqual((await api.get('/api/bookings/me').expect(200)).body.data, [])
})
