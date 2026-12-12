import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { adminUrl, isolatedDatabase, migrate } from './database.mjs'
import { createAuthenticatedApi } from '../../src/http/authenticated-api.ts'
import { accessTokens } from '../../src/auth/access-tokens.ts'
import { passwords } from '../../src/auth/passwords.ts'
import { eventBody } from './api-fixture.mjs'

test('frontend reads verified identity, event details and owner-scoped booking context', {skip: !adminUrl}, async t => {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const clock = () => Date.parse('2029-01-01T00:00:00Z')
  const key = Buffer.alloc(32, 29)
  const id = randomUUID()
  const email = 'frontend-admin@example.test'
  await pool.query("INSERT INTO users(id,email,role,password_hash) VALUES ($1,$2,'ADMIN',$3)",
    [id,email,await passwords.hash('frontend fixture password')])
  const {accessToken} = await accessTokens(key,clock).issue(id)
  const api = request(createAuthenticatedApi(pool,{signingKey:key,clock}))
  const bearer = req => req.auth(accessToken,{type:'bearer'})
  await api.get('/api/auth/me').expect(401)
  assert.deepEqual((await bearer(api.get('/api/auth/me')).expect(200)).body.data,{id,email,role:'ADMIN'})
  const event = (await bearer(api.post('/api/events')).send(eventBody).expect(201)).body.data
  await api.get('/api/events/'+event.id).expect(401)
  assert.deepEqual((await bearer(api.get('/api/events/'+event.id)).expect(200)).body.data,event)
  await bearer(api.post('/api/events/'+event.id+'/book')).send({tickets:1,expectedUnitPrice:1}).expect(409)
  const booking = (await bearer(api.post('/api/events/'+event.id+'/book')).send({tickets:1,expectedUnitPrice:event.price}).expect(201)).body.data
  await bearer(api.post('/api/bookings/'+booking.id+'/cancel')).expect(200)
  await bearer(api.delete('/api/events/'+event.id)).expect(204)
  await bearer(api.get('/api/events/'+event.id)).expect(404)
  const history = (await bearer(api.get('/api/bookings/me?include=event')).expect(200)).body.data
  assert.deepEqual(history[0].event,{name:event.name,startsAt:event.startsAt,archived:true})
  assert.equal(history[0].totalPrice,event.price)
})
