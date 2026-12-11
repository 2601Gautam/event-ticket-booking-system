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
export interface Store {
  all(): Event[]
  save(event: Event): void
  remove(id:string): void
}
export class MemoryStore implements Store {
  private records = new Map<string,Event>()
  all() { return [...this.records.values()] }
  save(event:Event) {
    if (this.all().some(other => other.id !== event.id && other.code.toLowerCase() === event.code.toLowerCase()))
      throw new Error('Duplicate code')
    this.records.set(event.id,Object.freeze({...event}))
  }
  remove(id:string) { this.records.delete(id) }
}
export class Events {
  private store: Store
  private clock: () => number
  constructor(store:Store, clock = Date.now) {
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
    const event = this.store.all().find(event => event.id === id)
    if (!event) throw new Error('Unknown event')
    return event
  }
  update(id:string, changes:Partial<Omit<Details,'seats'>>) {
    const current = this.find(id)
    return this.save({...current,...changes,id,seats:current.seats})
  }
  delete(id:string) { this.store.remove(this.find(id).id) }
  addSeats(id:string, count:number) {
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('Invalid seats')
    const current = this.find(id)
    return this.save({...current,seats:current.seats+count})
  }
  upcoming() {
    const now = this.clock()
    return this.store.all().filter(event => event.startsAt > now)
  }
  search(filter: {name?:string, venue?:string, category?:string, from?:number, to?:number, minPrice?:number, maxPrice?:number} = {}) {
    return this.upcoming().filter(event =>
      event.name.toLowerCase().includes(filter.name?.toLowerCase() ?? '') &&
      event.venue.toLowerCase().includes(filter.venue?.toLowerCase() ?? '') &&
      (filter.category === undefined || event.category.toLowerCase() === filter.category.toLowerCase()) &&
      event.startsAt >= (filter.from ?? -Infinity) && event.startsAt <= (filter.to ?? Infinity) &&
      event.price >= (filter.minPrice ?? 0) && event.price <= (filter.maxPrice ?? Infinity))
  }
}
