import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { LayoutGrid, Moon, ReceiptText, Sun } from 'lucide-react'
import type { Customer, Order, Product } from '../shared/contracts'
import { useResource } from './api'
import { IconButton, ToastProvider } from './components/ui'
import { MAX_QUANTITY, type Basket } from './lib/catalogue'
import { useTheme } from './lib/hooks'
import { Catalogue } from './pages/Catalogue'
import { History } from './pages/History'
import { OrderDetails } from './pages/OrderDetails'

const subscribe = (change: () => void) => {
  window.addEventListener('hashchange', change)
  return () => window.removeEventListener('hashchange', change)
}
const currentRoute = () => window.location.hash.slice(1) || 'new'

interface Draft {
  email: string
  basket: Basket
  couponCode: string
  historyEmail?: string
}
const blank: Draft = { email: '', basket: {}, couponCode: '' }

/** The draft survives a reload. Anything that is not a well-formed draft starts a new one. */
function restore(): Draft {
  try {
    const draft = JSON.parse(sessionStorage.getItem('fena.draft') ?? 'null')
    const { email, couponCode, historyEmail = '', basket } = draft
    const wellFormed =
      [email, couponCode, historyEmail].every((text) => typeof text === 'string') &&
      typeof basket === 'object' &&
      !Array.isArray(basket) &&
      Object.values(basket).every((n) => Number.isInteger(n) && (n as number) > 0 && (n as number) <= MAX_QUANTITY)
    return wellFormed ? draft : blank
  } catch {
    return blank
  }
}

export function App() {
  const route = useSyncExternalStore(subscribe, currentRoute)
  const [theme, toggleTheme] = useTheme()
  const [draft, setDraft] = useState(restore)
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((v) => v + 1), [])
  const isHistory = route === 'orders'
  const orderId = route.startsWith('orders/') ? route.slice(7) : ''
  const isOrders = isHistory || !!orderId
  const catalog = useResource<Product[]>(isOrders ? null : '/catalog', revision)
  const email = isHistory ? (draft.historyEmail ?? draft.email) : draft.email
  const customer = useResource<Customer>(email ? '/customer?email=' + encodeURIComponent(email) : null, revision)
  useEffect(() => {
    try {
      sessionStorage.setItem('fena.draft', JSON.stringify(draft))
    } catch {
      /* Browsing still works without draft persistence. */
    }
  }, [draft])
  useEffect(() => {
    window.scrollTo(0, 0)
    document.title = (orderId ? 'Order details' : isHistory ? 'Order history' : 'Product catalogue') + ' · Fena'
    document.querySelector('main')?.focus({ preventScroll: true })
  }, [route, orderId, isHistory])

  function choose(address: string) {
    const normalized = address.trim().toLowerCase()
    if (normalized === email) return refresh()
    // Looking up another customer's history must not retarget an existing basket.
    setDraft((prev) =>
      isHistory && Object.keys(prev.basket).length
        ? { ...prev, historyEmail: normalized }
        : { ...prev, email: normalized, couponCode: '', historyEmail: undefined }
    )
  }
  function onCreated(order: Order) {
    setDraft({ ...blank, email: order.customerEmail })
    refresh()
    window.location.hash = 'orders/' + order.id
  }
  const updateBasket = useCallback(
    (update: (basket: Basket) => Basket) => setDraft((prev) => ({ ...prev, basket: update(prev.basket) })),
    []
  )
  const setCoupon = useCallback((couponCode: string) => setDraft((prev) => ({ ...prev, couponCode })), [])
  const basketCount = Object.values(draft.basket).reduce((sum, n) => sum + n, 0)
  const picker = { customer: customer.data, email, customerError: customer.error, choose }
  const otherTheme = theme === 'dark' ? 'light' : 'dark'

  return (
    <ToastProvider>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          document.querySelector('main')?.focus()
        }}
      >
        Skip to content
      </a>
      <header className="topbar">
        <div>
          <a className="brand" href="#new" aria-label="Fena Order desk home">
            <span>
              fena
              <i />
            </span>
            <span className="eyebrow">Order desk</span>
          </a>
          <nav className="segmented" aria-label="Main navigation">
            <a href="#new" aria-current={isOrders ? undefined : 'page'}>
              <LayoutGrid size={15} />
              Catalogue
              {isOrders && basketCount > 0 && (
                <small className="count" aria-hidden="true">
                  {basketCount}
                </small>
              )}
            </a>
            <a href="#orders" aria-current={isOrders ? 'page' : undefined}>
              <ReceiptText size={15} />
              Order history
            </a>
          </nav>
          <IconButton label={'Switch to ' + otherTheme + ' theme'} onClick={toggleTheme}>
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </IconButton>
        </div>
      </header>
      <main id="main-content" tabIndex={-1}>
        {orderId ? (
          <OrderDetails key={orderId} id={orderId} onMutation={refresh} />
        ) : isHistory ? (
          <History {...picker} />
        ) : (
          <Catalogue
            {...picker}
            products={catalog.data}
            catalogError={catalog.error}
            refresh={refresh}
            onCreated={onCreated}
            basket={draft.basket}
            updateBasket={updateBasket}
            couponCode={draft.couponCode}
            setCoupon={setCoupon}
          />
        )}
      </main>
    </ToastProvider>
  )
}
