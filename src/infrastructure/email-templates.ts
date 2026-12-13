import type { AccountMessage } from '../auth/account-mail.ts'
import type { BookingReceipt } from '../bookings/transactional-bookings.ts'

const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

function date(at: number) {
  const instant = new Date(at)
  const day = instant.toLocaleDateString('en-GB', { timeZone: 'UTC', dateStyle: 'full' })
  return day + ' · ' + instant.toISOString().slice(11, 16) + ' UTC'
}

type Letter = {
  title: string
  intro: string
  note: string
  event?: string
  code?: string
  details?: [string, string][]
}

// Inline styles and presentation tables keep the reading order intact in email clients.
function letter({ title, intro, note, event, code, details = [] }: Letter) {
  const textContent = [
    'House List', title, '', intro, event, code,
    ...details.map(([label, value]) => label + ': ' + value), '', note,
  ].filter(line => line !== undefined).join('\n')
  const rows = details.map(([label, value]) => `
    <tr>
      <td style="white-space:nowrap;overflow-wrap:normal;padding:13px 12px 13px 0;border-top:1px solid #d9d7ca;color:#535c54;vertical-align:top;font-size:14px">${escapeHtml(label)}</td>
      <td style="padding:13px 0;border-top:1px solid #d9d7ca;text-align:right;font-weight:bold;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(value).replace(/ · (\d\d:\d\d UTC)$/, '<br><span style="white-space:nowrap">$1</span>')}</td>
    </tr>`).join('')
  const htmlContent = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#ecebe4;color:#192d27;font:16px/1.5 Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;table-layout:fixed;text-align:left;background:#fffaf0;border-radius:14px">
  <tr><td style="padding:24px 6% 30px;background:#0c594d;color:#fffaf0;border-radius:14px 14px 0 0">
    <div style="font-size:18px;font-weight:bold;letter-spacing:-.4px"><span style="display:inline-block;background:#fffaf0;color:#0c594d;border-radius:7px;letter-spacing:-2px;padding:4px 9px 4px 7px;margin-right:8px">HL</span> House List</div>
    <h1 style="margin:30px 0 0;font:normal 34px/1.13 Georgia,serif;letter-spacing:-.8px">${escapeHtml(title)}</h1>
  </td></tr>
  <tr><td style="padding:26px 6%;overflow-wrap:anywhere">
    <p style="margin:0">${escapeHtml(intro)}</p>
    ${event ? `<h2 style="margin:12px 0 0;font-size:26px;line-height:1.2;letter-spacing:-.6px;word-break:break-word">${escapeHtml(event)}</h2>` : ''}
    ${code ? `<div style="margin:20px 0 0;text-align:center;padding:14px 0;background:#e5eee6;color:#0c493d;font-size:32px;letter-spacing:6px;font-weight:bold">${escapeHtml(code)}</div>` : ''}
    ${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;font-size:15px">${rows}</table>` : ''}
  </td></tr>
  <tr><td style="border-top:2px dashed #cecabc;padding:20px 6% 24px;font-size:14px;color:#47564f">${escapeHtml(note)}</td></tr>
</table></td></tr></table></body></html>`
  return { subject: 'House List | ' + title, textContent, htmlContent }
}

export function confirmation(receipt: BookingReceipt, currency: string) {
  const line = (value: string) => value.replace(/\s+/g, ' ').trim()
  const amount = String(receipt.totalPrice).padStart(3, '0')
  return letter({
    title: 'Booking confirmed',
    intro: receipt.tickets === 1 ? 'Your seat is reserved for' : 'Your seats are reserved for',
    event: line(receipt.name),
    details: [
      ['When', date(receipt.startsAt)], ['Venue', line(receipt.venue)], ['Tickets', String(receipt.tickets)],
      ['Total', currency + ' ' + amount.slice(0, -2) + '.' + amount.slice(-2)],
      ['Reference', receipt.reference],
    ],
    note: 'Open My Bookings in House List to review your tickets or cancel before the event starts.',
  })
}

export function accountLetter(message: AccountMessage) {
  switch (message.kind) {
    case 'welcome': return letter({
      title: 'Welcome to House List',
      intro: 'Your account is ready. Sign in to explore upcoming events and reserve your seats.',
      note: 'You can find your tickets and manage cancellations in My Bookings.',
    })
    case 'login': return letter({
      title: 'New sign-in',
      intro: 'Someone signed in to your House List account.',
      details: [['When', date(message.at)]],
      note: 'If this was you, no action is needed. Otherwise, open House List and use Forgot password to secure your account.',
    })
    case 'reset': return letter({
      title: 'Reset your password',
      intro: 'Enter this code in House List within 10 minutes. Only the newest code works.',
      code: message.code,
      note: 'Never share this code. If you didn’t request it, ignore this email. Your password hasn’t changed.',
    })
    case 'changed': return letter({
      title: 'Password changed',
      intro: 'Your House List password has changed. Previous sessions have been signed out.',
      details: [['When', date(message.at)]],
      note: 'If you didn’t make this change, secure your email account and reset your House List password immediately.',
    })
  }
}
