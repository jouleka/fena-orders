# Architecture and business rules

## How it runs

Locally, Compose starts PostgreSQL, a one-off setup job, the API and a worker. Express serves both the JSON API and the built React bundle. In production the same parts would sit like this:

```mermaid
flowchart TD
    Customer[Customer browser] -->|HTTPS| Edge[Edge proxy and load balancer]
    Edge -->|Static assets| Static[React bundle on object storage]
    Edge -->|API requests| API[Orders API replicas]
    API -->|Orders and outbox| DB[(PostgreSQL)]
    API <-->|Payments and refunds| PSP[Payment provider]
    Worker[Expiry and email workers] -->|Claim due jobs| DB
    Worker -->|Send receipt| Mail[Email provider]
    DB -->|Archive| Backup[Database backups]
    API -.-> Monitor[Metrics and alerts]
    Worker -.-> Monitor
```

## Decisions

- **The API owns every number.** Prices, discounts, VAT, stock and deadlines are computed on the server. The interface sends product IDs and quantities and shows the quote it gets back.
- **One transaction per business step.** Creating an order reserves stock and stores its price breakdown in one commit. Paying marks the order and queues its receipt in one commit.
- **PostgreSQL is also the job queue.** Expiry and email need the same transactions as orders, and a broker would be a second place for state to disagree. Workers claim rows with `FOR UPDATE SKIP LOCKED`, so several can run side by side.
- **One contract file.** `shared/contracts.ts` types every request and response for both sides.
- **Small tools.** Express for nine JSON routes. React and Vite with plain CSS and no state or component library, because the interface holds one draft and reads the rest from the API.

## Order lifecycle

| Event | Order / payment | What is stored |
| --- | --- | --- |
| Create | Open / pending | Stock reserved, price breakdown, ten-minute deadline. |
| Payment declined | Open / failed | Reservation and deadline kept for a retry. |
| Paid before the deadline | Confirmed / paid | Completed order counted, receipt queued. |
| Deadline passes unpaid | Cancelled / expired | Stock released, abandoned order counted. |
| Full refund | Refunded / refunded | Stock restored once. Amount and completed count stay as history. |

## Staying correct under concurrency

- **Last unit.** Product rows are locked in product-ID order, so overlapping baskets cannot both take the last unit and cannot deadlock.
- **Repeated requests.** A checkout key belongs to one customer and one basket. Sending it again returns the stored order, which is how the interface recovers from a lost response.
- **Deadlines.** Payment, refund and expiry lock the order row. Payment reads the database clock after it holds the lock, so a request that waited past the deadline is rejected.
- **Expiry.** The worker checks stored deadlines every second. A closed browser or an API restart cannot extend a payment window.
- **Email.** One receipt row per order. Failed deliveries retry after 2, 4, 8 and 16 seconds, and a fifth failure stays in the table for inspection.

## Business assumptions

- **Seed data.** The brief gives field definitions only, so the demo covers both currencies, every coupon scope, an expired coupon, a backorder, a sold-out item and a missing price.
- **Currency and VAT.** The customer's saved currency picks the price list, and an item with no price in it cannot be ordered. The delivery country picks the standard rate: 20% for the UK, 23% for Ireland. ([GOV.UK](https://www.gov.uk/vat-rates), [Irish Revenue](https://www.revenue.ie/en/vat/vat-rates/search-vat-rates/current-VAT-rates.aspx))
- **Coupons.** One unexpired coupon owned by the customer per order. A category coupon discounts only matching lines and needs at least one. Coupons are reusable.
- **Rounding.** Money is whole pence or cents. Per line: price times quantity, discount rounded half up, then VAT on the discounted line rounded half up. The total is the sum of the rounded lines. Shipping is free.
- **Stock.** The figure is what is left after reservations. Only a backorderable product can go below zero. A refund returns every unit at once.

## Known limitations

- No sign-in. Anyone who knows a customer's email can see and act on their orders.
- Payment, refund and email are simulated. No money moves and no message leaves the machine.
- Refunds are full only.
- The catalogue loads in one request, which suits six products and not thousands. Order history is paged.
- An open order page polls every five seconds instead of receiving pushed updates.
- The schema is one idempotent SQL file with no versioned migrations.
- Browser tests run in Chromium only.

## Before production

- **Identity.** Add sign-in and check order ownership on every read and write.
- **Payments and email.** Use real providers with verified webhooks and their own idempotency keys, reconcile payments whose outcome is unknown, and define how an operator replays a stuck receipt.
- **Operations.** Run API and worker replicas separately behind TLS, add versioned migrations, restrict database privileges and rehearse a backup restore.
- **Monitoring.** Alert on overdue reservations, queue age, exhausted email retries, lock waits and payment failures.
