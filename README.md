# Fena Orders

An order desk for UK and Irish customers. Pick a customer, build a basket priced in their currency, apply a coupon, simulate a payment and refund it from order history. A worker cancels unpaid orders after ten minutes and delivers confirmation emails to a local mailbox.

React and TypeScript in the browser, Express and PostgreSQL behind it.

## Run it

You need Docker with Compose v2.

```sh
docker compose up --build -d
```

Open [localhost:4310](http://localhost:4310). The first start creates the tables and seeds two customers and six products. `docker compose down` stops everything and keeps the data. Set `APP_PORT` or `DB_PORT` if 4310 or 55432 is taken.

| Demo customer | Delivers to / pays in | Coupons |
| --- | --- | --- |
| `alex@example.test` | United Kingdom / GBP | `STUDIO10` on everything, `DESK15` on furniture |
| `aoife@example.test` | Ireland / EUR | `STUDIO10` on everything, `TECH12` on electronics |

**A full order in a minute.** Choose the Irish customer, add one Arc task lamp and apply `TECH12`. The €79.00 lamp gets €9.48 off and €15.99 VAT, so the total is **€85.51**. Create the order, simulate a failed payment, then a successful one. Open the order from history and refund it.

## Read the confirmation email

The worker delivers it about a second after payment.

```sh
docker compose exec db psql -U fena -d fena -x -c 'SELECT recipient, subject, body FROM mailbox ORDER BY delivered_at DESC LIMIT 1'
```

To watch delivery fail and retry, run `EMAIL_FAIL_FIRST_ATTEMPTS=2 docker compose up -d worker`, pay a new order and look at `attempts`, `last_error` and `delivered_at` in `confirmation_outbox`. `docker compose up -d worker` restores normal delivery.

## Develop and test

You need Node.js 22.12 or later. If the full stack is running, first free the API port with `docker compose stop app worker`.

```sh
docker compose up -d --wait db
npm ci
npm run dev                    # API, worker and Vite with live reload on localhost:5173
```

```sh
npm test                       # API, database and worker, against real PostgreSQL
npx playwright install chromium
npm run test:browser           # type check, production build, desktop and mobile Chromium
```

Each test run works in its own temporary schema and removes it afterwards. `DATABASE_URL` and `TEST_DATABASE_URL` point the app and the tests at a different PostgreSQL.

The API tests cover penny rounding, coupon scope, two customers racing for the last unit, repeated requests, a payment that waits on a lock past its deadline, stock returning on expiry and refund, and email retries. The browser tests cover a discounted order with a declined payment, a retry and a refund, recovery after a lost checkout response, quantity editing, search and filters, undo, and the phone layout.

## Where things are

| Path | What it holds |
| --- | --- |
| `shared/contracts.ts` | Request and response types used by both the API and the interface |
| `server/domain.ts` | Order rules: quote, reserve, pay, expire, refund |
| `server/domain-pricing.ts` | Discount and VAT arithmetic in whole pence and cents |
| `server/input.ts` | Request validation |
| `server/worker.ts` | Order expiry and email delivery |
| `server/schema.sql`, `server/seed.sql` | Tables and demo data |
| `web/` | The interface: `pages/`, `components/`, and the draft logic in `lib/draft.ts` |
| `tests/` | API and worker tests, with Playwright tests in `tests/browser/` |

## Design notes

- [Architecture, business rules and limitations](docs/architecture.md)
- [How AI was used](docs/ai-use.md)
