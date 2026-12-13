import type { AccountMail } from '../auth/account-mail.ts'
import { accountLetter, confirmation } from './email-templates.ts'
import type { BookingReceipt } from '../bookings/transactional-bookings.ts'

function mailbox(value: string) {
  return value.length <= 254 && /^[^\s@,;<>:\x00-\x1f\x7f]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(value)
}

function transport(env: NodeJS.ProcessEnv, request = fetch) {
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

  const accepts = (email: string) => mailbox(email) && (!only || email.toLowerCase() === only)
  const send = async (email: string, letter: ReturnType<typeof confirmation>) => {
    if (!accepts(email)) return
    const response = await request('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', signal: AbortSignal.timeout(3000), redirect: 'error',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: 'House List', email: from },
        to: [{ email }],
        ...letter,
      }),
    })
    await response.body?.cancel()
    if (response.status !== 201) throw Error('Email rejected (' + response.status + ')')
  }
  return { currency, accepts, send }
}

export function bookingEmail(env: NodeJS.ProcessEnv, request = fetch) {
  const mail = transport(env, request)
  if (mail) return (email: string, receipt: BookingReceipt) => mail.send(email, confirmation(receipt, mail.currency))
}

export function accountEmail(env: NodeJS.ProcessEnv, request = fetch): AccountMail | undefined {
  const mail = transport(env, request)
  if (mail) return { accepts: mail.accepts, send: (email, message) => mail.send(email, accountLetter(message)) }
}
