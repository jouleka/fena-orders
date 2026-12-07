import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronRight, ReceiptText, RefreshCw, Search } from 'lucide-react'
import { ORDER_PAGE_SIZE } from '../../shared/contracts'
import type { Customer, OrderSummary } from '../../shared/contracts'
import { dateTime, message, minutes, money, orderNumber, request, secondsUntil, serverNow } from '../api'
import { CustomerBar, Fact } from '../components/CustomerBar'
import { Blank, PageHead, Problem, Spinner, StatusPill, tones } from '../components/ui'
import { useNow } from '../lib/hooks'

function OrderList({ email }: { email: string }) {
  const [pages, setPages] = useState<OrderSummary[][]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  const [cursor, setCursor] = useState<string | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const live = () => !controller.signal.aborted
    setLoading(true)
    setError('')
    const query = new URLSearchParams({ email, ...(cursor && { before: cursor }) })
    request<OrderSummary[]>('/orders?' + query, { signal: controller.signal })
      .then((data) => live() && setPages((previous) => (cursor ? [...previous, data] : [data])))
      .catch((e) => live() && setError(message(e)))
      .finally(() => live() && setLoading(false))
    return () => controller.abort()
  }, [email, cursor, tick])
  const rows = pages.flat()
  const lastPage = pages.at(-1)
  // Back to the first page. Rows stay on screen until the fresh ones arrive.
  function reload() {
    setCursor(null)
    setTick((v) => v + 1)
  }

  // Open orders count down in place. When one runs out, reload once to pick up its final state.
  const hasOpen = rows.some((order) => order.status === 'open')
  const now = useNow(serverNow, hasOpen)
  const reloaded = useRef(new Set<string>())
  const lapsed = rows.find(
    (order) => order.status === 'open' && Date.parse(order.expiresAt) + 2000 < now && !reloaded.current.has(order.id)
  )
  useEffect(() => {
    if (!lapsed || loading) return
    reloaded.current.add(lapsed.id)
    reload()
  }, [lapsed, loading])

  return (
    <>
      <div className="list-head">
        <h2>
          Orders
          {rows.length > 0 && <small className="count">{rows.length}</small>}
        </h2>
        <button className="button ghost small" disabled={loading} onClick={reload}>
          {loading ? <Spinner size={14} /> : <RefreshCw size={14} />}
          Refresh
        </button>
      </div>
      <ul className="orders stagger" aria-busy={loading}>
        {rows.map(({ id, status, paymentStatus, ...order }) => {
          const left = secondsUntil(order.expiresAt, now)
          return (
            <li key={id}>
              <a className="surface" href={'#orders/' + id}>
                <span className="order-mark" data-tone={paymentStatus === 'failed' ? 'bad' : tones[status]}>
                  <ReceiptText size={17} />
                </span>
                <span className="order-id">
                  <strong>{orderNumber(id)}</strong>
                  <span>{dateTime(order.createdAt)}</span>
                </span>
                <span className="order-state">
                  <span>
                    <small className="eyebrow">Order</small>
                    <StatusPill value={status} />
                  </span>
                  <span>
                    <small className="eyebrow">Payment</small>
                    <StatusPill value={paymentStatus} />
                  </span>
                  {status === 'open' && (
                    <span className="figure">{left ? minutes(left) + ' left to pay' : 'Closing…'}</span>
                  )}
                </span>
                <span className="order-total figure">{money(order.totalMinor, order.currency)}</span>
                <ChevronRight size={18} />
              </a>
            </li>
          )
        })}
        {loading && !rows.length && [1, 2, 3].map((n) => <li key={n} className="skeleton" />)}
      </ul>
      {!loading && !error && lastPage && !rows.length && (
        <Blank icon={ReceiptText} title="No orders yet" text="Orders created with this email address will appear here.">
          <a className="button primary small" href="#new">
            Start an order <ArrowRight size={15} />
          </a>
        </Blank>
      )}
      {error && <Problem retry={() => setTick((v) => v + 1)}>{error}</Problem>}
      {!loading && !error && lastPage?.length === ORDER_PAGE_SIZE && (
        <button className="button ghost block" onClick={() => setCursor(lastPage[lastPage.length - 1].id)}>
          Load more orders
        </button>
      )}
    </>
  )
}

interface Props {
  customer?: Customer
  email: string
  customerError?: string
  choose: (email: string) => void
}

export function History({ customer, email, customerError, choose }: Props) {
  return (
    <div className="page">
      <PageHead eyebrow="Order history">Every order, one place</PageHead>
      <CustomerBar
        customer={customer}
        email={email}
        error={customerError}
        choose={choose}
        prompt="Email address to find orders"
      >
        <Fact label="Completed">{customer?.completedOrdersCount}</Fact>
        <Fact label="Abandoned">{customer?.abandonedOrdersCount}</Fact>
      </CustomerBar>
      <section className="history" aria-label="Customer orders">
        {customer ? (
          <OrderList key={customer.email} email={customer.email} />
        ) : (
          <Blank
            icon={Search}
            title="Find customer orders"
            text="Enter an email address above to see its orders, pay for one or request a refund."
          />
        )}
      </section>
    </div>
  )
}
