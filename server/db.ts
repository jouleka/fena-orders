import { readFile } from 'node:fs/promises'
import pg, { type PoolClient } from 'pg'

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgresql://fena:fena@127.0.0.1:55432/fena'
})
pool.on('error', (error: Error) => console.error('Idle database connection failed', error.message))

export async function transaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  // The pool only handles errors from idle clients. A disconnect during checkout emits on this client.
  let discard = false
  const onDisconnect = () => {
    discard = true
  }
  client.on('error', onDisconnect)
  try {
    await client.query('BEGIN')
    const result = await run(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      // Keep the original transaction error and retire the unusable connection.
      discard = true
    }
    throw error
  } finally {
    client.off('error', onDisconnect)
    client.release(discard)
  }
}

export async function initDatabase(): Promise<void> {
  const [schema, seed] = await Promise.all([
    readFile(new URL('./schema.sql', import.meta.url), 'utf8'),
    readFile(new URL('./seed.sql', import.meta.url), 'utf8')
  ])
  await transaction(async (client) => {
    // Serialise concurrent first starts before creating objects in the shared schema.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('fena:schema', 0))")
    await client.query(schema)
    await client.query(seed)
  })
}
