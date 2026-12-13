import type { BookingReceipt } from '../bookings/transactional-bookings.ts'

function mailbox(value: string) {
  return value.length <= 254 && /^[^\s@,;<>:\x00-\x1f\x7f]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(value)
}

function confirmation(receipt: BookingReceipt, currency: string) {
  const line = (value: string) => value.replace(/\s+/g, ' ').trim()
  const amount = String(receipt.totalPrice).padStart(3, '0')
  const start = new Date(receipt.startsAt).toISOString().slice(0, 16).replace('T', ' ')
  return [
    'Your booking is confirmed.', '',
    line(receipt.name), line(receipt.venue), start + ' UTC', '',
    'Tickets: ' + receipt.tickets,
    'Total: ' + currency + ' ' + amount.slice(0, -2) + '.' + amount.slice(-2),
    'Booking reference: ' + receipt.reference, '',
    'Open My Bookings in House List to review your tickets or cancel before the event starts.',
  ].join('\n')
}

export function bookingEmail(env: NodeJS.ProcessEnv, request = fetch) {
  const enabled = env.BOOKING_EMAIL_ENABLED
  if (enabled === undefined || enabled === 'false') return
  if (enabled !== 'true') throw Error('Invalid BOOKING_EMAIL_ENABLED')

  const key = env.BREVO_API_KEY
  const from = env.BOOKING_EMAIL_FROM?.trim()
  const currency = env.BOOKING_EMAIL_CURRENCY ?? 'INR'
  const only = env.BOOKING_EMAIL_TEST_RECIPIENT?.trim().toLowerCase()
  if (!key || /\s/.test(key)) throw Error('Invalid BREVO_API_KEY')
  if (!from || !mailbox(from)) throw Error('Invalid BOOKING_EMAIL_FROM')
  if (!/^[A-Z]{3}$/.test(currency)) throw Error('Invalid BOOKING_EMAIL_CURRENCY')
  if (only && !mailbox(only)) throw Error('Invalid BOOKING_EMAIL_TEST_RECIPIENT')
  if (!only && env.APP_ENV !== 'production') throw Error('BOOKING_EMAIL_TEST_RECIPIENT required outside production')

  return async (email: string, receipt: BookingReceipt) => {
    if (!mailbox(email) || (only && email.toLowerCase() !== only)) return
    const response = await request('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', signal: AbortSignal.timeout(3000), redirect: 'error',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'House List', email: from },
        to: [{ email }],
        subject: 'House List | Booking confirmed',
        textContent: confirmation(receipt, currency),
      }),
    })
    await response.body?.cancel()
    if (response.status !== 201) throw Error('Booking email rejected (' + response.status + ')')
  }
}
