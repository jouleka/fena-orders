import { memo, useRef } from 'react'
import { Minus, Package, Plus } from 'lucide-react'
import type { Currency, Product } from '../../shared/contracts'
import { money } from '../api'
import { categoryLabel, maxQuantity, picturePosition, unitPrice } from '../lib/catalogue'
import { flyToDraft } from '../lib/fx'

interface Props {
  product: Product
  currency: Currency
  quantity: number
  locked: boolean
  change: (productId: string, next: number) => void
}

export const ProductCard = memo(function ProductCard({ product, currency, quantity, locked, change }: Props) {
  const media = useRef<HTMLDivElement>(null)
  const plus = useRef<HTMLButtonElement>(null)
  const { name, inStock } = product
  const price = unitPrice(product, currency)
  const limit = maxQuantity(product)
  const blocked = price === undefined || limit === 0
  const atLimit = quantity >= limit
  const position = picturePosition(product.id)
  const [stock, tone] =
    price === undefined
      ? ['No ' + currency + ' price', 'off']
      : limit === 0
        ? ['Sold out', 'off']
        : inStock <= 0
          ? ['Backorder', 'back']
          : atLimit
            ? ['All ' + limit + ' in draft', 'wait']
            : inStock <= 3 && limit === inStock
              ? ['Only ' + inStock + ' left', 'wait']
              : [inStock + ' in stock', 'good']

  return (
    <article className="card surface" data-in-draft={quantity > 0 || undefined} data-blocked={blocked || undefined}>
      <div className="card-media" ref={media}>
        {position ? <span className="sprite" style={{ backgroundPosition: position }} /> : <Package size={36} />}
        <span className="pill" data-tone={tone}>
          {stock}
        </span>
      </div>
      <div className="card-body">
        <span className="eyebrow">{categoryLabel(product.category)}</span>
        <h3>{name}</h3>
        <p>{product.shortDescription}</p>
        <div className="card-foot">
          <div className="price">
            <strong>{price === undefined ? 'Unavailable' : money(price, currency)}</strong>
            {price !== undefined && <small>excl. VAT</small>}
          </div>
          <div className="qty">
            {quantity > 0 && (
              <>
                <button
                  aria-label={'Remove one ' + name + ' from draft'}
                  disabled={locked}
                  onClick={() => {
                    // The minus button disappears at zero. Keep the keyboard on this card.
                    if (quantity === 1) plus.current?.focus()
                    change(product.id, quantity - 1)
                  }}
                >
                  <Minus size={15} />
                </button>
                <span key={quantity} aria-hidden="true">
                  {quantity}
                </span>
              </>
            )}
            <button
              ref={plus}
              aria-label={'Add ' + name + ' to draft'}
              title={atLimit && !blocked ? 'All available stock is in the draft' : undefined}
              disabled={locked || blocked || atLimit}
              onClick={() => {
                change(product.id, quantity + 1)
                flyToDraft(media.current)
              }}
            >
              <Plus size={16} />
              {quantity === 0 && 'Add'}
            </button>
          </div>
        </div>
      </div>
    </article>
  )
})

export function ProductSkeleton() {
  return (
    <div className="card surface" aria-hidden="true">
      <div className="card-media skeleton" />
      <div className="card-body">
        <span className="skeleton" />
        <span className="skeleton" />
        <span className="skeleton" />
      </div>
    </div>
  )
}
