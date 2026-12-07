import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startFixture } from './fixture.js'

test('losing a checked-out connection rolls back its writes and leaves the API able to commit again', async (t) => {
  const fixture = await startFixture()
  t.after(() => fixture.close())
  const { transaction } = await import('../server/db.js')
  await fixture.pool.query('CREATE TABLE recovery_probe (id integer PRIMARY KEY)')
  const original = new Error('Interrupted operation')
  await assert.rejects(
    transaction(async (client) => {
      await client.query('INSERT INTO recovery_probe VALUES (1)')
      const {
        rows: [backend]
      } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')
      const closed = new Promise<void>((resolve) => client.once('end', resolve))
      // End only this test's own connection, between statements in an active transaction.
      const stopped = await fixture.pool.query('SELECT pg_terminate_backend($1) AS stopped', [backend.pid])
      assert.equal(stopped.rows[0].stopped, true)
      await closed
      throw original
    }),
    (error) => error === original
  )

  await transaction((client) => client.query('INSERT INTO recovery_probe VALUES (2)'))
  assert.deepEqual((await fixture.pool.query('SELECT id FROM recovery_probe')).rows, [{ id: 2 }])
  assert.equal((await fetch(fixture.origin + '/api/health')).status, 200)
})
