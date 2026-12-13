import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import request from 'supertest'
import { stagingTargets } from '../src/infrastructure/postgres/staging-target.ts'
import { createPool } from '../src/infrastructure/postgres/pool.ts'
import { createAuthenticatedApi } from '../src/http/authenticated-api.ts'

const targets = stagingTargets(process.env)
const connection = url => createPool({ DATABASE_URL: url, PG_CONNECTION_MODE: 'transaction-pooler', PG_POOL_MAX: '2' })
const direct = connection(targets.direct)
const configured = connection(targets.pooled)
const suffix = randomBytes(10).toString('hex')
const role = 'ticket_smoke_' + suffix
const password = randomBytes(36).toString('base64url') + 'A!'
const operatorEmail = 'admin-' + suffix + '@example.test'
const email = 'buyer-' + suffix + '@example.test'
const other = 'other-' + suffix + '@example.test'
const emails = [operatorEmail, email, other]
const code = 'SMOKE-' + suffix
const event = { code, name: 'Synthetic Staging Event', venue: 'Test Hall', category: 'Music',
  startsAt: new Date(Date.now() + 86400000).toISOString(), price: 300, seats: 3 }
let runtime
let createdRole = false
let wroteRows = false
let step = 'staging connection checks'

function command(file, args, extra = {}) {
  execFileSync(process.execPath, [file, ...args], {
    env: { ...process.env, DATABASE_URL: targets.pooled, DIRECT_URL: targets.direct, ...extra },
    stdio: 'ignore', timeout: 60000,
  })
}

async function capabilities(pool) {
  const { rows: [row] } = await pool.query(`SELECT current_database() AS db, current_user AS actor,
    has_schema_privilege('public', 'CREATE') AS ddl,
    (SELECT rolcreaterole FROM pg_roles WHERE rolname = current_user) AS can_create_role`)
  return row
}

try {
  const [admin, configuredRuntime] = await Promise.all([capabilities(direct), capabilities(configured)])
  assert.equal(admin.db, configuredRuntime.db)
  assert.equal(admin.ddl, true)
  assert.equal(admin.can_create_role, true)
  console.log('Staging direct and pooled connections passed; configured roles shared:', admin.actor === configuredRuntime.actor)

  step = 'Prisma migration deploy'
  const prisma = createRequire(import.meta.url).resolve('prisma/build/index.js')
  command(prisma, ['migrate', 'deploy'])
  const { rows: history } = await direct.query(`SELECT migration_name FROM public._prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`)
  assert.deepEqual(history.map(row => row.migration_name), ['20261211000100_initial', '20261211000200_auth',
    '20261212000100_event_image', '20261212000200_event_image_file', '20261213000100_password_recovery'])

  step = 'schema verification'
  const { rows: constraints } = await direct.query(`SELECT conname, convalidated, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE conrelid IN ('public.users'::regclass, 'public.events'::regclass, 'public.bookings'::regclass)`)
  const definitions = new Map(constraints.filter(row => row.convalidated).map(row => [row.conname, row.definition]))
  for (const key of ['users_pkey','events_pkey','bookings_pkey','users_email_check','events_code_check',
    'events_code_key_check','events_name_check','events_venue_check','events_category_check','events_starts_at_check',
    'events_seats_check','events_price_check','bookings_tickets_check','bookings_total_price_check',
    'bookings_status_check','bookings_booked_at_check','users_role_check','users_reset_check','users_password_hash_check','event_image_file_size_check']) assert.ok(definitions.has(key))
  assert.match(definitions.get('bookings_user_id_fkey'), /REFERENCES users\(id\) ON DELETE RESTRICT/)
  assert.match(definitions.get('bookings_event_id_fkey'), /REFERENCES events\(id\) ON DELETE RESTRICT/)
  assert.match(definitions.get('users_role_check'), /USER.*ADMIN/)
  assert.match(definitions.get('bookings_status_check'), /confirmed.*cancelled/)
  for (const key of ['events_seats_check','events_price_check','bookings_tickets_check','bookings_total_price_check']) {
    assert.match(definitions.get(key), /9007199254740991/)
  }
  const { rows: columns } = await direct.query(`SELECT table_name, column_name, is_nullable, data_type
    FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('users','events','bookings')`)
  assert.equal(columns.length, 28)
  for (const [name,type] of [['image_url','text'],['image_file','bytea']]) {
    assert.ok(columns.some(c => c.table_name === 'events' && c.column_name === name && c.data_type === type))
  }
  for (const row of columns) {
    assert.equal(row.is_nullable, ['password_hash','deleted_at','image_url','image_file','reset_digest','reset_sent_at'].includes(row.column_name) ? 'YES' : 'NO')
    if (row.column_name.endsWith('_at')) assert.equal(row.data_type, 'timestamp with time zone')
  }
  const { rows: indexes } = await direct.query(`SELECT indexname,indexdef FROM pg_indexes
    WHERE schemaname='public' AND tablename IN ('users','events','bookings')`)
  const byIndex = new Map(indexes.map(row => [row.indexname, row.indexdef]))
  assert.match(byIndex.get('events_active_code_key'), /UNIQUE.*code_key.*deleted_at IS NULL/)
  assert.match(byIndex.get('users_email_key'), /UNIQUE.*lower\(email\)/)
  for (const key of ['events_active_start_idx','bookings_event_idx','bookings_owner_history_idx','bookings_confirmed_event_idx']) {
    assert.ok(byIndex.has(key))
  }
  console.log('Five migrations and expected constraints, relationships, column nullability and indexes verified')

  step = 'temporary runtime permissions'
  await direct.query("CREATE ROLE " + role + " LOGIN PASSWORD '" + password + "'")
  createdRole = true
  await direct.query('GRANT USAGE ON SCHEMA public TO ' + role)
  await direct.query('GRANT SELECT, INSERT (id, email, password_hash), UPDATE (password_hash, session_version, reset_digest, reset_sent_at, reset_attempts) ON public.users TO ' + role)
  await direct.query('GRANT SELECT, INSERT, UPDATE ON public.events, public.bookings TO ' + role)
  const url = new URL(targets.pooled)
  url.username = role
  url.password = password
  runtime = connection(url.href)
  const { rows: [permissions] } = await runtime.query(`SELECT
    has_schema_privilege('public','CREATE') AS ddl,
    has_table_privilege('public.users','INSERT') AS full_insert,
    has_column_privilege('public.users','email','INSERT') AS register,
    has_column_privilege('public.users','role','INSERT') AS insert_role,
    has_column_privilege('public.users','role','UPDATE') AS update_role,
    has_column_privilege('public.users','reset_digest','UPDATE') AS reset_code,
    has_table_privilege('public.bookings','INSERT') AS book,
    has_table_privilege('public.bookings','DELETE') AS hard_delete`)
  assert.deepEqual(permissions, { ddl:false, full_insert:false, register:true, insert_role:false, update_role:false, reset_code:true, book:true, hard_delete:false })
  console.log('Temporary pooled runtime permissions verified')

  step = 'synthetic authenticated API smoke'
  wroteRows = true
  command('src/infrastructure/postgres/provision-admin.ts', [], { ADMIN_EMAIL: operatorEmail, ADMIN_PASSWORD: password })
  const api = request(createAuthenticatedApi(runtime, { signingKey: randomBytes(32) }))
  const register = async mail => {
    const response = await api.post('/api/auth/register').send({ email: mail, password }).expect(201)
    assert.equal(response.body.data.role, 'USER')
  }
  await api.post('/api/auth/register').send({ email, password, role:'ADMIN' }).expect(400)
  await register(email)
  await register(other)
  await api.post('/api/auth/register').send({ email, password }).expect(409)
  await api.post('/api/auth/login').send({ email, password: password + 'x' }).expect(401)
  const token = async mail => (await api.post('/api/auth/login').send({ email: mail, password }).expect(200)).body.data.accessToken
  const [buyer, outsider, operator] = await Promise.all([token(email), token(other), token(operatorEmail)])
  const bearer = (req, token) => req.auth(token, { type:'bearer' })
  await api.get('/api/events').expect(401)
  await bearer(api.get('/api/events'), buyer + 'x').expect(401)
  await bearer(api.post('/api/events'), buyer).send(event).expect(403)
  const created = (await bearer(api.post('/api/events'), operator).send(event).expect(201)).body.data
  const path = '/api/events/' + created.id
  await bearer(api.get('/api/events'), buyer).expect(200)
  const found = await bearer(api.get('/api/events/search').query({ name: event.name }), buyer).expect(200)
  assert.ok(found.body.data.some(row => row.id === created.id))
  await bearer(api.put(path), buyer).send({ price: 400 }).expect(403)
  await bearer(api.put(path), operator).send({ price: 400 }).expect(200)
  await bearer(api.post(path + '/add-seats'), buyer).send({ seats: 1 }).expect(403)
  await bearer(api.post(path + '/add-seats'), operator).send({ seats: 1 }).expect(200)
  const booking = (await bearer(api.post(path + '/book'), buyer).send({ tickets: 2 }).expect(201)).body.data
  assert.equal(booking.totalPrice, 800)
  assert.deepEqual((await bearer(api.get('/api/bookings/me'), outsider).expect(200)).body.data, [])
  assert.deepEqual((await bearer(api.get('/api/bookings/me'), buyer).expect(200)).body.data, [booking])
  const cancel = '/api/bookings/' + booking.id + '/cancel'
  await bearer(api.post(cancel), outsider).expect(403)
  await bearer(api.post(cancel), operator).expect(403)
  await bearer(api.delete(path), operator).expect(409)
  assert.equal((await direct.query('SELECT seats FROM events WHERE id=$1', [created.id])).rows[0].seats, '2')
  await bearer(api.post(cancel), buyer).expect(200)
  await bearer(api.post(cancel), buyer).expect(409)
  assert.equal((await direct.query('SELECT seats FROM events WHERE id=$1', [created.id])).rows[0].seats, '4')
  await bearer(api.delete(path), buyer).expect(403)
  await bearer(api.delete(path), operator).expect(204)
  assert.equal((await bearer(api.get('/api/bookings/me'), buyer).expect(200)).body.data[0].status, 'cancelled')
  console.log('Registration, login, JWT checks, event management, booking, cancellation, ownership and admin RBAC passed')
} catch (error) {
  const code = /^[A-Z0-9_]{3,32}$/.test(error?.code ?? '') ? error.code : 'unclassified'
  console.error('Staging smoke failed during', step, code)
  process.exitCode = 1
} finally {
  try {
    if (runtime) await runtime.end()
    if (wroteRows) {
      await direct.query(`DELETE FROM bookings WHERE event_id IN (SELECT id FROM events WHERE code=$1)
        AND user_id IN (SELECT id FROM users WHERE email=ANY($2::text[]))`, [code, emails])
      await direct.query('DELETE FROM events WHERE code=$1', [code])
      await direct.query('DELETE FROM users WHERE email=ANY($1::text[])', [emails])
      console.log('Synthetic rows removed')
    }
    if (createdRole) {
      await direct.query('REVOKE SELECT, INSERT (id, email, password_hash) ON public.users FROM ' + role)
      await direct.query('REVOKE SELECT, INSERT, UPDATE ON public.events, public.bookings FROM ' + role)
      await direct.query('REVOKE USAGE ON SCHEMA public FROM ' + role)
      await direct.query('DROP ROLE ' + role)
      console.log('Temporary runtime role removed')
    }
  } catch (error) {
    console.error('Scoped staging cleanup failed', /^[A-Z0-9]{5}$/.test(error?.code ?? '') ? error.code : 'unclassified')
    process.exitCode = 1
  } finally {
    await Promise.all([configured.end(), direct.end()])
  }
}
