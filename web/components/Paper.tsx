import { Check } from 'lucide-react'
import type { Quote } from '../../shared/contracts'
import { picturePosition } from '../lib/catalogue'
import { Amount } from './ui'

interface PaperProps {
  title: string
  /** Shown opposite the title: an item count or an order number. */
  aside: React.ReactNode
  meta: [string, string]
  children: React.ReactNode
}

/** The receipt surface. It stays paper-coloured in both themes. */
export function Paper({ title, aside, meta, children }: PaperProps) {
  return (
    <div className="paper-wrap">
      <div className="paper">
        <header>
          <div>
            <small aria-hidden="true">fena</small>
            <h2>{title}</h2>
          </div>
          {aside}
        </header>
        <p className="eyebrow">
          <span>{meta[0]}</span>
          <span>{meta[1]}</span>
        </p>
        {children}
      </div>
    </div>
  )
}

interface LineProps {
  productId: string
  name: string
  total: string
  children: React.ReactNode
}

/** One product on a receipt: its photo, name and line total, then whatever the caller adds below. */
export function Line({ productId, name, total, children }: LineProps) {
  const position = picturePosition(productId)
  return (
    <li>
      <span className="thumb" aria-hidden="true">
        {position && <span className="sprite" style={{ backgroundPosition: position }} />}
      </span>
      <div className="line-main">
        <div>
          <strong>{name}</strong>
          <span className="figure">{total}</span>
        </div>
        {children}
      </div>
    </li>
  )
}

export function Totals({ quote, stale = false }: { quote: Quote; stale?: boolean }) {
  const amount = (minor: number) => <Amount minor={minor} currency={quote.currency} />
  return (
    <dl className="totals" data-stale={stale || undefined} aria-busy={stale || undefined}>
      <div>
        <dt>Subtotal</dt>
        <dd>{amount(quote.subtotalMinor)}</dd>
      </div>
      {quote.couponCode && (
        <div className="discount">
          <dt>
            <Check size={13} />
            {quote.couponCode}
          </dt>
          <dd>−{amount(quote.discountMinor)}</dd>
        </div>
      )}
      <div>
        <dt>VAT ({quote.vatPercentage}%)</dt>
        <dd>{amount(quote.vatMinor)}</dd>
      </div>
      <div className="grand">
        <dt>Total</dt>
        <dd>
          <small>{quote.currency}</small> {amount(quote.totalMinor)}
        </dd>
      </div>
    </dl>
  )
}

/** A decorative barcode drawn from the order id, so every receipt looks like its own. */
export function Barcode({ seed }: { seed: string }) {
  let x = 0
  const bars = [...seed.replace(/[^0-9a-f]/gi, '')].map((digit, index) => {
    const value = parseInt(digit, 16)
    const bar = <rect key={index} x={x} width={1 + (value % 3)} height={28} />
    x += 2 + (value % 3) + ((value >> 2) % 3)
    return bar
  })
  return (
    <svg viewBox={`0 0 ${x} 28`} preserveAspectRatio="none" aria-hidden="true">
      {bars}
    </svg>
  )
}
