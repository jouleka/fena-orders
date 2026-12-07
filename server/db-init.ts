import { initDatabase, pool } from './db.js'

try {
  await initDatabase()
  console.log('Orders schema and demo data are ready.')
} finally {
  await pool.end()
}
