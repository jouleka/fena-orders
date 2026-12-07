import { createApp } from './app.js'
import { pool } from './db.js'

const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4310)
const server = createApp().listen(port, host, () => {
  console.log(`Orders app listening on http://${host}:${port}`)
})

function stop() {
  server.close(async () => {
    await pool.end()
  })
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
