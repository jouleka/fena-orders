import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Pool } from 'pg'

/** One real HTTP server and a private schema per test process. */
export async function startFixture() {
  const database =
    process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? 'postgresql://fena:fena@127.0.0.1:55432/fena'
  const admin = new Pool({ connectionString: database })
  const schema = 'order_test_' + randomUUID().replaceAll('-', '')
  let pool: Pool | undefined
  let server: Server | undefined
  async function close() {
    try {
      if (server?.listening) {
        const closed = once(server, 'close')
        server.close()
        await closed
      }
      await pool?.end()
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
    } finally {
      await admin.end()
    }
  }
  try {
    await admin.query(`CREATE SCHEMA ${schema}`)
    const url = new URL(database)
    url.searchParams.set('options', '-c search_path=' + schema)
    process.env.DATABASE_URL = url.href
    process.env.EMAIL_FAIL_FIRST_ATTEMPTS = '0'
    // Application imports open the process-wide pool using this schema.
    const db = await import('../server/db.js')
    pool = db.pool
    assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name, schema)
    await db.initDatabase()
    const { createApp } = await import('../server/app.js')
    server = createApp().listen(0, '127.0.0.1')
    await once(server, 'listening')
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    async function reset() {
      const tables = ['mailbox', 'confirmation_outbox', 'orders', 'products', 'customers']
        .map((table) => schema + '.' + table)
        .join(', ')
      await db.pool.query('TRUNCATE ' + tables + ' CASCADE')
      await db.initDatabase()
    }
    return { pool, origin, reset, close }
  } catch (error) {
    await close()
    throw error
  }
}
