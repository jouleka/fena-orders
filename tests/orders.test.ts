import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import type { Pool } from 'pg'
import { startFixture } from './fixture.js'
import type { Customer, Order, OrderInput, OrderSummary, Product, Quote } from '../shared/contracts.js'

const gb = 'alex@example.test'
const ie = 'aoife@example.test'

let pool: Pool
let fixture: Awaited<ReturnType<typeof startFixture>>
let runWorkerOnce: () => Promise<void>
let api: string

before(async () => {
  fixture = await startFixture()
  pool = fixture.pool
  api = fixture.origin + '/api'
  runWorkerOnce = (await import('../server/worker.js')).runWorkerOnce
})

beforeEach(async () => {
  await fixture.reset()
})

after(async () => {
  await fixture?.close()
})

async function request(path: string, body?: unknown, key?: string) {
  return fetch(api + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  })
}

async function json<T>(response: Response): Promise<T> {
  const body = await response.json()
  assert.ok(response.ok, 'HTTP ' + response.status + ': ' + JSON.stringify(body))
  return body as T
}

function basket(productId: string, quantity = 1, email = gb): OrderInput {
  return { email, items: [{ productId, quantity }] }
}

async function create(input: OrderInput, key = randomUUID()) {
  return json<Order>(await request('/orders', input, key))
}

async function attempt(id: string, outcome: 'success' | 'failure') {
  return request('/orders/' + id + '/payments', { outcome })
}

async function customer(email: string) {
  return json<Customer>(await request('/customer?email=' + encodeURIComponent(email)))
}

async function stock(id: string) {
  const catalog = await json<Product[]>(await request('/catalog'))
  const product = catalog.find((product) => product.id === id)
  assert.ok(product, 'expected product ' + id)
  return product.inStock
}

async function pastDeadline(id: string) {
  await pool.query(
    `UPDATE orders SET created_at = clock_timestamp() - interval '12 minutes',
    expires_at = clock_timestamp() - interval '2 minutes' WHERE id = $1`,
    [id]
  )
}

async function rejected(response: Response) {
  assert.ok(response.status >= 400 && response.status < 500, 'expected client error, got ' + response.status)
  assert.equal(typeof (await response.json()).error, 'string')
}

test('quotes a mixed GBP basket in pennies and discounts only the eligible category', async () => {
  const input = basket('oak-tray')
  input.items.push({ productId: 'linen-mat', quantity: 1 })
  input.couponCode = 'DESK15'
  const quote = await json<Quote>(await request('/quote', input))
  assert.equal(quote.currency, 'GBP')
  assert.equal(quote.deliveryCountry, 'GB')
  assert.equal(quote.vatPercentage, 20)
  assert.deepEqual(
    [quote.subtotalMinor, quote.discountMinor, quote.vatMinor, quote.totalMinor],
    [5125, 488, 927, 5564]
  )
  const tray = quote.items.find((line) => line.productId === 'oak-tray')
  assert.deepEqual(
    [tray?.unitPriceMinor, tray?.discountMinor, tray?.vatMinor, tray?.totalMinor],
    [3250, 488, 552, 3314]
  )
  assert.equal(quote.items.find((line) => line.productId === 'linen-mat')?.discountMinor, 0)
  assert.equal(await stock('oak-tray'), 8)
})

test('uses the Irish price list and computes VAT on the discounted amount', async () => {
  const quote = await json<Quote>(
    await request('/quote', { ...basket('task-lamp', 1, ie), couponCode: 'TECH12' })
  )
  assert.equal(quote.currency, 'EUR')
  assert.equal(quote.deliveryCountry, 'IE')
  assert.equal(quote.vatPercentage, 23)
  assert.deepEqual(
    [quote.subtotalMinor, quote.discountMinor, quote.vatMinor, quote.totalMinor],
    [7900, 948, 1599, 8551]
  )
})

test('rejects invalid baskets and coupons without reserving stock or creating an order', async () => {
  await rejected(await request('/orders', basket('oak-tray')))
  const invalid = [
    basket('oak-tray', 1, 'unknown@example.test'),
    { email: gb, items: [] },
    basket('oak-tray', 0),
    basket('oak-tray', 1.5),
    basket('unknown'),
    basket('bookends'),
    basket('oak\u0000tray'),
    basket('oak-tray', 1, 'a\u0000lex@example.test'),
    basket('peg-rail', 1, ie),
    { ...basket('oak-tray'), couponCode: 'OLD20' },
    { ...basket('oak-tray'), couponCode: 'TECH12' },
    { ...basket('linen-mat'), couponCode: 'DESK15' },
    {
      email: gb,
      items: [
        { productId: 'oak-tray', quantity: 5 },
        { productId: 'oak-tray', quantity: 5 }
      ]
    }
  ]
  for (const input of invalid) await rejected(await request('/orders', input, randomUUID()))
  assert.equal(await stock('oak-tray'), 8)
  assert.deepEqual(await json<OrderSummary[]>(await request('/orders?email=' + gb)), [])
})

test('ignores malformed customer coupon records and honours a valid full discount', async () => {
  const valid = { code: 'FULL', discountPercentage: 100, expired: false, category: null }
  const coupons = [
    null,
    valid,
    { ...valid, code: 'OVER', discountPercentage: 120 },
    { ...valid, code: 'NEG', discountPercentage: -5 },
    { ...valid, code: 'MISSING', category: undefined }
  ]
  await pool.query('UPDATE customers SET discount_coupons = $1 WHERE email = $2', [
    JSON.stringify(coupons),
    gb
  ])
  assert.deepEqual((await customer(gb)).discountCoupons, [valid])
  for (const couponCode of ['OVER', 'NEG', 'MISSING']) {
    await rejected(await request('/orders', { ...basket('oak-tray'), couponCode }, randomUUID()))
  }
  assert.equal(await stock('oak-tray'), 8)
  const quote = await json<Quote>(await request('/quote', { ...basket('oak-tray'), couponCode: 'FULL' }))
  assert.deepEqual([quote.discountMinor, quote.vatMinor, quote.totalMinor], [3250, 0, 0])
})

test('concurrent retries with the same key create and reserve once, and a changed request is rejected', async () => {
  const input = basket('oak-tray', 2)
  const key = randomUUID()
  const results = await Promise.all(Array.from({ length: 4 }, () => create(input, key)))
  const placed = results[0]
  assert.equal(new Set(results.map((order) => order.id)).size, 1)
  assert.equal(Date.parse(placed.expiresAt) - Date.parse(placed.createdAt), 600000)
  assert.equal(await stock('oak-tray'), 6)
  const history = await json<OrderSummary[]>(await request('/orders?email=' + gb))
  assert.deepEqual(
    history.map((order) => order.id),
    [placed.id]
  )
  assert.deepEqual(await json<OrderSummary[]>(await request('/orders?email=' + ie)), [])
  await rejected(await request('/orders', basket('oak-tray', 3), key))
  assert.equal(await stock('oak-tray'), 6)

  // A persisted order is a price/name snapshot even if the catalogue changes later.
  await pool.query("UPDATE products SET name = 'New catalogue name' WHERE id = 'oak-tray'")
  assert.deepEqual(await json<Order>(await request('/orders/' + placed.id)), placed)
})

test('competing customers cannot buy the same stock; backorders work only for enabled products', async () => {
  const mixed: OrderInput = {
    email: gb,
    items: [
      { productId: 'oak-tray', quantity: 1 },
      { productId: 'task-lamp', quantity: 6 }
    ]
  }
  await rejected(await request('/orders', mixed, randomUUID()))
  assert.equal(await stock('oak-tray'), 8)
  const replies = await Promise.all(
    [gb, ie].map((email) => request('/orders', basket('oak-tray', 8, email), randomUUID()))
  )
  assert.equal(replies.filter((reply) => reply.ok).length, 1)
  await rejected(replies.find((reply) => !reply.ok)!)
  assert.equal(await stock('oak-tray'), 0)
  const backorder = await create(basket('pocket-speaker', 2))
  assert.equal(backorder.paymentStatus, 'pending')
  await rejected(await request('/orders', basket('bookends'), randomUUID()))
})

test('a declined payment can succeed on retry; concurrent successes and refunds have one effect', async () => {
  const initial = await customer(gb)
  const order = await create(basket('task-lamp', 2))
  assert.equal(order.status, 'open')
  await rejected(await request('/orders/' + order.id + '/refund', {}))
  const declined = await json<Order>(await attempt(order.id, 'failure'))
  assert.equal(declined.paymentStatus, 'failed')
  const paidResponses = await Promise.all([attempt(order.id, 'success'), attempt(order.id, 'success')])
  assert.ok(paidResponses.some((response) => response.ok))
  assert.ok(paidResponses.every((response) => response.ok || response.status === 409))
  const paid = await json<Order>(await request('/orders/' + order.id))
  assert.deepEqual([paid.status, paid.paymentStatus], ['confirmed', 'paid'])
  // An unsupported partial refund must never silently process the full amount.
  await rejected(await request('/orders/' + order.id + '/refund', { amountMinor: 1 }))
  const unsupported = await fetch(api + '/orders/' + order.id + '/refund', {
    method: 'POST',
    body: Buffer.from('amountMinor=1')
  })
  assert.equal(unsupported.status, 415)
  assert.equal((await json<Order>(await request('/orders/' + order.id))).paymentStatus, 'paid')
  assert.equal((await customer(gb)).completedOrdersCount, initial.completedOrdersCount + 1)
  assert.equal((await pool.query('SELECT order_id FROM confirmation_outbox')).rowCount, 1)
  assert.equal((await pool.query('SELECT order_id FROM mailbox')).rowCount, 0)
  await rejected(await request('/orders/' + order.id + '/refund', { amountMinor: 10 }))
  const refunds = await Promise.all([
    request('/orders/' + order.id + '/refund', {}),
    request('/orders/' + order.id + '/refund', {})
  ])
  assert.ok(refunds.some((response) => response.ok))
  assert.ok(refunds.every((response) => response.ok || response.status === 409))
  const refunded = await json<Order>(await request('/orders/' + order.id))
  assert.deepEqual(
    [refunded.status, refunded.paymentStatus, refunded.totalMinor],
    ['refunded', 'refunded', paid.totalMinor]
  )
  assert.equal(await stock('task-lamp'), 5)
  await rejected(await attempt(order.id, 'success'))
})

test('an independent worker expires overdue orders after downtime, releases stock and counts abandonment once', async () => {
  const initial = await customer(gb)
  const order = await create(basket('oak-tray', 3))
  await json<Order>(await attempt(order.id, 'failure'))
  const future = await create(basket('oak-tray', 1))
  await pastDeadline(order.id)
  // A fresh Node process has no timers, requests or objects from the API process.
  await promisify(execFile)(process.execPath, [
    '--import',
    'tsx',
    '--input-type=module',
    '-e',
    "import { runWorkerOnce } from './server/worker.ts'; import { pool } from './server/db.ts'; await runWorkerOnce(); await pool.end()"
  ])
  await Promise.all([runWorkerOnce(), runWorkerOnce()])
  const expired = await json<Order>(await request('/orders/' + order.id))
  assert.deepEqual([expired.status, expired.paymentStatus], ['cancelled', 'expired'])
  assert.equal((await customer(gb)).abandonedOrdersCount, initial.abandonedOrdersCount + 1)
  assert.equal(await stock('oak-tray'), 7)
  assert.equal((await json<Order>(await request('/orders/' + future.id))).paymentStatus, 'pending')
})

test('payment at an elapsed deadline is rejected before the next worker scan', async () => {
  const order = await create(basket('oak-tray'))
  await pastDeadline(order.id)
  await rejected(await attempt(order.id, 'success'))
  await runWorkerOnce()
  assert.equal((await json<Order>(await request('/orders/' + order.id))).paymentStatus, 'expired')
  assert.equal((await pool.query('SELECT order_id FROM confirmation_outbox')).rowCount, 0)
  assert.equal(await stock('oak-tray'), 8)
})

test('a waiting payment rechecks the deadline after another writer releases the order', async () => {
  const order = await create(basket('oak-tray'))
  const blocker = await pool.connect()
  let pending: Promise<Response>
  let locked = false
  try {
    await blocker.query('BEGIN')
    locked = true
    const blockerId = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid
    await blocker.query('SELECT id FROM orders WHERE id=$1 FOR UPDATE', [order.id])
    pending = attempt(order.id, 'success')
    const waitUntil = Date.now() + 5000
    while (true) {
      const result = await pool.query(
        'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid)) LIMIT 1',
        [blockerId]
      )
      if (result.rowCount) break
      assert.ok(Date.now() < waitUntil, 'payment should be waiting for the order lock')
      await delay(10)
    }
    // The new deadline falls strictly between the payment transaction start and its lock acquisition.
    await blocker.query('UPDATE orders SET expires_at=clock_timestamp() WHERE id=$1', [order.id])
    await blocker.query('COMMIT')
    locked = false
  } finally {
    if (locked) await blocker.query('ROLLBACK')
    blocker.release()
  }
  await rejected(await pending)
  assert.equal((await json<Order>(await request('/orders/' + order.id))).paymentStatus, 'expired')
  assert.equal(await stock('oak-tray'), 8)
})

test('a temporary mail failure survives until retry; parallel workers publish one detailed receipt', async () => {
  const order = await create({ ...basket('oak-tray', 2), couponCode: 'DESK15' })
  const paid = await json<Order>(await attempt(order.id, 'success'))
  assert.equal(paid.paymentStatus, 'paid')
  process.env.EMAIL_FAIL_FIRST_ATTEMPTS = '1'
  try {
    await runWorkerOnce()
    const failed = (
      await pool.query(
        'SELECT attempts, available_at > clock_timestamp() AS delayed, delivered_at FROM confirmation_outbox WHERE order_id=$1',
        [order.id]
      )
    ).rows[0]
    assert.deepEqual(failed, { attempts: 1, delayed: true, delivered_at: null })
    assert.equal((await pool.query('SELECT order_id FROM mailbox')).rowCount, 0)
    assert.equal((await json<Order>(await request('/orders/' + order.id))).paymentStatus, 'paid')
    await pool.query(
      "UPDATE confirmation_outbox SET available_at=clock_timestamp() - interval '1 second' WHERE order_id=$1",
      [order.id]
    )
    await Promise.all([runWorkerOnce(), runWorkerOnce()])
    await runWorkerOnce()
    const delivered = await pool.query('SELECT recipient, body FROM mailbox WHERE order_id=$1', [order.id])
    assert.equal(delivered.rowCount, 1)
    assert.equal(delivered.rows[0].recipient, gb)
    const body = delivered.rows[0].body as string
    assert.ok(body.includes(order.id))
    assert.ok(body.includes(order.items[0].name + ' × 2'))
    assert.ok(body.includes('DESK15'))
    assert.ok(body.includes('£11.05')) // VAT on the discounted £55.25
    assert.ok(body.includes('£66.30'))
    assert.ok(
      (await pool.query('SELECT delivered_at FROM confirmation_outbox WHERE order_id=$1', [order.id])).rows[0]
        .delivered_at
    )
  } finally {
    process.env.EMAIL_FAIL_FIRST_ATTEMPTS = '0'
  }
})

test('repeated mail failures retain the notification for inspection without processing it again', async () => {
  const order = await create(basket('linen-mat'))
  await json<Order>(await attempt(order.id, 'success'))
  process.env.EMAIL_FAIL_FIRST_ATTEMPTS = '5'
  try {
    for (let n = 0; n < 5; n++) {
      await pool.query('UPDATE confirmation_outbox SET available_at=clock_timestamp() WHERE order_id=$1', [
        order.id
      ])
      await runWorkerOnce()
    }
    process.env.EMAIL_FAIL_FIRST_ATTEMPTS = '0'
    await pool.query('UPDATE confirmation_outbox SET available_at=clock_timestamp() WHERE order_id=$1', [
      order.id
    ])
    await runWorkerOnce()
    const result = await pool.query(
      'SELECT attempts, dead_at, delivered_at, last_error FROM confirmation_outbox WHERE order_id=$1',
      [order.id]
    )
    assert.equal(result.rows[0].attempts, 5)
    assert.ok(result.rows[0].dead_at)
    assert.ok(result.rows[0].last_error)
    assert.equal(result.rows[0].delivered_at, null)
    assert.equal((await pool.query('SELECT order_id FROM mailbox')).rowCount, 0)
    assert.equal((await json<Order>(await request('/orders/' + order.id))).paymentStatus, 'paid')
  } finally {
    process.env.EMAIL_FAIL_FIRST_ATTEMPTS = '0'
  }
})

test('history pages orders with tied timestamps exactly once and validates cursor ownership', async () => {
  const order = await create(basket('linen-mat'))
  const other = await create(basket('linen-mat', 1, ie))
  // Seed tied creation times directly so pagination depends on both timestamp and UUID.
  await pool.query(
    `INSERT INTO orders
    (id, customer_id, idempotency_key, request_hash, quote, created_at, expires_at, status, payment_status)
    SELECT gen_random_uuid(), o.customer_id, 'page-' || n, o.request_hash, o.quote,
      o.created_at, o.expires_at, o.status, o.payment_status
    FROM orders o CROSS JOIN generate_series(1, 26) AS n WHERE o.id=$1`,
    [order.id]
  )
  const ids = (
    await pool.query('SELECT id FROM orders WHERE customer_id=$1 ORDER BY created_at DESC, id DESC', ['alex'])
  ).rows.map((row) => row.id as string)
  const history = '/orders?email=' + gb
  const first = await json<OrderSummary[]>(await request(history))
  assert.deepEqual(
    first.map((order) => order.id),
    ids.slice(0, 25)
  )
  const second = await json<OrderSummary[]>(await request(history + '&before=' + first[24].id))
  assert.deepEqual(
    second.map((order) => order.id),
    ids.slice(25)
  )
  assert.deepEqual(await json<OrderSummary[]>(await request(history + '&before=' + second[1].id)), [])
  await rejected(await request(history + '&before=' + other.id))
  await rejected(await request(history + '&before=invalid'))
})
