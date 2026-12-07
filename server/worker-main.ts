import { setTimeout as delay } from 'node:timers/promises'
import { pool } from './db.js'
import { runWorkerOnce } from './worker.js'

const interval = Number(process.env.WORKER_POLL_MS ?? 1000)
const failures = Number(process.env.EMAIL_FAIL_FIRST_ATTEMPTS ?? 0)
if (!Number.isInteger(interval) || interval < 1 || interval > 2_147_483_647) {
  throw new Error('WORKER_POLL_MS must be a positive 32-bit integer.')
}
if (!Number.isInteger(failures) || failures < 0) {
  throw new Error('EMAIL_FAIL_FIRST_ATTEMPTS must be a nonnegative integer.')
}

const stop = new AbortController()
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => stop.abort())
}
console.log(`Order worker polling every ${interval} ms.`)
try {
  while (!stop.signal.aborted) {
    try {
      await runWorkerOnce()
    } catch (error) {
      // Failed database transactions roll back; jobs remain durable for the next pass.
      console.error('Order worker pass failed:', error instanceof Error ? error.message : error)
    }
    try {
      await delay(interval, undefined, { signal: stop.signal })
    } catch (error) {
      if (!stop.signal.aborted) throw error
    }
  }
} finally {
  await pool.end()
}
