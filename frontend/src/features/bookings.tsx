import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { EventPoster } from '../shared/event-art'
import { useApi } from '../app/session'
import { ambiguous, ApiError, type Booking, type Page } from '../shared/api'
import { date, money } from '../shared/format'
import { Dialog, Empty, ErrorNotice, Loading } from '../shared/ui'

export default function Bookings() {
  const call = useApi(),
    cache = useQueryClient()
  const list = useInfiniteQuery({
    queryKey: ['bookings'],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      call<Page<Booking>>('/bookings/me?include=event&limit=20&offset=' + pageParam, { signal }),
    getNextPageParam: (p) => p.page.nextOffset ?? undefined,
  })
  const [selected, setSelected] = useState<Booking | null>(null),
    [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null),
    [notice, setNotice] = useState('')
  const lock = useRef(false)
  const rows = list.data?.pages.flatMap((page) => page.data) ?? []
  async function cancel() {
    if (!selected || lock.current) return
    lock.current = true
    setPending(true)
    setError(null)
    try {
      await call('/bookings/' + selected.id + '/cancel', { method: 'POST' })
      setSelected(null)
      setNotice('Booking cancelled. Tickets returned to availability.')
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'BOOKING_CANCELLED') {
        setSelected(null)
        setNotice('This booking was already cancelled.')
      } else if (ambiguous(failure)) {
        setSelected(null)
        setNotice('Cancellation status is unknown. Check the updated booking below.')
      } else setError(failure)
    } finally {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['bookings'] }),
        cache.invalidateQueries({ queryKey: ['event'] }),
        cache.invalidateQueries({ queryKey: ['events'] }),
      ])
      lock.current = false
      setPending(false)
    }
  }
  return (
    <>
      <div className="page-head">
        <div>
          <h1>My bookings</h1>
          <p>Review confirmed tickets, booking references, and cancellations.</p>
        </div>
      </div>
      {notice && (
        <p className="notice" role="status">
          <span>{notice}</span>
        </p>
      )}
      {list.isPending && <Loading />}
      {list.isError && (
        <>
          <ErrorNotice error={list.error} />
          <button className="button" onClick={() => void list.refetch()}>
            Try again
          </button>
        </>
      )}
      {list.isSuccess && !rows.length && (
        <Empty title="You haven’t booked any tickets">
          <p className="muted">Your reservations and ticket references will appear here after checkout.</p>
          <Link className="button primary" to="/events">
            Explore events
          </Link>
        </Empty>
      )}
      <ul className="ruled">
        {rows.map((booking,index) => (
          <li key={booking.id} className={index===0?'booking-row featured-booking':'booking-row'}>
            <EventPoster id={booking.eventId} event={booking.event} featured={index===0}/>
            <div>
              <h2>{booking.event?.name ?? 'Event ' + booking.eventId}</h2>
              <p className="booking-date">{booking.event && date(booking.event.startsAt)}</p>
              <p className="muted">
                {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'} · {money(booking.totalPrice)} · Booked{' '}
                {date(booking.bookedAt)}
              </p>
              <p className="reference">
                Reference <code>{booking.id}</code>
              </p>
            </div>
            <div>
              <p className={booking.status === 'confirmed' ? 'success status' : 'status'}>{booking.status}</p>
              {booking.status === 'confirmed' &&
                booking.event &&
                !booking.event.archived &&
                Date.parse(booking.event.startsAt) > Date.now() && (
                  <button
                    className="button"
                    onClick={() => {
                      setError(null)
                      setSelected(booking)
                    }}
                  >
                    Cancel booking
                  </button>
                )}
            </div>
          </li>
        ))}
      </ul>
      {list.hasNextPage && (
        <button className="button" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          Load more
        </button>
      )}
      {selected && (
        <Dialog
          title="Cancel this booking?"
          close={() => {
            if (!pending) setSelected(null)
          }}
        >
          <p className="muted">
            {selected.event?.name} · {selected.tickets} {selected.tickets === 1 ? 'ticket' : 'tickets'}
          </p>
          {error != null && <ErrorNotice error={error} />}
          <div className="actions">
            <button className="button" disabled={pending} onClick={() => setSelected(null)}>
              Keep booking
            </button>
            <button className="button primary" disabled={pending} onClick={() => void cancel()}>
              {pending ? 'Cancelling…' : 'Cancel booking'}
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
