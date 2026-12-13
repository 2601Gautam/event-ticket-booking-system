import { randomUUID } from 'node:crypto'
import { credentials, requireNewPassword } from '../../auth/authentication.ts'
import { passwords } from '../../auth/passwords.ts'
import { createPool } from './pool.ts'

async function provision() {
  const input = credentials(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD)
  requireNewPassword(input)
  if (!process.env.DIRECT_URL) throw new Error('DIRECT_URL is required')
  const pool = createPool({ DATABASE_URL: process.env.DIRECT_URL, PG_CONNECTION_MODE: 'direct' })
  try {
    const hash = await passwords.hash(input.password)
    await pool.query(
      "INSERT INTO users (id, email, password_hash, role) VALUES ($1, $2, $3, 'ADMIN')",
      [randomUUID(), input.email, hash],
    )
    console.log('Administrator account created.')
  } finally {
    await pool.end()
  }
}

try {
  await provision()
} catch (error) {
  const duplicate = typeof error === 'object' && error !== null && 'constraint' in error &&
    error.constraint === 'users_email_key'
  console.error(duplicate
    ? 'An account with that email already exists. Existing accounts were not modified.'
    : 'Administrator provisioning failed. Check the migration, direct connection and input configuration.')
  process.exitCode = 1
}
