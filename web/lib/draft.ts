import { useCallback, useEffect, useRef, useState } from 'react'
import type { Customer, Order, OrderInput, Product, Quote } from '../../shared/contracts'
import { HttpError, message, request, useResource } from '../api'
import { useToasts } from '../components/ui'
import type { Basket } from './catalogue'

/**
 * A checkout attempt is the exact request body plus its idempotency key. It is kept until the
 * server confirms a result, so a lost response can be recovered instead of ordering twice.
 */
interface Attempt {
  email: string
  body: string
  key: string
}

function restoreAttempt(): Attempt | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem('fena.checkout') ?? 'null')
    const email = JSON.parse(saved.body).email
    return typeof saved.key === 'string' && typeof email === 'string' ? { ...saved, email } : null
  } catch {
    return null
  }
}

// The in-memory copy also survives navigation if browser storage is unavailable.
let activeAttempt = restoreAttempt()

function saveAttempt(attempt: Attempt | null) {
  activeAttempt = attempt
  try {
    if (attempt) sessionStorage.setItem('fena.checkout', JSON.stringify(attempt))
    else sessionStorage.removeItem('fena.checkout')
  } catch {
    /* The in-memory key can still recover this checkout. */
  }
}

interface Options {
  products?: Product[]
  customer?: Customer
  basket: Basket
  updateBasket: (update: (basket: Basket) => Basket) => void
  couponCode: string
  setCoupon: (code: string) => void
  /** Reload the catalogue and the customer after a failed checkout. */
  refresh: () => void
  onCreated: (order: Order) => void
}

/** Everything the order draft knows and can do: its lines, its price and placing the order. */
export function useDraft(options: Options) {
  const { products, customer, basket, updateBasket, couponCode, setCoupon, refresh, onCreated } = options
  const { notify, dropActions } = useToasts()
  const [busy, setBusy] = useState(false)
  const [pending, setPendingState] = useState(activeAttempt)
  function setPending(attempt: Attempt | null) {
    saveAttempt(attempt)
    setPendingState(attempt)
  }
  const [error, setError] = useState('')
  const [quoteRevision, setQuoteRevision] = useState(0)
  // Preserve invalid text while the customer corrects it. Only valid quantities enter the basket.
  const [invalid, setInvalid] = useState<Record<string, string>>({})
  const locked = busy || !!pending

  const lines = Object.entries(basket)
  const categories = new Set(products?.filter((p) => basket[p.id]).map((p) => p.category))
  const hasInvalid = lines.some(([id]) => invalid[id] !== undefined)
  const body =
    customer && lines.length && !hasInvalid
      ? JSON.stringify({
          email: customer.email,
          items: lines.map(([productId, quantity]) => ({ productId, quantity })),
          ...(couponCode && { couponCode })
        } satisfies OrderInput)
      : undefined
  const quote = useResource<Quote>(body ? '/quote' : null, quoteRevision, body)
  // An error describes one request. It goes as soon as the draft changes.
  useEffect(() => setError(''), [body])

  // Keep the last totals on screen, dimmed, while the next price is on its way. Only a price
  // for exactly this basket can be ordered.
  const [lastQuote, setLastQuote] = useState<Quote>()
  useEffect(() => {
    if (quote.data) setLastQuote(quote.data)
  }, [quote.data])
  const shown =
    quote.data ?? (body && !quote.error && lastQuote?.customerEmail === customer?.email ? lastQuote : undefined)

  // A category coupon cannot stay on a draft that no longer holds that category.
  const coupon = customer?.discountCoupons.find((c) => c.code === couponCode)
  const orphaned = !locked && !!products && lines.length > 0 && !!coupon?.category && !categories.has(coupon.category)
  useEffect(() => {
    if (!orphaned || !coupon) return
    setCoupon('')
    notify(coupon.code + ' removed. The draft has no ' + coupon.category + ' items.')
  }, [orphaned, coupon, setCoupon, notify])

  // Stable, so product cards that did not change are not rendered again.
  const setQuantity = useCallback(
    (productId: string, next: number) => {
      setInvalid(({ [productId]: _, ...rest }) => rest)
      updateBasket(({ [productId]: _, ...rest }) => (next > 0 ? { ...rest, [productId]: next } : rest))
    },
    [updateBasket]
  )
  // An Undo offer belongs to this draft. It must not outlive it, or reach a locked one.
  useEffect(() => dropActions, [dropActions])
  function remove(productId: string) {
    const previous = basket[productId]
    setQuantity(productId, 0)
    notify('Removed ' + (products?.find((p) => p.id === productId)?.name ?? 'Item') + ' from the draft.', {
      label: 'Undo',
      // Put the line back only if it has not been added again in the meantime.
      run: () => updateBasket((current) => (current[productId] ? current : { ...current, [productId]: previous }))
    })
  }

  const creating = useRef(false)
  async function create() {
    const attempt =
      pending ?? (body && customer && quote.data ? { body, email: customer.email, key: crypto.randomUUID() } : null)
    // The ref also stops a second trigger that arrives before `busy` has rendered.
    if (!attempt || creating.current) return
    creating.current = true
    dropActions()
    setBusy(true)
    setError('')
    setPending(attempt)
    try {
      const order = await request<Order>('/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: attempt.body
      })
      setPending(null)
      onCreated(order)
    } catch (e) {
      // A refusal is final. Anything else leaves the attempt in place to be recovered.
      if (e instanceof HttpError && e.status >= 400 && e.status < 500) setPending(null)
      setError(message(e))
      refresh()
      setQuoteRevision((v) => v + 1)
    } finally {
      creating.current = false
      setBusy(false)
    }
  }

  return {
    products,
    customer,
    currency: customer?.orderCurrency ?? 'GBP',
    lines,
    count: lines.reduce((sum, [, n]) => sum + n, 0),
    categories,
    invalid,
    markInvalid: (productId: string, text: string) => setInvalid((current) => ({ ...current, [productId]: text })),
    setQuantity,
    remove,
    couponCode,
    setCoupon,
    quote: shown,
    /** The totals belong to the previous basket while a new price is on its way. */
    stale: !quote.data && !!shown,
    quoteError: pending ? undefined : quote.error,
    retryQuote: () => setQuoteRevision((v) => v + 1),
    error,
    pending,
    busy,
    locked,
    canCreate: !busy && (!!pending || (!!quote.data && !!customer)),
    create
  }
}

export type Draft = ReturnType<typeof useDraft>
