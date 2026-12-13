export const minimumPasswordLength = 8

export function passwordChecks(value: string) {
  return {
    remaining: Math.max(0, minimumPasswordLength - Array.from(value.trim()).length),
    uppercase: /\p{Lu}/u.test(value),
    special: /[\p{P}\p{S}]/u.test(value),
  }
}

const predictable = [
  'password', 'p@ssword', 'p@ssw0rd', 'passw0rd', 'letmein', 'iloveyou', 'welcome',
  'administrator', 'changeme', 'qwerty', 'qwertyuiop', 'qwertyuiopasdfghjkl',
  'houselist', 'eventticketbooking', 'correcthorsebatterystaple',
]
const sequences = ['abcdefghijklmnopqrstuvwxyz', '0123456789'.repeat(26), 'qwertyuiopasdfghjklzxcvbnm']

// Only compare simplified copies. Never modify the secret passed to Argon2.
export function newPasswordIssue(value: string, email: string): string {
  if (new TextEncoder().encode(value).length > 256)
    return 'Password is over the 256-byte limit. Shorten it or use fewer multibyte characters.'
  if (value.includes('\0')) return 'Remove the null character from your password.'
  const { remaining, uppercase, special } = passwordChecks(value)
  if (remaining > 0)
    return `Add ${remaining} more character${remaining === 1 ? '' : 's'} to reach ${minimumPasswordLength}. Outer spaces don’t count.`

  if (!uppercase) return 'Add an uppercase letter.'
  if (!special) return 'Add a special character, such as !, @ or #.'

  const candidate = value.trim().normalize('NFKC').toLowerCase()
  const address = email.trim().toLowerCase()
  const username = address.split('@')[0]
  const base = candidate.replace(/[\d\p{P}\p{S}\s]+$/u, '')
  if (address.includes('@') && (candidate === address || base === address ||
      (username.length >= 3 && (base === username || candidate === username))))
    return 'Avoid a password based on your email address.'

  const compact = candidate.replace(/\s/g, '')
  const stem = base.replace(/[\s._-]/g, '')
  const sequenceCandidate = compact.replace(/[\p{P}\p{S}]+$/u, '')
  const reversed = [...sequenceCandidate].reverse().join('')
  if (predictable.includes(stem) || /^(.+?)\1+$/su.test(compact) ||
      /^(.+?)\1+$/su.test(stem) || new Set(compact).size < 4 ||
      (sequenceCandidate.length >= 6 && sequences.some(sequence =>
        sequence.includes(sequenceCandidate) || sequence.includes(reversed))))
    return 'This password is too predictable. Try several unrelated words.'
  return ''
}
