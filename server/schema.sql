CREATE TABLE IF NOT EXISTS customers (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  delivery_country text NOT NULL CHECK (delivery_country IN ('GB', 'IE')),
  order_currency text NOT NULL CHECK (order_currency IN ('GBP', 'EUR')),
  completed_orders_count integer NOT NULL DEFAULT 0 CHECK (completed_orders_count >= 0),
  abandoned_orders_count integer NOT NULL DEFAULT 0 CHECK (abandoned_orders_count >= 0),
  discount_coupons jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(discount_coupons) = 'array')
);

CREATE TABLE IF NOT EXISTS products (
  id text PRIMARY KEY,
  name text NOT NULL,
  short_description text NOT NULL,
  in_stock integer NOT NULL,
  allow_selling_when_out_of_stock boolean NOT NULL,
  category text CHECK (category IN ('furniture', 'electronics')),
  gbp_minor integer CHECK (gbp_minor >= 0),
  eur_minor integer CHECK (eur_minor >= 0),
  CHECK (in_stock >= 0 OR allow_selling_when_out_of_stock),
  CHECK (gbp_minor IS NOT NULL OR eur_minor IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY,
  customer_id text NOT NULL REFERENCES customers,
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  quote jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  status text NOT NULL,
  payment_status text NOT NULL,
  UNIQUE (customer_id, idempotency_key),
  CHECK ((status, payment_status) IN (
    ('open', 'pending'), ('open', 'failed'), ('confirmed', 'paid'),
    ('cancelled', 'expired'), ('refunded', 'refunded')
  ))
);
CREATE INDEX IF NOT EXISTS orders_history ON orders (customer_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS orders_due ON orders (expires_at, id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS confirmation_outbox (
  order_id uuid PRIMARY KEY REFERENCES orders,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  delivered_at timestamptz,
  dead_at timestamptz,
  last_error text
);
CREATE INDEX IF NOT EXISTS confirmation_due ON confirmation_outbox (available_at, order_id)
  WHERE delivered_at IS NULL AND dead_at IS NULL;

-- A locally simulated mail transport. The order ID is also its delivery deduplication key.
CREATE TABLE IF NOT EXISTS mailbox (
  order_id uuid PRIMARY KEY REFERENCES orders,
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  delivered_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
