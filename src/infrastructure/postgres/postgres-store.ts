import type { ReadWindow } from '../../shared/read-window.ts'
import type { Pool, PoolClient } from 'pg'
import type { Event } from '../../events/event.ts'
import type { EventMutation, TransactionalEventRepository } from '../../events/transactional-event-repository.ts'
import type { EventFilter, EventRepository } from '../../events/event-repository.ts'
import type { Booking } from '../../bookings/booking.ts'
import type { BookingRepository } from '../../bookings/booking-repository.ts'
import type { BookingTransaction, TransactionalBookingRepository } from '../../bookings/transactional-booking-repository.ts'
import { EngineError } from '../../shared/engine-error.ts'
import { inTransaction } from './transaction.ts'

type AsyncRepository<T> = {
  [K in keyof T]: T[K] extends (...args: infer Args) => infer Result
    ? (...args: Args) => Promise<Result>
    : never
}

type User = Readonly<{ id: string; email: string }>
type EventRow = Omit<Event, 'startsAt' | 'price' | 'seats' | 'imageUrl' | 'imageUpload' | 'hasImageFile'> & {
  has_image_file: boolean; image_url: string | null; starts_at: Date; price: string; seats: string
}
type BookingRow = {
  id: string; event_id: string; user_id: string; tickets: string
  total_price: string; booked_at: Date; status: Booking['status']
}

const eventColumns = 'id, code, name, venue, category, starts_at, price, seats, image_url, image_file IS NOT NULL AS has_image_file'
const bookingColumns = 'id, event_id, user_id, tickets, total_price, booked_at, status'

function safeInteger(value: string): number {
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) throw new RangeError('PostgreSQL integer exceeds the supported range')
  return parsed
}

function eventFromRow(row: EventRow): Event {
  return Object.freeze({
    id: row.id, code: row.code, name: row.name, venue: row.venue, category: row.category,
    ...(row.image_url ? { imageUrl: row.image_url } : {}),
    ...(row.has_image_file ? { hasImageFile: true } : {}),
    startsAt: row.starts_at.getTime(), price: safeInteger(row.price), seats: safeInteger(row.seats),
  })
}

function bookingFromRow(row: BookingRow): Booking {
  return Object.freeze({
    id: row.id, eventId: row.event_id, userId: row.user_id, tickets: safeInteger(row.tickets),
    totalPrice: safeInteger(row.total_price), bookedAt: row.booked_at.getTime(), status: row.status,
  })
}

async function countConfirmed(db: Pool | PoolClient, id: string): Promise<number> {
  const { rows } = await db.query<{ tickets: string }>(
    "SELECT COALESCE(sum(tickets), 0) AS tickets FROM bookings WHERE event_id = $1 AND status = 'confirmed'", [id],
  )
  return safeInteger(rows[0].tickets)
}

async function hasConfirmedBookings(client: PoolClient, id: string): Promise<boolean> {
  const { rows } = await client.query<{ present: boolean }>(`SELECT EXISTS (
    SELECT 1 FROM bookings WHERE event_id = $1 AND status = 'confirmed'
  ) AS present`, [id])
  return rows[0].present
}

async function archiveEvent(client: PoolClient, id: string): Promise<void> {
  await client.query('UPDATE events SET deleted_at = CURRENT_TIMESTAMP WHERE id = $1', [id])
}

export class PostgresStore implements AsyncRepository<EventRepository & BookingRepository>, TransactionalBookingRepository, TransactionalEventRepository {
  private readonly pool: Pool

  constructor(pool: Pool) {
    this.pool = pool
  }

  async createUser(user: User): Promise<void> {
    await this.pool.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, user.email])
  }

  async findUser(id: string): Promise<User | undefined> {
    const { rows } = await this.pool.query<User>('SELECT id, email FROM users WHERE id = $1', [id])
    return rows[0] && Object.freeze(rows[0])
  }

  async all(): Promise<Event[]> {
    const { rows } = await this.pool.query<EventRow>(`SELECT ${eventColumns} FROM events WHERE deleted_at IS NULL ORDER BY starts_at, id`)
    return rows.map(eventFromRow)
  }

  async findEvent(id: string): Promise<Event | undefined> {
    const { rows } = await this.pool.query<EventRow>(`SELECT ${eventColumns} FROM events WHERE id = $1 AND deleted_at IS NULL`, [id])
    return rows[0] && eventFromRow(rows[0])
  }

  async findEventImage(id: string): Promise<Buffer | undefined> {
    const { rows } = await this.pool.query<{ image_file: Buffer }>(
      'SELECT image_file FROM events WHERE id = $1 AND deleted_at IS NULL AND image_file IS NOT NULL', [id],
    )
    return rows[0]?.image_file
  }

  save(event: Event): Promise<void> {
    return writeEvent(this.pool, event, true)
  }

  createEvent(event: Event): Promise<void> {
    return writeEvent(this.pool, event, false)
  }

  withEventMutation<T>(operation: (transaction: EventMutation) => Promise<T>): Promise<T> {
    return inTransaction(this.pool, client => operation({
      lockEvent: id => lockEvent(client, id),
      hasConfirmedBookings: id => hasConfirmedBookings(client, id),
      confirmedTickets: id => countConfirmed(client, id),
      save: event => writeEvent(client, event, true),
      archive: id => archiveEvent(client, id),
    }))
  }

  async upcomingEvents(now: number, filter: EventFilter, window?: ReadWindow): Promise<Event[]> {
    const { rows } = await this.pool.query<EventRow>(`SELECT ${eventColumns} FROM events
      WHERE deleted_at IS NULL AND starts_at > $1
        AND ($2::text IS NULL OR strpos(lower(name), lower($2)) > 0)
        AND ($3::text IS NULL OR strpos(lower(venue), lower($3)) > 0)
        AND ($4::text IS NULL OR lower(category) = lower($4))
        AND ($5::timestamptz IS NULL OR starts_at >= $5)
        AND ($6::timestamptz IS NULL OR starts_at <= $6)
        AND ($7::bigint IS NULL OR price >= $7)
        AND ($8::bigint IS NULL OR price <= $8)
      ORDER BY starts_at, id LIMIT $9 OFFSET $10`, [
      new Date(now), filter.name, filter.venue, filter.category,
      filter.from === undefined ? null : new Date(filter.from),
      filter.to === undefined ? null : new Date(filter.to),
      filter.minPrice, filter.maxPrice, window?.limit, window?.offset,
    ])
    return rows.map(eventFromRow)
  }

  async remove(id: string): Promise<void> {
    await inTransaction(this.pool, async client => {
      const locked = await client.query('SELECT id FROM events WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])
      if (!locked.rowCount) return
      if (await hasConfirmedBookings(client, id)) {
        throw new EngineError('EVENT_HAS_BOOKINGS', 'Event has confirmed bookings')
      }
      await archiveEvent(client, id)
    })
  }

  confirmedTickets(id: string): Promise<number> {
    return countConfirmed(this.pool, id)
  }

  async bookingHistory(id: string, window: ReadWindow) {
    const { rows } = await this.pool.query<BookingRow & {
      event_name: string; event_start: Date; archived: boolean; image_url: string | null; has_image_file: boolean
    }>(`SELECT b.*, e.name AS event_name, e.starts_at AS event_start, e.deleted_at IS NOT NULL AS archived,
      e.image_url, e.image_file IS NOT NULL AS has_image_file
      FROM bookings b JOIN events e ON e.id = b.event_id WHERE b.user_id = $1
      ORDER BY b.booked_at, b.id LIMIT $2 OFFSET $3`, [id, window.limit, window.offset])
    return rows.map(row => ({
      ...bookingFromRow(row),
      event: {
        name: row.event_name, startsAt: row.event_start.toISOString(), archived: row.archived,
        ...(!row.archived && row.image_url ? { imageUrl: row.image_url } : {}),
        ...(!row.archived && row.has_image_file ? { hasImageFile: true } : {}),
      },
    }))
  }

  async bookingsFor(id: string, window?: ReadWindow): Promise<Booking[]> {
    const { rows } = await this.pool.query<BookingRow>(
      `SELECT ${bookingColumns} FROM bookings WHERE user_id = $1 ORDER BY booked_at, id LIMIT $2 OFFSET $3`, [id, window?.limit, window?.offset],
    )
    return rows.map(bookingFromRow)
  }

  async findBooking(id: string): Promise<Booking | undefined> {
    return readBooking(this.pool, id)
  }

  withBookingTransaction<T>(operation: (transaction: BookingTransaction) => Promise<T>): Promise<T> {
    return inTransaction(this.pool, client => operation({
      findBooking: id => readBooking(client, id),
      lockBooking: id => readBooking(client, id, true),
      lockEvent: id => lockEvent(client, id),
      persist: (event, booking) => writeBooking(client, event, booking),
    }))
  }

  async commitBooking(event: Event, booking: Booking): Promise<void> {
    if (event.id !== booking.eventId) throw new EngineError('INVALID_INPUT', 'Booking event does not match')
    await inTransaction(this.pool, async client => {
      const current = await lockEvent(client, event.id)
      if (!current) throw new EngineError('EVENT_NOT_FOUND', 'Unknown event')
      const delta = booking.status === 'confirmed' ? -booking.tickets : booking.tickets
      if (current.seats + delta !== event.seats) {
        throw new EngineError('STALE_INVENTORY', 'Event availability has changed')
      }
      await writeBooking(client, event, booking)
    })
  }
}

async function readBooking(db: Pool | PoolClient, id: string, lock = false): Promise<Booking | undefined> {
  const { rows } = await db.query<BookingRow>(
    `SELECT ${bookingColumns} FROM bookings WHERE id = $1` + (lock ? ' FOR UPDATE' : ''), [id],
  )
  return rows[0] && bookingFromRow(rows[0])
}

async function lockEvent(client: PoolClient, id: string): Promise<Event | undefined> {
  const { rows } = await client.query<EventRow>(
    `SELECT ${eventColumns} FROM events WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id],
  )
  return rows[0] && eventFromRow(rows[0])
}

async function writeBooking(client: PoolClient, event: Event, booking: Booking): Promise<void> {
  await client.query('UPDATE events SET seats = $2 WHERE id = $1', [event.id, event.seats])
  if (booking.status === 'confirmed') {
    try {
      await client.query(`INSERT INTO bookings (id, event_id, user_id, tickets, total_price, booked_at, status)
        VALUES ($1, $2, $3, $4, $5, $6, 'confirmed')`,
      [booking.id, booking.eventId, booking.userId, booking.tickets, booking.totalPrice, new Date(booking.bookedAt)])
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'constraint' in error &&
          error.constraint === 'bookings_pkey') {
        throw new EngineError('DUPLICATE_ID', 'Booking ID already exists')
      }
      throw error
    }
  } else {
    const cancelled = await client.query(`UPDATE bookings SET status = 'cancelled'
      WHERE id = $1 AND event_id = $2 AND user_id = $3 AND tickets = $4 AND status = 'confirmed'`,
    [booking.id, booking.eventId, booking.userId, booking.tickets])
    if (!cancelled.rowCount) throw new EngineError('BOOKING_CANCELLED', 'Booking is not cancellable')
  }
}

async function writeEvent(db: Pool | PoolClient, event: Event, update: boolean): Promise<void> {
  try {
    const result = await db.query(`INSERT INTO events
      (id, code, code_key, name, venue, category, starts_at, price, seats, image_url, image_file)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      ${update ? `ON CONFLICT (id) DO UPDATE SET code = excluded.code, code_key = excluded.code_key,
        name = excluded.name, venue = excluded.venue, category = excluded.category,
        starts_at = excluded.starts_at, price = excluded.price, seats = excluded.seats, image_url = excluded.image_url,
        image_file = CASE WHEN $12::boolean THEN excluded.image_file ELSE events.image_file END
      WHERE events.deleted_at IS NULL` : ''}`,
    [event.id, event.code, event.code.trim().toLowerCase(), event.name, event.venue, event.category,
      new Date(event.startsAt), event.price, event.seats, event.imageUrl ?? null, event.imageUpload ?? null,
      ...(update ? [event.imageUpload !== undefined] : [])])
    if (result.rowCount === 0) throw new EngineError('EVENT_NOT_FOUND', 'Event was deleted')
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'constraint' in error &&
        error.constraint === 'events_active_code_key') {
      throw new EngineError('DUPLICATE_EVENT_CODE', 'Duplicate code')
    }
    if (typeof error === 'object' && error !== null && 'constraint' in error &&
        error.constraint === 'events_pkey') throw new EngineError('DUPLICATE_ID', 'Event ID already exists')
    throw error
  }
}
