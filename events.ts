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
}
