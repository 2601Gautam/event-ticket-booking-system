export function minorUnits(raw: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw.trim())
  if (!match) throw new Error('Enter an amount with up to two decimal places.')
  const amount = Number(match[1] + (match[2] ?? '').padEnd(2,'0'))
  if (!Number.isSafeInteger(amount)) throw new Error('That amount is too large.')
  return amount
}

export function quantity(raw: string, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > max)
    throw new Error('Enter a whole number within the available quantity.')
  return value
}

export function safeReturn(path: unknown) {
  return typeof path === 'string' && /^\/(events|bookings|admin\/events)(?:[/?]|$)/.test(path) &&
    !/[\\\u0000-\u001f]/.test(path) ? path : '/events'
}

export const money = (value: number) => new Intl.NumberFormat('en-IN', {
  style:'currency', currency: import.meta.env?.VITE_CURRENCY || 'INR',
}).format(value / 100)

export const date = (value: string) => new Intl.DateTimeFormat(undefined, {
  dateStyle:'medium',timeStyle:'short',
}).format(new Date(value)) + ' local time'

export type Filters = Partial<Record<'name'|'venue'|'category'|'from'|'to'|'minPrice'|'maxPrice',string>>

export function searchQuery(filters: Filters) {
  const result = new URLSearchParams()
  for (const [key,raw] of Object.entries(filters)) {
    const value = raw.trim()
    if (!value) continue
    if (key==='minPrice'||key==='maxPrice') result.set(key,String(minorUnits(value)))
    else if (key==='from'||key==='to') result.set(key,new Date(value+(key==='from'?'T00:00:00.000':'T23:59:59.999')).toISOString())
    else result.set(key,value)
  }
  if (result.has('from')&&result.has('to')&&result.get('from')!>result.get('to')!) throw new Error('End date must follow the start date.')
  if (result.has('minPrice')&&result.has('maxPrice')&&Number(result.get('minPrice'))>Number(result.get('maxPrice'))) throw new Error('Maximum price must be at least the minimum.')
  return result.toString()
}

export function localEventFields(value: string) {
  const instant = new Date(value)
  const pad = (part: number) => String(part).padStart(2, '0')
  return {
    day: instant.getFullYear() + '-' + pad(instant.getMonth() + 1) + '-' + pad(instant.getDate()),
    time: [instant.getHours(), instant.getMinutes(), instant.getSeconds()].map(pad).join(':'),
  }
}

export function eventStart(day: string, time: string, original?: string) {
  if (!day || !time) throw new Error('Choose an event date and time.')
  const seconds = time.length === 5 ? time + ':00' : time
  const initial = original ? localEventFields(original) : undefined
  if (initial?.day === day && initial.time === seconds) return original!
  const instant = new Date(day + 'T' + seconds)
  if (!Number.isFinite(instant.getTime())) throw new Error('Choose a valid event date and time.')
  const local = localEventFields(instant.toISOString())
  if (local.day !== day || local.time !== seconds) throw new Error('Choose a valid date and time in your timezone.')
  return instant.toISOString()
}
