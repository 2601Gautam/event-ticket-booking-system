import type { Pool, PoolClient } from 'pg'

export async function inTransaction<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  let connectionError: Error | undefined
  const recordConnectionError = (error: Error) => { connectionError ??= error }
  client.on('error', recordConnectionError)
  let broken = false
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED')
    const result = await operation(client)
    if (connectionError) throw connectionError
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      broken = true
    }
    throw error
  } finally {
    client.removeListener('error', recordConnectionError)
    client.release(broken || connectionError !== undefined)
  }
}
