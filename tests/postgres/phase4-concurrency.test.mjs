import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import request from 'supertest'
import { adminUrl, isolatedDatabase, migrate } from './database.mjs'
import { PostgresStore } from '../../src/infrastructure/postgres/postgres-store.ts'
import { inTransaction } from '../../src/infrastructure/postgres/transaction.ts'
import { TransactionalEvents } from '../../src/events/transactional-events.ts'
import { TransactionalBookings } from '../../src/bookings/transactional-bookings.ts'
import { createAuthenticatedApi } from '../../src/http/authenticated-api.ts'
import { accessTokens } from '../../src/auth/access-tokens.ts'
import { passwords } from '../../src/auth/passwords.ts'

const clock = () => Date.UTC(2030, 0, 1)
const uid = index => '50000000-0000-4000-8000-' + String(index + 1).padStart(12, '0')
const key = Buffer.alloc(32, 42)
const hash = () => passwords.hash('isolated fixture passphrase')

async function fixture(t, users = 100) {
  let peer
  t.after(() => peer?.end())
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  peer = new pg.Pool({ connectionString: pool.options.connectionString, max: 10, connectionTimeoutMillis: 5000 })
  const ids = Array.from({ length: users }, (_, index) => uid(index))
  await pool.query(`INSERT INTO users (id,email,password_hash)
    SELECT id,id::text || '@example.test',$2 FROM unnest($1::uuid[]) AS id`, [ids, await hash()])
  const stores = [new PostgresStore(pool), new PostgresStore(peer)]
  const events = stores.map(store => new TransactionalEvents(store, clock))
  const actor = (index, instance = index % 2) => new TransactionalBookings(stores[instance], uid(index), clock)
  const apis = [pool, peer].map(connection => request(createAuthenticatedApi(connection, { signingKey: key, clock })))
  const create = (seats, price = 1200) => events[0].create({
    code: randomUUID(), name: 'Concurrent event', venue: 'Test hall', category: 'Music',
    startsAt: clock() + 60000, price, seats,
  })
  const state = async (event, capacity) => {
    const available = (await stores[0].findEvent(event.id)).seats
    const confirmed = await stores[0].confirmedTickets(event.id)
    assert.ok(available >= 0)
    assert.equal(available + confirmed, capacity)
    return { available, confirmed }
  }
  return { pool, peer, stores, events, actor, apis, create, state }
}

const options = { skip: !adminUrl, timeout: 30000 }

test('100 distinct JWT actors share 10 seats across two API instances', options, async t => {
  const { actor, apis, create, state } = await fixture(t)
  const event = await create(10)
  const tokens = await Promise.all(Array.from({ length:100 }, (_,i) => accessTokens(key, clock).issue(uid(i))))
  const results = await Promise.all(tokens.map(async ({accessToken}, i) => {
    const then = performance.now()
    const response = await apis[i%2].post('/api/events/' + event.id + '/book').auth(accessToken,{type:'bearer'}).send({tickets:1})
    return { status: response.status, code: response.body.error?.code, booking: response.body.data, ms: performance.now()-then }
  }))
  const successful = results.filter(r=>r.status===201)
  const rejected = results.filter(r=>r.status===409&&r.code==='INSUFFICIENT_SEATS')
  assert.equal(successful.length,10)
  assert.equal(new Set(successful.map(r=>r.booking.userId)).size,10)
  assert.equal(rejected.length,90)
  assert.deepEqual(await state(event,10),{available:0,confirmed:10})
  const first = successful[0].booking
  const other = first.userId===uid(0)?1:0
  await assert.rejects(actor(other).cancel(first.id),{code:'BOOKING_FORBIDDEN'})
  assert.deepEqual(await state(event,10),{available:0,confirmed:10})
  const latency = results.map(r=>r.ms).sort((a,b)=>a-b)
  t.diagnostic(JSON.stringify({attempts:100,confirmed:10,rejected:90,p95Ms:latency[94],p99Ms:latency[98]}))
})

test('mixed quantities and independent event rows conserve inventory', options, async t => {
  const { actor, create, state, pool } = await fixture(t, 24)
  const left=await create(19), right=await create(18)
  const results=await Promise.allSettled(Array.from({length:24},(_,i)=>actor(i).book(i%2?right.id:left.id,1+i%4)))
  for(const result of results) {
    if(result.status==='rejected') assert.equal(result.reason.code,'INSUFFICIENT_SEATS')
    else assert.ok(result.value.tickets>=1 && result.value.tickets<=4)
  }
  const holds = [await state(left,19),await state(right,18)]
  assert.ok(holds.every(x=>x.confirmed>0))
  assert.equal(holds.reduce((n,x)=>n+x.confirmed,0),results.reduce((n,r)=>n+(r.value?.tickets??0),0))

  const blocked=await create(2), free=await create(2)
  const locker=await pool.connect()
  try {
    await locker.query('BEGIN')
    await locker.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[blocked.id])
    const pending=actor(0,1).book(blocked.id,1)
    const freeBooking=await actor(1,1).book(free.id,1)
    assert.equal(freeBooking.eventId,free.id)
    await locker.query('ROLLBACK')
    await pending
  } finally {
    await locker.query('ROLLBACK')
    locker.release()
  }
  await state(blocked,2); await state(free,2)
})

test('duplicate cancellation and simultaneous purchase restore inventory only once', options, async t=>{
  const {actor,create,state,stores}=await fixture(t,3)
  const event=await create(2)
  const first=await actor(0).book(event.id,1)
  const outcomes=await Promise.allSettled([actor(0,0).cancel(first.id),actor(0,1).cancel(first.id),actor(1).book(event.id,1)])
  assert.equal(outcomes.filter(r=>r.value?.status==='cancelled').length,1)
  assert.equal(outcomes.filter(r=>r.reason?.code==='BOOKING_CANCELLED').length,1)
  assert.equal(outcomes.filter(r=>r.value?.status==='confirmed').length,1)
  assert.equal((await stores[0].findBooking(first.id)).status,'cancelled')
  assert.deepEqual(await state(event,2),{available:1,confirmed:1})
})

test('booking shares the event lock with seat addition, edits, pricing and deletion', options, async t=>{
  const {actor,events,stores,create,state}=await fixture(t,3)
  const event=await create(5,100)
  const [booking]=await Promise.all([
    actor(0).book(event.id,2),
    events[1].addSeats(event.id,3),
    events[1].update(event.id,{name:'Edited',price:300}),
  ])
  assert.deepEqual(await state(event,8),{available:6,confirmed:2})
  assert.ok([200,600].includes(booking.totalPrice))
  assert.equal((await stores[0].findEvent(event.id)).name,'Edited')
  assert.equal((await stores[0].findBooking(booking.id)).totalPrice,booking.totalPrice)
  const next=await actor(1).book(event.id,1)
  assert.equal(next.totalPrice,300)

  const doomed=await create(1)
  const [book,remove]=await Promise.allSettled([actor(0).book(doomed.id,1),events[1].delete(doomed.id)])
  if(book.status==='fulfilled'){
    assert.equal(remove.reason?.code,'EVENT_HAS_BOOKINGS')
    assert.deepEqual(await state(doomed,1),{available:0,confirmed:1})
  }else{
    assert.equal(book.reason.code,'EVENT_NOT_FOUND')
    assert.equal(remove.status,'fulfilled')
    assert.equal(await stores[0].findEvent(doomed.id),undefined)
    assert.equal(await stores[0].confirmedTickets(doomed.id),0)
  }
})

test('PostgreSQL chooses one deadlock victim and rolls back the victim write', options, async t=>{
  const {pool,peer,create,stores}=await fixture(t,2)
  const left=await create(2), right=await create(2)
  const both=Promise.withResolvers()
  let locked=0
  const mutate=(connection,first,second)=>inTransaction(connection,async client=>{
    await client.query('UPDATE events SET seats=seats+1 WHERE id=$1',[first.id])
    if(++locked===2) both.resolve()
    await both.promise
    await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE',[second.id])
  })
  const outcomes=await Promise.allSettled([mutate(pool,left,right),mutate(peer,right,left)])
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(outcomes.find(r=>r.status==='rejected').reason.code,'40P01')
  const inventory=await Promise.all([left,right].map(e=>stores[0].findEvent(e.id)))
  assert.deepEqual(inventory.map(e=>e.seats).sort(),[2,3])
})

test('a deadlock victim returns a sanitized 503 and releases the rolled-back booking', options, async t => {
  const { pool, apis, create, state } = await fixture(t, 1)
  const event = await create(2)
  const { accessToken } = await accessTokens(key, clock).issue(uid(0))
  await pool.query(`CREATE FUNCTION abort_booking() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE SQLSTATE '40P01' USING MESSAGE = 'private deadlock diagnostic'; END;
    $$;
    CREATE TRIGGER abort_booking BEFORE INSERT ON bookings
      FOR EACH ROW EXECUTE FUNCTION abort_booking()`)
  const book = () => apis[0].post('/api/events/' + event.id + '/book')
    .auth(accessToken, { type: 'bearer' }).send({ tickets: 1 })
  const failed = await book()
  assert.deepEqual(await state(event, 2), { available: 2, confirmed: 0 })
  assert.equal((await pool.query('SELECT count(*)::int AS total FROM bookings')).rows[0].total, 0)
  assert.equal(failed.status, 503)
  assert.deepEqual(failed.body, { error: { code: 'DATABASE_BUSY', message: 'Database temporarily busy' } })
  await pool.query('DROP TRIGGER abort_booking ON bookings')
  await book().expect(201)
  assert.deepEqual(await state(event, 2), { available: 1, confirmed: 1 })
})
