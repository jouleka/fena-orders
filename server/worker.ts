import type { Quote } from '../shared/contracts.js'
import { transaction } from './db.js'
import { expireNextOrder } from './domain.js'

const maxAttempts = 5
const batchSize = 25

function confirmationBody(id: string, quote: Quote): string {
  const format = new Intl.NumberFormat('en-GB', { style: 'currency', currency: quote.currency })
  const money = (minor: number) => format.format(minor / 100)
  return [
    `Payment received for order ${id}.`,
    `Customer: ${quote.customerEmail} · Delivery country: ${quote.deliveryCountry}`,
    '',
    ...quote.items.map(
      (item) =>
        `${item.name} × ${item.quantity} at ${money(item.unitPriceMinor)} each, discount ${money(item.discountMinor)}, VAT ${money(item.vatMinor)}, total ${money(item.totalMinor)}`
    ),
    '',
    `Subtotal excluding VAT: ${money(quote.subtotalMinor)}`,
    `Discount${quote.couponCode ? ' (' + quote.couponCode + ')' : ''}: ${money(quote.discountMinor)}`,
    `VAT (${quote.vatPercentage}%): ${money(quote.vatMinor)}`,
    `Total paid: ${money(quote.totalMinor)} ${quote.currency}`
  ].join('\n')
}

async function deliverNextConfirmation(): Promise<boolean> {
  return transaction(async (client) => {
    const next = (
      await client.query<{ order_id: string; attempts: number; quote: Quote }>(`
      SELECT q.order_id, q.attempts, o.quote FROM confirmation_outbox q JOIN orders o ON o.id = q.order_id
      WHERE q.delivered_at IS NULL AND q.dead_at IS NULL AND q.available_at <= statement_timestamp()
      ORDER BY q.available_at, q.order_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED`)
    ).rows[0]
    if (!next) return false

    const attempt = next.attempts + 1
    if (attempt <= Number(process.env.EMAIL_FAIL_FIRST_ATTEMPTS ?? 0)) {
      await client.query(
        `UPDATE confirmation_outbox SET attempts = $2,
        available_at = clock_timestamp() + ($3 * interval '1 second'),
        dead_at = CASE WHEN $2 >= $4::int THEN clock_timestamp() END,
        last_error = 'Simulated temporary mail transport failure'
        WHERE order_id = $1`,
        [next.order_id, attempt, 2 ** attempt, maxAttempts]
      )
      return true
    }

    await client.query(
      `INSERT INTO mailbox (order_id, recipient, subject, body) VALUES ($1, $2, $3, $4)
      ON CONFLICT (order_id) DO NOTHING`,
      [
        next.order_id,
        next.quote.customerEmail,
        `Order confirmation · ${next.order_id}`,
        confirmationBody(next.order_id, next.quote)
      ]
    )
    await client.query(
      `UPDATE confirmation_outbox SET attempts = $2, delivered_at = clock_timestamp(), last_error = NULL
      WHERE order_id = $1`,
      [next.order_id, attempt]
    )
    return true
  })
}

export async function runWorkerOnce(): Promise<void> {
  // One transaction per job releases locks early. Bound both batches to give each queue service.
  for (let i = 0; i < batchSize; i++) {
    if (!(await expireNextOrder())) break
  }
  for (let i = 0; i < batchSize; i++) {
    if (!(await deliverNextConfirmation())) break
  }
}
