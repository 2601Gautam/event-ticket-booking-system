import { useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CalendarDays, Check, MapPin } from 'lucide-react'
import { useBookingAlert } from '../shared/booking-alert'
import { useApi } from '../app/session'
import { ambiguous, type Booking, type EventRecord } from '../shared/api'
import { date, money, quantity } from '../shared/format'
import { EventPoster } from '../shared/event-art'
import { ErrorNotice, Field, Loading } from '../shared/ui'

export default function Detail() {
  const { id } = useParams()
  const call = useApi(),
    cache = useQueryClient()
  const query = useQuery({
    queryKey: ['event', id],
    queryFn: ({ signal }) => call<{ data: EventRecord }>('/events/' + encodeURIComponent(id!), { signal }),
  })
  const [raw, setRaw] = useState('1'),
    [pending, setPending] = useState(false)
  const [booking, setBooking] = useState<Booking | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [unknown, setUnknown] = useState(false)
  const alert = useBookingAlert()
  const lock = useRef(false)
  if (query.isPending)
    return (
      <>
        <h1>Event details</h1>
        <Loading />
      </>
    )
  if (!query.data)
    return (
      <section className="route-message">
        <h1>Event unavailable</h1>
        <ErrorNotice error={query.error} />
        <Link className="button primary" to="/events">
          Explore events
        </Link>
      </section>
    )
  const event = query.data.data
  const started = new Date(event.startsAt).getTime() <= Date.now()
  const total = event.price * Number(raw)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (lock.current || unknown || booking) return
    lock.current = true
    setPending(true)
    setError(null)
    try {
      const tickets = quantity(raw, event.seats)
      const result = await call<{ data: Booking }>('/events/' + event.id + '/book', {
        method: 'POST',
        idempotencyKey: crypto.randomUUID(),
        body: { tickets, expectedUnitPrice: event.price },
      })
      setBooking(result.data)
      void alert.notify(result.data)
    } catch (failure) {
      setError(failure)
      if (ambiguous(failure)) setUnknown(true)
    } finally {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['event', id] }),
        cache.invalidateQueries({ queryKey: ['events'] }),
        cache.invalidateQueries({ queryKey: ['bookings'] }),
      ])
      setPending(false)
      lock.current = false
    }
  }
  return (
    <>
      <Link className="back" to="/events">
        <ArrowLeft size={16} aria-hidden /> Upcoming events
      </Link>
      <div className="detail">
        <div className="event-brief">
          <div>
            <span className="tag accent">{event.category}</span>
          </div>
          <h1>{event.name}</h1>
          <div className="event-brief-meta">
            <span className="icon-line">
              <CalendarDays size={16} aria-hidden />
              {date(event.startsAt)}
            </span>
            <span className="icon-line">
              <MapPin size={16} aria-hidden />
              {event.venue}
            </span>
          </div>
          <EventPoster id={event.id} event={event} featured/>
        </div>
        <section className="purchase" aria-label="Ticket booking">
          {booking ? (
            <div role="status">
              <p className="success icon-line">
                <Check size={16} strokeWidth={2.3} aria-hidden />
                Booking confirmed
              </p>
              {alert.unavailable && <p className="muted">Browser notification unavailable. Your tickets are saved.</p>}
              <h2>Your tickets</h2>
              <p>
                {booking.tickets} × ticket · {money(booking.totalPrice)}
              </p>
              <p className="reference">
                Reference <code>{booking.id}</code>
              </p>
              <Link className="button primary" to="/bookings">
                My bookings
              </Link>
            </div>
          ) : unknown ? (
            <>
              <h2>Booking status unknown</h2>
              <p className="muted">Check My bookings before trying again.</p>
              <Link className="button primary" to="/bookings">
                My bookings
              </Link>
            </>
          ) : (
            <>
              <h2>Tickets</h2>
              <p className={!started && event.seats > 0 ? 'success' : 'muted'}>
                {started ? 'Event has started' : event.seats === 0 ? 'Sold out' : event.seats + ' tickets available'}
              </p>
              {(started || event.seats === 0) && (
                <button className="button primary" disabled>
                  Book tickets
                </button>
              )}
              {!started && event.seats > 0 && (
                <form className="form" onSubmit={submit}>
                  <Field label="Ticket quantity">
                    <input
                      type="number"
                      min="1"
                      max={event.seats}
                      value={raw}
                      required
                      onChange={(e) => setRaw(e.target.value)}
                    />
                  </Field>
                  <dl className="totals">
                    <div>
                      <dt>Price per ticket</dt>
                      <dd>{money(event.price)}</dd>
                    </div>
                    <div>
                      <dt>Total</dt>
                      <dd>{Number.isSafeInteger(total) && total >= 0 ? money(total) : '—'}</dd>
                    </div>
                  </dl>
                  {alert.supported && (
                    <div>
                      <label className="booking-alert">
                        <input type="checkbox" checked={alert.enabled} disabled={pending}
                          onChange={e=>alert.optIn(e.currentTarget.checked)} />
                        Notify me on this device when booked
                      </label>
                      {alert.unavailable && <small role="status">Notifications unavailable. You can still book here.</small>}
                    </div>
                  )}
                  <button className="button primary" disabled={pending}>
                    {pending ? 'Booking…' : 'Book tickets'}
                  </button>
                </form>
              )}
              {error != null && <ErrorNotice error={error} />}
            </>
          )}
        </section>
      </div>
    </>
  )
}
