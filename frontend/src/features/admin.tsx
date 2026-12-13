import { useRef, useState, type FormEvent } from 'react'
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, Check, Plus } from 'lucide-react'
import { useApi } from '../app/session'
import { ambiguous, eventImageContentType, type EventRecord, type Page } from '../shared/api'
import { date, eventStart, localEventFields, minorUnits, money, quantity } from '../shared/format'
import { imageLink } from '../shared/event-art'
import { EventImageField, type ImageSelection } from './event-image-field'
import { Dialog, Empty, ErrorNotice, Field, Loading, MissingPage } from '../shared/ui'

export default function Admin() {
  return (
    <Routes>
      <Route index element={<Catalog />} />
      <Route path="new" element={<Editor />} />
      <Route path=":id/edit" element={<Editor />} />
      <Route path="*" element={<MissingPage admin />} />
    </Routes>
  )
}

function Catalog() {
  const [filter, setFilter] = useState('')
  const call = useApi()
  const results = useInfiniteQuery({
    queryKey: ['admin-events', filter],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      call<Page<EventRecord>>(
        '/events' + (filter ? '/search' : '') + '?limit=20&offset=' + pageParam + (filter ? '&name=' + encodeURIComponent(filter) : ''),
        { signal }
      ),
    getNextPageParam: (p) => p.page.nextOffset ?? undefined,
  })
  const rows = results.data?.pages.flatMap((p) => p.data) ?? []
  return (
    <>
      <div className="section-head">
        <div>
          <h1 className="admin-title">Manage events</h1>
          <p className="muted">Create events, adjust ticket pricing, and manage seat inventory.</p>
        </div>
        <Link className="button primary" to="new">
          <Plus size={17} aria-hidden /> New event
        </Link>
      </div>
      <form
        className="admin-search"
        onSubmit={(e) => {
          e.preventDefault()
          setFilter(String(new FormData(e.currentTarget).get('name')).trim())
        }}
      >
        <Field label="Event name">
          <input name="name" placeholder="Find an event" />
        </Field>
        <button className="button">Search</button>
      </form>
      {results.isPending && <Loading />}
      {results.isError && (
        <>
          <ErrorNotice error={results.error} />
          <button className="button" onClick={() => void results.refetch()}>
            Try again
          </button>
        </>
      )}
      {results.isSuccess && !rows.length && <Empty title={filter ? 'No matching events' : 'No upcoming events'} />}
      {rows.length > 0 && (
        <>
          <div className="table-card">
            <table className="catalog-table">
              <thead>
                <tr>
                  {['Event', 'Date', 'Venue', 'Price', 'Seats', 'Actions'].map((k) => (
                    <th scope="col" key={k}>
                      {k}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((event) => (
                  <tr key={event.id}>
                    <th scope="row">
                      {event.name}
                      <small>
                        {event.code} · {event.category}
                      </small>
                    </th>
                    <td>{date(event.startsAt)}</td>
                    <td>{event.venue}</td>
                    <td>{money(event.price)}</td>
                    <td>{event.seats}</td>
                    <td>
                      <Link to={event.id + '/edit'} aria-label={'Manage ' + event.name}>
                        Manage <ArrowUpRight size={15} aria-hidden />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="catalog-mobile ruled">
            {rows.map((event) => (
              <li key={event.id}>
                <h2>{event.name}</h2>
                <p className="muted">
                  {event.code} · {event.venue}
                </p>
                <p>{date(event.startsAt)}</p>
                <p>
                  {money(event.price)} · {event.seats} seats
                </p>
                <Link to={event.id + '/edit'}>Manage {event.name}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {results.hasNextPage && (
        <button disabled={results.isFetchingNextPage} className="button" onClick={() => void results.fetchNextPage()}>
          Load more
        </button>
      )}
    </>
  )
}

function Editor() {
  const { id } = useParams(),
    call = useApi()
  const result = useQuery({
    queryKey: ['event', id],
    enabled: !!id,
    queryFn: ({ signal }) => call<{ data: EventRecord }>('/events/' + encodeURIComponent(id!), { signal }),
  })
  return (
    <>
      <Link className="back" to="/admin/events">
        <ArrowLeft size={16} aria-hidden /> Manage events
      </Link>
      <div className="page-head">
        <div>
          <h1 className="admin-title">{id ? 'Edit event' : 'New event'}</h1>
        </div>
      </div>
      {id && result.isPending ? (
        <Loading />
      ) : id && !result.data ? (
        <ErrorNotice error={result.error} />
      ) : (
        <EventForm key={id ?? 'new'} event={id ? result.data?.data : undefined} />
      )}
    </>
  )
}

function EventForm({ event }: { event?: EventRecord }) {
  const call = useApi(),
    cache = useQueryClient(),
    nav = useNavigate()
  const [action, setAction] = useState<'seats' | 'archive' | null>(null)
  const [error, setError] = useState<unknown>(null),
    [dialogError, setDialogError] = useState<unknown>(null)
  const [notice, setNotice] = useState(''),
    [pending, setPending] = useState(false),
    [uncertain, setUncertain] = useState(false)
  const [image, setImage] = useState<ImageSelection>({ mode: 'keep' })
  const [preparingImage, setPreparingImage] = useState(false)
  const lock = useRef(false)
  async function refresh() {
    await Promise.all(
      ['admin-events', 'events', 'event', 'bookings', 'event-image'].map((key) => cache.invalidateQueries({ queryKey: [key] }))
    )
  }
  async function run(operation: () => Promise<void>, report: (error: unknown) => void) {
    if (lock.current || uncertain) return
    lock.current = true
    setPending(true)
    report(null)
    try {
      await operation()
    } catch (failure) {
      if (ambiguous(failure)) {
        setUncertain(true)
        setAction(null)
        report(new Error('The result is unknown. Check the catalog before repeating this action.'))
        setError(new Error('The result is unknown. Check the catalog before repeating this action.'))
        await refresh()
      } else report(failure)
    } finally {
      setPending(false)
      lock.current = false
    }
  }
  function save(form: FormEvent<HTMLFormElement>) {
    form.preventDefault()
    if (preparingImage) return
    const input = new FormData(form.currentTarget)
    void run(async () => {
      const value = (name: string) => String(input.get(name) ?? '').trim()
      const startsAt = eventStart(value('eventDate'), value('eventTime'), event?.startsAt)
      const imageUrl = image.mode === 'link' ? image.url.trim() : ''
      if (imageUrl && !imageLink(imageUrl)) throw new Error('Enter an HTTPS image URL.')
      const artwork =
        image.mode === 'file' ? { imageUpload: image.base64 } : image.mode === 'link' ? { imageUrl: imageUrl || null } : {}
      const body = {
        ...artwork,
        code: value('code'),
        name: value('name'),
        venue: value('venue'),
        category: value('category'),
        startsAt,
        price: minorUnits(value('price')),
        ...(!event ? { seats: minorSeats(value('seats')) } : {}),
      }
      await call('/events' + (event ? '/' + event.id : ''), {
        method: event ? 'PUT' : 'POST',
        body,
        ...(image.mode === 'file' ? { contentType: eventImageContentType } : {}),
      })
      await refresh()
      nav('/admin/events')
    }, setError)
  }
  function minorSeats(raw: string) {
    return raw === '0' ? 0 : quantity(raw)
  }
  const schedule = event ? localEventFields(event.startsAt) : undefined
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <>
      <form className="form editor" onSubmit={save}>
        <p className="muted form-guide">All fields are required except the event image.</p>
        <fieldset className="editor-group">
          <legend>Event details</legend>
          <div className="fields">
            {(['name', 'code', 'venue', 'category'] as const).map((key) => (
              <Field
                key={key}
                label={{ name: 'Event name', code: 'Event code', venue: 'Venue', category: 'Category' }[key]}
              >
                <input name={key} maxLength={200} required defaultValue={event?.[key]} />
              </Field>
            ))}
          </div>
        </fieldset>
        <fieldset className="editor-group">
          <legend>Schedule</legend>
          <div className="fields">
            <Field label="Event date">
              <input name="eventDate" type="date" required defaultValue={schedule?.day} aria-describedby="time-hint" />
            </Field>
            <Field label="Start time">
              <input
                name="eventTime"
                type="time"
                step={event ? 1 : 60}
                required
                defaultValue={schedule?.time}
                aria-describedby="time-hint"
              />
            </Field>
          </div>
          <p id="time-hint" className="muted">
            Date and time use this device’s timezone ({timezone}).
          </p>
        </fieldset>
        <fieldset className="editor-group">
          <legend>Tickets</legend>
          <div className="fields">
            <Field label="Ticket price">
              <input
                name="price"
                inputMode="decimal"
                placeholder="0.00"
                required
                defaultValue={event ? (event.price / 100).toFixed(2) : undefined}
              />
            </Field>
            {!event && (
              <Field label="Initial seats">
                <input name="seats" type="number" min="0" step="1" placeholder="0" required />
              </Field>
            )}
          </div>
        </fieldset>
        {error != null && <ErrorNotice error={error} />}
        <EventImageField
          event={event}
          selection={image}
          onChange={setImage}
          onBusy={setPreparingImage}
          disabled={pending || uncertain}
        />
        <div className="actions">
          <Link className="button" to="/admin/events">
            Back to catalog
          </Link>
          <button className="button primary" disabled={pending || uncertain || preparingImage}>
            {pending ? 'Please wait…' : 'Save event'}
          </button>
        </div>
      </form>
      {event && (
        <section className="admin-inventory">
          <h2>Inventory</h2>
          <p className="muted">{event.seats} seats available</p>
          {notice && (
            <p className="notice success" role="status">
              <Check size={17} aria-hidden />
              <span>{notice}</span>
            </p>
          )}
          <div className="actions">
            <button
              className="button"
              disabled={pending || uncertain}
              onClick={() => {
                setDialogError(null)
                setAction('seats')
              }}
            >
              Add seats
            </button>
            <button
              className="button caution"
              disabled={pending || uncertain}
              onClick={() => {
                setDialogError(null)
                setAction('archive')
              }}
            >
              Archive event
            </button>
          </div>
        </section>
      )}
      {event && action && (
        <Dialog
          title={action === 'seats' ? 'Add seats' : 'Archive event?'}
          close={() => {
            if (!pending) setAction(null)
          }}
        >
          <p className="muted">{event.name}</p>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              const fields = new FormData(e.currentTarget)
              void run(async () => {
                if (action === 'seats') {
                  await call('/events/' + event.id + '/add-seats', {
                    method: 'POST',
                    body: { seats: quantity(String(fields.get('seats'))) },
                  })
                  setNotice('Seats added.')
                } else {
                  await call('/events/' + event.id, { method: 'DELETE' })
                }
                setAction(null)
                if (action === 'archive') {
                  // The editor still observes the deleted event until navigation commits.
                  for (const key of ['event', 'event-image']) {
                    await cache.invalidateQueries({ queryKey: [key, event.id], refetchType: 'none' })
                  }
                  await Promise.all(['admin-events', 'events', 'bookings'].map((key) => cache.invalidateQueries({ queryKey: [key] })))
                  nav('/admin/events')
                } else await refresh()
              }, setDialogError)
            }}
          >
            {action === 'seats' ? (
              <Field label="Seats to add">
                <input name="seats" type="number" min="1" step="1" required />
              </Field>
            ) : (
              <p>The event will leave the active catalog.</p>
            )}
            {dialogError != null && <ErrorNotice error={dialogError} />}
            <div className="actions">
              <button type="button" className="button" disabled={pending} onClick={() => setAction(null)}>
                Go back
              </button>
              <button className="button primary" disabled={pending}>
                {pending ? 'Please wait…' : action === 'seats' ? 'Add seats' : 'Archive event'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
}
