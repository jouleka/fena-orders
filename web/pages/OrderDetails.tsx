import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CreditCard, RotateCcw, X } from 'lucide-react'
import type { Order } from '../../shared/contracts'
import {
  countryName,
  dateTime,
  message,
  minutes,
  money,
  orderNumber,
  request,
  secondsUntil,
  serverNow,
  useResource
} from '../api'
import { Barcode, Line, Paper, Totals } from '../components/Paper'
import { PageHead, Problem, Spinner, StatusPill, tones, useToasts } from '../components/ui'
import { celebrate, shake } from '../lib/fx'
import { useNow } from '../lib/hooks'

type Action = 'success' | 'failure' | 'refund'

const outcomes: Partial<Record<Order['paymentStatus'], string>> = {
  paid: 'Payment received. The order is confirmed.',
  failed: 'Payment declined. You can retry while the window is open.',
  refunded: 'Refund issued and stock restored.'
}

/** What happened to the payment, what follows it, and the colour of each step. */
const journey = (order: Order) =>
  ({
    pending: ['Waiting for the customer to pay', 'wait', 'Confirmation email', 'Sent once the payment lands'],
    failed: ['Last attempt was declined', 'bad', 'Confirmation email', 'Sent once the payment lands'],
    paid: ['Received in full', 'good', 'Confirmation email', 'Queued for ' + order.customerEmail, 'good'],
    refunded: ['Received in full', 'good', 'Refund', 'Returned in full and stock restored', 'good'],
    expired: ['The window closed without a payment', 'off', 'Order cancelled', 'Reserved stock was released', 'off']
  })[order.paymentStatus]

function PaymentPanel({ order, refresh, updated }: { order: Order; refresh: () => void; updated: () => void }) {
  const { notify } = useToasts()
  const panel = useRef<HTMLElement>(null)
  const [busy, setBusy] = useState<Action | null>(null)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const { paymentStatus } = order
  const total = money(order.totalMinor, order.currency)
  const open = order.status === 'open'
  const remaining = secondsUntil(order.expiresAt, useNow(serverNow, open))
  const windowSeconds = (Date.parse(order.expiresAt) - Date.parse(order.createdAt)) / 1000
  // Refresh at the deadline. The server decides whether a payment is still allowed.
  const pastDeadline = open && remaining === 0
  useEffect(() => {
    if (pastDeadline) refresh()
  }, [pastDeadline, refresh])

  async function act(action: Action) {
    if (busy) return
    setBusy(action)
    setError('')
    const path = '/orders/' + encodeURIComponent(order.id) + (action === 'refund' ? '/refund' : '/payments')
    const payment = { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outcome: action }) }
    try {
      const result = await request<Order>(path, { method: 'POST', ...(action !== 'refund' && payment) })
      setConfirm(false)
      updated()
      if (result.paymentStatus === 'paid') celebrate(panel.current)
      if (result.paymentStatus === 'failed') shake(panel.current)
      const outcome = outcomes[result.paymentStatus]
      if (outcome) notify(outcome)
    } catch (e) {
      setError(message(e))
      shake(panel.current)
    } finally {
      refresh()
      setBusy(null)
    }
  }
  const button = (action: Action, style: string, icon: React.ReactNode, label: string) => (
    <button className={'button block ' + style} disabled={!!busy} onClick={() => void act(action)}>
      {busy === action ? <Spinner /> : icon}
      {label}
    </button>
  )
  const [payment, paymentTone, next, nextText, nextTone] = journey(order)

  return (
    <aside className="payment surface" ref={panel} aria-label="Payment">
      <header>
        <CreditCard size={18} />
        <h2>Payment</h2>
      </header>
      <dl>
        <div>
          <dt>Order status</dt>
          <dd>
            <StatusPill value={order.status} />
          </dd>
        </div>
        <div>
          <dt>Payment status</dt>
          <dd>
            <StatusPill value={paymentStatus} />
          </dd>
        </div>
      </dl>

      <div className="actions">
        {open && (
          <>
            <p
              className="countdown"
              data-urgent={(remaining > 0 && remaining <= 60) || undefined}
              style={{ '--left': remaining / windowSeconds } as React.CSSProperties}
            >
              {remaining ? 'Payment window · ' + minutes(remaining) : 'Checking payment status…'}
            </p>
            <p className="note">
              {paymentStatus === 'failed'
                ? 'This attempt failed. You can retry until the payment window closes.'
                : 'Choose an outcome to simulate a payment attempt.'}
            </p>
            {button('success', 'primary', <Check size={16} />, 'Simulate successful payment')}
            {button('failure', 'ghost', <X size={16} />, 'Simulate failed payment')}
          </>
        )}
        {paymentStatus === 'paid' && !confirm && (
          <>
            <p className="note">Payment received. A confirmation has been queued for {order.customerEmail}.</p>
            <button className="button ghost block" onClick={() => setConfirm(true)}>
              <RotateCcw size={15} />
              Request full refund
            </button>
          </>
        )}
        {paymentStatus === 'paid' && confirm && (
          <div className="confirm">
            <p>
              <strong>Refund {total} in full?</strong>
              <span>Stock returns to the catalogue. This cannot be undone.</span>
            </p>
            {button('refund', 'danger', null, 'Confirm full refund')}
            <button className="button ghost block" disabled={!!busy} onClick={() => setConfirm(false)}>
              Keep order
            </button>
          </div>
        )}
        {paymentStatus === 'expired' && (
          <>
            <p className="note">The ten-minute payment window has closed. Create a new order to try again.</p>
            <a className="button ghost block" href="#new">
              Start a new order <ArrowRight size={15} />
            </a>
          </>
        )}
        {paymentStatus === 'refunded' && <p className="note">The full payment of {total} has been refunded.</p>}
        {error && <Problem>{error}</Problem>}
      </div>

      <ol className="timeline">
        <li data-tone="good">
          <strong>Order created</strong>
          <span>{dateTime(order.createdAt)}</span>
        </li>
        <li data-tone={paymentTone}>
          <strong>Payment</strong>
          <span>{payment}</span>
        </li>
        <li data-tone={nextTone}>
          <strong>{next}</strong>
          <span>{nextText}</span>
        </li>
      </ol>
    </aside>
  )
}

export function OrderDetails({ id, onMutation }: { id: string; onMutation: () => void }) {
  const [revision, setRevision] = useState(0)
  const result = useResource<Order>('/orders/' + encodeURIComponent(id), revision)
  // Keep showing the order while a background refresh is in flight.
  const [order, setOrder] = useState<Order>()
  useEffect(() => {
    if (result.data) setOrder(result.data)
  }, [result.data])
  const refresh = useCallback(() => setRevision((v) => v + 1), [])
  const status = order?.status
  useEffect(() => {
    if (status !== 'open') return
    const timer = setInterval(refresh, 5000)
    return () => clearInterval(timer)
  }, [status, refresh])
  const stamped = order && ['paid', 'refunded', 'expired'].includes(order.paymentStatus) && order.paymentStatus

  return (
    <div className="page" aria-busy={!order}>
      <a className="back" href="#orders">
        <ArrowLeft size={15} />
        Order history
      </a>
      {!order && result.error && <Problem retry={refresh}>{result.error}</Problem>}
      {!order && !result.error && [1, 2].map((n) => <div key={n} className="skeleton" />)}
      {order && (
        <>
          <PageHead eyebrow={dateTime(order.createdAt)}>
            Order <span className="figure">{orderNumber(id)}</span>
          </PageHead>
          <div className="detail">
            <section className="receipt" aria-label="Order details">
              <Paper
                title="Order details"
                aside={<span className="figure">{orderNumber(id)}</span>}
                meta={[order.customerEmail, countryName(order.deliveryCountry) + ' · ' + order.currency]}
              >
                <ul className="lines">
                  {order.items.map((item) => (
                    <Line
                      key={item.productId}
                      productId={item.productId}
                      name={item.name}
                      total={money(item.totalMinor, order.currency)}
                    >
                      <small>
                        {item.quantity} × {money(item.unitPriceMinor, order.currency)}
                      </small>
                      {item.discountMinor > 0 && <small>Discount −{money(item.discountMinor, order.currency)}</small>}
                      <small>VAT {money(item.vatMinor, order.currency)}</small>
                    </Line>
                  ))}
                </ul>
                <Totals quote={order} />
                <div className="receipt-end">
                  <Barcode seed={id} />
                  <span className="eyebrow">{id}</span>
                  {stamped && (
                    <span className="stamp" key={stamped} data-tone={tones[stamped]} aria-hidden="true">
                      {stamped.toUpperCase()}
                    </span>
                  )}
                </div>
              </Paper>
            </section>
            <PaymentPanel order={order} refresh={refresh} updated={onMutation} />
          </div>
        </>
      )}
    </div>
  )
}
