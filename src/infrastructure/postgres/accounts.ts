import type { Pool } from 'pg'
import type { Account, Accounts } from '../../auth/authentication.ts'
import { EngineError } from '../../shared/engine-error.ts'

export function postgresAccounts(pool: Pool): Accounts {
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
      const { rows } = await pool.query<Account & { passwordHash: string | null }>(
        'SELECT id, email, role, password_hash AS "passwordHash" FROM users WHERE lower(email) = $1', [email],
      )
      return rows[0]
    },
    async actor(id) {
      const { rows } = await pool.query<Account>(
        'SELECT id, email, role FROM users WHERE id = $1 AND password_hash IS NOT NULL', [id],
      )
      return rows[0]
    },
  }
}
