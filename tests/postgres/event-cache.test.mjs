import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { adminUrl, isolatedDatabase, migrate } from './database.mjs'
import { passwords } from '../../src/auth/passwords.ts'
import { accessTokens } from '../../src/auth/access-tokens.ts'
import { createAuthenticatedApi } from '../../src/http/authenticated-api.ts'

const clock = () => Date.parse('2029-01-01T00:00:00Z')
const key = Buffer.alloc(32, 117)
const body = { code:'CACHE',name:'Show',venue:'Hall',category:'Music',startsAt:'2030-01-01T00:00:00Z',price:25,seats:1 }

test('two APIs invalidate shared listings after commits and use PostgreSQL during failure and contention', { skip: !adminUrl }, async t => {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const ids = [randomUUID(), randomUUID()]
  await pool.query("INSERT INTO users (id,email,role,password_hash) VALUES ($1,'admin@example.test','ADMIN',$3),($2,'buyer@example.test','USER',$3)", [...ids, await passwords.hash('cache fixture password')])
  const [manager, buyer] = await Promise.all(ids.map(id => accessTokens(key, clock).issue(id)))
  const values = new Map()
  let generation = 0, reads = 0, fills = 0, unavailable = false
  const cache = {
    async read(key) {
      reads++
      if (unavailable) throw new Error('Redis down')
      return { generation: String(generation), value: values.get(key) }
    },
    async write(key, expected, value) {
      if (String(generation) === expected) { values.set(key, value); fills++ }
    },
    async invalidate() {
      if (unavailable) throw new Error('Redis down')
      generation++
    },
  }
  const options = { signingKey:key, clock, catalogCache:{ cache, ttlMs:2000 } }
  const [a,b] = Array.from({length:2}, () => request(createAuthenticatedApi(pool, options)))
  const auth = (req, actor = manager) => req.auth(actor.accessToken, { type:'bearer' })
  const list = async (api = a) => (await auth(api.get('/api/events?limit=12')).expect(200)).body.data
  const seats = async expected => assert.equal((await list(b))[0].seats, expected)

  await a.get('/api/events?limit=12').expect(401)
  assert.equal(reads, 0)
  assert.deepEqual(await list(), [])
  assert.deepEqual(await list(b), [])
  assert.equal(reads, 2)
  assert.equal(fills, 1)
  const { id } = (await auth(a.post('/api/events')).send(body).expect(201)).body.data
  await seats(1)
  await auth(b.put('/api/events/'+id),buyer).send({name:'Forbidden'}).expect(403)
  assert.equal(generation, 1)
  await auth(a.put('/api/events/'+id)).send({name:'New title'}).expect(200)
  assert.equal((await list(b))[0].name, 'New title')
  const purchase = api => auth(api.post('/api/events/'+id+'/book'),buyer).send({tickets:1})
  const purchases = await Promise.all([purchase(a),purchase(b)])
  assert.deepEqual(purchases.map(result=>result.status).sort(), [201,409])
  await seats(0)
  const booking = purchases.find(result=>result.status===201).body.data
  const cancel = api => auth(api.post('/api/bookings/'+booking.id+'/cancel'),buyer)
  const cancellations = await Promise.all([cancel(a),cancel(b)])
  assert.deepEqual(cancellations.map(result=>result.status).sort(), [200,409])
  await seats(1)
  assert.equal(generation, 4)
  unavailable = true
  await auth(a.post('/api/events/'+id+'/add-seats')).send({ seats:2 }).expect(200)
  await seats(3)
  unavailable = false
  // The process that missed invalidation bypasses Redis until old entries expire.
  assert.equal((await list(a))[0].seats, 3)
  await auth(b.delete('/api/events/'+id)).expect(204)
  assert.deepEqual(await list(b), [])
  const result = await pool.query("SELECT seats, (SELECT count(*)::int FROM bookings WHERE event_id=$1 AND status='confirmed') AS confirmed FROM events WHERE id=$1", [id])
  assert.deepEqual(result.rows, [{ seats:'3', confirmed:0 }])
})
