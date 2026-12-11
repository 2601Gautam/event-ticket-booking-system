import { randomUUID } from 'node:crypto'
export interface Details {
  code: string
  name: string
  venue: string
  category: string
  startsAt: number
  price: number
  seats: number
}
export type Event = Readonly<Details & {id:string}>
export interface EventStore {
  all(): Event[]
  findEvent(id: string): Event | undefined
  save(event: Event): void
  remove(id:string): void
  confirmedTickets(eventId: string): number
}
export interface EventFilter {
  name?: string
  venue?: string
  category?: string
  from?: number
  to?: number
  minPrice?: number
  maxPrice?: number
}

export class Events {
  private readonly store: EventStore
  private readonly clock: () => number
  constructor(store: EventStore, clock = Date.now) {
    this.store = store
    this.clock = clock
  }
  private save(event:Event) {
    for (const field of ['code','name','venue','category'] as const)
      if (typeof event[field] !== 'string' || !event[field].trim()) throw new Error('Invalid '+field)
    if (!Number.isFinite(new Date(event.startsAt).getTime()) || !Number.isSafeInteger(event.startsAt)) throw new Error('Invalid startsAt')
    for (const field of ['price','seats'] as const)
      if (!Number.isSafeInteger(event[field]) || event[field]<0) throw new Error('Invalid '+field)
    const record = Object.freeze({...event,code:event.code.trim()})
    this.store.save(record)
    return record
  }
  create(details:Details) { return this.save({...details,id:randomUUID()}) }
  private find(id:string) {
    const event = this.store.findEvent(id)
    if (!event) throw new Error('Unknown event')
    return event
  }
  update(id:string, changes:Partial<Omit<Details,'seats'>>) {
    const current = this.find(id)
    return this.save({...current,...changes,id,seats:current.seats})
  }
  delete(id: string) {
    const event = this.find(id)
    if (this.store.confirmedTickets(id) > 0) throw new Error('Event has confirmed bookings')
    this.store.remove(event.id)
  }
  addSeats(id:string, count:number) {
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('Invalid seats')
    const current = this.find(id)
    const seats = current.seats + count
    if (!Number.isSafeInteger(seats + this.store.confirmedTickets(id))) throw new Error('Invalid seats')
    return this.save({ ...current, seats })
  }
  upcoming() {
    const now = this.clock()
    return this.store.all().filter(event => event.startsAt > now)
  }
  search(filter: EventFilter = {}) {
    return this.upcoming().filter(event =>
      event.name.toLowerCase().includes(filter.name?.toLowerCase() ?? '') &&
      event.venue.toLowerCase().includes(filter.venue?.toLowerCase() ?? '') &&
      (filter.category === undefined || event.category.toLowerCase() === filter.category.toLowerCase()) &&
      event.startsAt >= (filter.from ?? -Infinity) && event.startsAt <= (filter.to ?? Infinity) &&
      event.price >= (filter.minPrice ?? 0) && event.price <= (filter.maxPrice ?? Infinity))
  }
}
