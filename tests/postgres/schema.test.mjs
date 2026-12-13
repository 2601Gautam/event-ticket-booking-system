import test from 'node:test'
import assert from 'node:assert/strict'
import { isolatedDatabase, adminUrl } from './database.mjs'
import { migrate } from './database.mjs'

const eventId = '10000000-0000-4000-8000-000000000001'
const userId = '20000000-0000-4000-8000-000000000001'
const bookingId = '30000000-0000-4000-8000-000000000001'

test('migrations are repeatable and enforce PostgreSQL integrity', { skip: !adminUrl }, async t => {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  await migrate(pool)
  const { rows } = await pool.query('SELECT migration_name AS version FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name')
  assert.deepEqual(rows, [{ version: '20261211000100_initial' }, { version: '20261211000200_auth' }, { version: '20261212000100_event_image' }, { version: '20261212000200_event_image_file' }, { version: '20261213000100_password_recovery' }])
  await pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [userId, 'buyer@example.test'])
  await pool.query(`INSERT INTO events
    (id, code, code_key, name, venue, category, starts_at, price, seats)
    VALUES ($1, 'SHOW', 'show', 'Show', 'Hall', 'Music', '2030-01-02T01:30:00+05:30', 9007199254740991, 4)`, [eventId])
  const event = (await pool.query('SELECT starts_at, price FROM events')).rows[0]
  assert.equal(event.starts_at.toISOString(), '2030-01-01T20:00:00.000Z')
  assert.equal(event.price, '9007199254740991')
  await assert.rejects(pool.query('UPDATE events SET seats = -1'), { code: '23514' })
  await assert.rejects(pool.query("UPDATE events SET seats = '1.5'"), { code: '22P02' })
  await assert.rejects(pool.query("UPDATE events SET starts_at = 'infinity'"), { code: '23514' })
  await assert.rejects(pool.query('UPDATE events SET venue = NULL'), { code: '23502' })
  await assert.rejects(pool.query('UPDATE events SET price = 9007199254740992'), { code: '23514' })
  await assert.rejects(pool.query(`INSERT INTO events
    SELECT gen_random_uuid(), code, code_key, name, venue, category, starts_at, price, seats, deleted_at
    FROM events`), { code: '23505' })

  const insert = `INSERT INTO bookings (id, event_id, user_id, tickets, total_price, booked_at, status)
    VALUES ($1, $2, $3, $4, 1200, '2030-01-01T12:00:00Z', $5)`
  await assert.rejects(pool.query(insert, [bookingId, eventId, eventId, 1, 'confirmed']), { code: '23503' })
  await assert.rejects(pool.query(insert, [bookingId, userId, userId, 1, 'confirmed']),
    { constraint: 'bookings_event_id_fkey' })
  await assert.rejects(pool.query(insert, [bookingId, eventId, userId, 1, null]), { code: '23502' })
  await assert.rejects(pool.query(insert, [bookingId, eventId, userId, 0, 'confirmed']), { code: '23514' })
  await assert.rejects(pool.query(insert, [bookingId, eventId, userId, '1.5', 'confirmed']), { code: '22P02' })
  await assert.rejects(pool.query(insert, [bookingId, eventId, userId, 1, 'pending']), { code: '23514' })
  await pool.query(insert, [bookingId, eventId, userId, 1, 'confirmed'])
  await assert.rejects(pool.query('DELETE FROM events'), { constraint: 'bookings_event_id_fkey' })
  await assert.rejects(pool.query('DELETE FROM users'), { constraint: 'bookings_user_id_fkey' })
})
