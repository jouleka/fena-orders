import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import {
  ORDER_PAGE_SIZE,
  type Coupon,
  type Customer,
  type Order,
  type OrderInput,
  type OrderSummary,
  type Product,
  type Quote
} from '../shared/contracts.js'
import { pool, transaction } from './db.js'
import { priceCart } from './domain-pricing.js'
import { DomainError } from './domain-error.js'
import { readCart, readKey } from './input.js'

const productFields = `
  id, name, short_description AS "shortDescription", in_stock AS "inStock",
  allow_selling_when_out_of_stock AS "allowSellingWhenOutOfStock", category,
  jsonb_strip_nulls(jsonb_build_object('gbpMinor', gbp_minor, 'eurMinor', eur_minor)) AS "priceList"`

type Connection = Pool | PoolClient

// Coupon records come from the existing customer module as JSONB. Only well-formed records
// should reach the catalogue or the price calculation.
function isCustomerCoupon(value: unknown): value is Coupon {
  if (value === null || typeof value !== 'object') return false
  const coupon = value as Partial<Coupon>
  return (
    typeof coupon.code === 'string' &&
    coupon.code.trim().length > 0 &&
    typeof coupon.expired === 'boolean' &&
    typeof coupon.discountPercentage === 'number' &&
    Number.isInteger(coupon.discountPercentage) &&
    coupon.discountPercentage >= 0 &&
    coupon.discountPercentage <= 100 &&
    (coupon.category === null || coupon.category === 'furniture' || coupon.category === 'electronics')
  )
}

async function findCustomer(connection: Connection, email: string): Promise<Customer> {
  const result = await connection.query<Customer>(
    `
    SELECT id, name, email, delivery_country AS "deliveryCountry", order_currency AS "orderCurrency",
      completed_orders_count AS "completedOrdersCount", abandoned_orders_count AS "abandonedOrdersCount",
      discount_coupons AS "discountCoupons"
    FROM customers WHERE email = $1`,
    [email.trim().toLowerCase()]
  )
  if (!result.rows[0]) throw new DomainError(404, 'No customer was found with that email address.')
  const customer = result.rows[0]
  return { ...customer, discountCoupons: customer.discountCoupons.filter(isCustomerCoupon) }
}

export function getCustomer(email: string): Promise<Customer> {
  return findCustomer(pool, email)
}

export async function getCatalog(): Promise<Product[]> {
  return (await pool.query<Product>(`SELECT ${productFields} FROM products ORDER BY name, id`)).rows
}

async function prepareQuote(connection: Connection, customer: Customer, cart: OrderInput, reserve: boolean) {
  // Lock overlapping carts in the same order. Read availability again while holding these locks.
  const products = await connection.query<Product>(
    `
    SELECT ${productFields} FROM products WHERE id = ANY($1::text[])
    ORDER BY id ${reserve ? 'FOR UPDATE' : ''}`,
    [cart.items.map((line) => line.productId)]
  )
  return priceCart(customer, products.rows, cart)
}

export async function quoteOrder(input: unknown): Promise<Quote> {
  const cart = readCart(input)
  return prepareQuote(pool, await getCustomer(cart.email), cart, false)
}

interface OrderRow {
  id: string
  customer_id: string
  request_hash: string
  quote: Quote
  created_at: Date
  expires_at: Date
  status: Order['status']
  payment_status: Order['paymentStatus']
}

function readOrder(row: OrderRow): Order {
  return {
    ...row.quote,
    id: row.id,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    status: row.status,
    paymentStatus: row.payment_status
  }
}

export async function createOrder(input: unknown, key: string | undefined): Promise<Order> {
  const cart = readCart(input)
  const idempotencyKey = readKey(key)
  const hash = createHash('sha256')
    .update(
      JSON.stringify([cart.items.map((line) => [line.productId, line.quantity]), cart.couponCode ?? null])
    )
    .digest('hex')

  return transaction(async (client) => {
    const customer = await findCustomer(client, cart.email)
    // Serialize retries of this customer/key even before an order row exists.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      JSON.stringify([customer.id, idempotencyKey])
    ])
    const existing = (
      await client.query<OrderRow>('SELECT * FROM orders WHERE customer_id = $1 AND idempotency_key = $2', [
        customer.id,
        idempotencyKey
      ])
    ).rows[0]
    if (existing) {
      if (existing.request_hash !== hash)
        throw new DomainError(409, 'This request key already belongs to a different order.')
      return readOrder(existing)
    }
    const quote = await prepareQuote(client, customer, cart, true)
    await adjustStock(client, quote, -1)
    const result = await client.query<OrderRow>(
      `
      INSERT INTO orders (id, customer_id, idempotency_key, request_hash, quote, created_at, expires_at, status, payment_status)
      VALUES ($1, $2, $3, $4, $5, statement_timestamp(), statement_timestamp() + interval '10 minutes', 'open', 'pending')
      RETURNING *`,
      [randomUUID(), customer.id, idempotencyKey, hash, quote]
    )
    return readOrder(result.rows[0]!)
  })
}

async function adjustStock(client: PoolClient, quote: Quote, direction: -1 | 1): Promise<void> {
  const ids = quote.items.map((item) => item.productId)
  const quantities = quote.items.map((item) => item.quantity * direction)
  if (direction === 1) {
    await client.query('SELECT id FROM products WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE', [ids])
  }
  await client.query(
    `
    UPDATE products SET in_stock = in_stock + adjustment.quantity
    FROM unnest($1::text[], $2::int[]) AS adjustment(id, quantity)
    WHERE products.id = adjustment.id`,
    [ids, quantities]
  )
}

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

async function findOrder(connection: Connection, id: string, lock = false): Promise<OrderRow> {
  if (!uuid.test(id)) throw new DomainError(404, 'Order not found.')
  const row = (
    await connection.query<OrderRow>(`SELECT * FROM orders WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id])
  ).rows[0]
  if (!row) throw new DomainError(404, 'Order not found.')
  return row
}

export async function getOrder(id: string): Promise<Order> {
  return readOrder(await findOrder(pool, id))
}

export async function listOrders(email: string, before?: string): Promise<OrderSummary[]> {
  const customer = await getCustomer(email)
  const args: (string | number)[] = [customer.id, ORDER_PAGE_SIZE]
  if (before !== undefined) {
    if (!uuid.test(before)) throw new DomainError(400, 'Invalid order history cursor.')
    // PostgreSQL timestamps retain microseconds; a JavaScript Date would lose the boundary on round-trip.
    const cursor = (
      await pool.query<{ created_at: string }>(
        `
      SELECT created_at::text FROM orders WHERE id = $1 AND customer_id = $2`,
        [before, customer.id]
      )
    ).rows[0]
    if (!cursor) throw new DomainError(404, 'Order history cursor not found.')
    args.push(cursor.created_at, before)
  }
  const result = await pool.query<{
    id: string
    created_at: Date
    expires_at: Date
    status: Order['status']
    payment_status: Order['paymentStatus']
    total_minor: number
    currency: Order['currency']
  }>(
    `SELECT id, created_at, expires_at, status, payment_status,
      (quote->>'totalMinor')::float8 AS total_minor, quote->>'currency' AS currency
    FROM orders WHERE customer_id = $1 ${before !== undefined ? 'AND (created_at, id) < ($3::timestamptz, $4::uuid)' : ''}
    ORDER BY created_at DESC, id DESC LIMIT $2`,
    args
  )
  return result.rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    status: row.status,
    paymentStatus: row.payment_status,
    totalMinor: row.total_minor,
    currency: row.currency
  }))
}

// Callers hold the order's row lock. These side effects are committed with the state transition.
async function expire(client: PoolClient, row: OrderRow): Promise<void> {
  await adjustStock(client, row.quote, 1)
  await client.query("UPDATE orders SET status = 'cancelled', payment_status = 'expired' WHERE id = $1", [
    row.id
  ])
  await client.query(
    'UPDATE customers SET abandoned_orders_count = abandoned_orders_count + 1 WHERE id = $1',
    [row.customer_id]
  )
}

export async function expireNextOrder(): Promise<boolean> {
  return transaction(async (client) => {
    const due = (
      await client.query<OrderRow>(`SELECT * FROM orders
      WHERE status = 'open' AND expires_at <= statement_timestamp()
      ORDER BY expires_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`)
    ).rows[0]
    if (!due) return false
    await expire(client, due)
    return true
  })
}

export async function attemptPayment(id: string, outcome: 'success' | 'failure'): Promise<Order> {
  const order = await transaction(async (client) => {
    const row = await findOrder(client, id, true)
    if (row.payment_status === 'paid' && outcome === 'success') return readOrder(row)
    if (row.status !== 'open') throw new DomainError(409, 'This order is no longer available for payment.')
    const success = outcome === 'success'
    // Evaluate the deadline after acquiring the row lock, including time spent waiting for another writer.
    const updated = (
      await client.query<OrderRow>(
        `UPDATE orders SET status = $2, payment_status = $3
      WHERE id = $1 AND expires_at > clock_timestamp() RETURNING *`,
        [id, success ? 'confirmed' : 'open', success ? 'paid' : 'failed']
      )
    ).rows[0]
    if (!updated) {
      await expire(client, row)
      return null
    }
    if (success) {
      await client.query(
        'UPDATE customers SET completed_orders_count = completed_orders_count + 1 WHERE id = $1',
        [row.customer_id]
      )
      await client.query('INSERT INTO confirmation_outbox (order_id) VALUES ($1)', [id])
    }
    return readOrder(updated)
  })
  if (!order) throw new DomainError(409, 'The payment window has expired.')
  return order
}

export async function refundOrder(id: string): Promise<Order> {
  return transaction(async (client) => {
    const row = await findOrder(client, id, true)
    if (row.status === 'refunded') return readOrder(row)
    if (row.payment_status !== 'paid') throw new DomainError(409, 'Only a paid order can be refunded.')
    await adjustStock(client, row.quote, 1)
    const result = await client.query<OrderRow>(
      "UPDATE orders SET status = 'refunded', payment_status = 'refunded' WHERE id = $1 RETURNING *",
      [id]
    )
    return readOrder(result.rows[0]!)
  })
}
