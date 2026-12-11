import type { Event, Store } from './events.ts'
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

