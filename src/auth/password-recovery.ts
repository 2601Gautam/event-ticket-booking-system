import { createHmac, randomInt } from 'node:crypto'
import type { Credentials, Passwords } from './authentication.ts'
import { requireNewPassword } from './authentication.ts'
import { notify, type AccountMail } from './account-mail.ts'
import { EngineError } from '../shared/engine-error.ts'

export interface ResetStore {
  issueCode(email: string, digest: Buffer, now: Date, previousBefore: Date): Promise<boolean>
  changePassword(email: string, digest: Buffer, hash: string, validAfter: Date): Promise<boolean>
}

const minute = 60_000

export function passwordRecovery(store: ResetStore, passwords: Passwords, signingKey: Uint8Array,
  mail: AccountMail, clock = Date.now) {
  // Domain separation keeps reset codes independent of the JWT signature scheme.
  const key = createHmac('sha256', signingKey).update('house-list/password-reset/v1').digest()
  const digest = (email: string, code: string) =>
    createHmac('sha256', key).update(JSON.stringify([email, code])).digest()

  return {
    async request(email: string) {
      if (!mail.accepts(email)) return
      const now = clock()
      const code = String(randomInt(1_000_000)).padStart(6, '0')
      if (await store.issueCode(email, digest(email, code), new Date(now), new Date(now - minute))) {
        notify(mail, email, { kind: 'reset', code })
      }
    },
    async change(input: Credentials, code: unknown) {
      requireNewPassword(input)
      if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code)) {
        throw new EngineError('INVALID_INPUT', 'Enter the six-digit code.')
      }
      // Hash before the update so an expensive Argon2 operation never holds a database lock.
      const hash = await passwords.hash(input.password)
      const now = clock()
      const changed = mail.accepts(input.email) && await store.changePassword(
        input.email, digest(input.email, code), hash, new Date(now - 10 * minute))
      if (!changed) throw new EngineError('INVALID_INPUT', 'This code is invalid or expired. Request a new code if needed.')
      notify(mail, input.email, { kind: 'changed', at: now })
    },
  }
}
