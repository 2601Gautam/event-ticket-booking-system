import type { ResetStore } from '../../auth/password-recovery.ts'
import type { Pool } from 'pg'
import type { Account, Accounts } from '../../auth/authentication.ts'
import { EngineError } from '../../shared/engine-error.ts'

export function postgresAccounts(pool: Pool): Accounts & ResetStore {
  return {
    async register(id, email, hash) {
      try {
        const { rows } = await pool.query<Account>(
          'INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3) RETURNING id, email, role',
          [id, email, hash],
        )
        return rows[0]
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'constraint' in error &&
            error.constraint === 'users_email_key') {
          throw new EngineError('DUPLICATE_EMAIL', 'An account with that email already exists')
        }
        throw error
      }
    },
    async credentials(email) {
      const { rows } = await pool.query<Account & { passwordHash: string | null; version: number }>(
        'SELECT id, email, role, password_hash AS "passwordHash", session_version AS version FROM users WHERE lower(email) = $1', [email],
      )
      return rows[0]
    },
    async actor(id, version) {
      const { rows } = await pool.query<Account>(
        'SELECT id, email, role FROM users WHERE id = $1 AND password_hash IS NOT NULL AND session_version = $2', [id, version],
      )
      return rows[0]
    },
    async issueCode(email, digest, now, previousBefore) {
      const result = await pool.query(
        `UPDATE users SET reset_digest = $2, reset_sent_at = $3, reset_attempts = 0
         WHERE lower(email) = $1 AND password_hash IS NOT NULL
           AND (reset_sent_at IS NULL OR reset_sent_at <= $4)`,
        [email, digest, now, previousBefore])
      return result.rowCount === 1
    },
    async changePassword(email, digest, hash, validAfter) {
      // PostgreSQL rechecks the predicate after concurrent writes. Only one attempt can consume a code.
      const { rows } = await pool.query<{ changed: boolean }>(
        `UPDATE users SET
           password_hash = CASE WHEN reset_digest = $2 THEN $3 ELSE password_hash END,
           session_version = session_version + CASE WHEN reset_digest = $2 THEN 1 ELSE 0 END,
           reset_attempts = CASE WHEN reset_digest = $2 THEN 0 ELSE reset_attempts + 1 END,
           reset_digest = CASE WHEN reset_digest = $2 THEN NULL ELSE reset_digest END
         WHERE lower(email) = $1 AND password_hash IS NOT NULL AND reset_digest IS NOT NULL
           AND reset_attempts < 5 AND reset_sent_at > $4
         RETURNING reset_digest IS NULL AS changed`,
        [email, digest, hash, validAfter])
      return rows[0]?.changed ?? false
    },
  }
}
