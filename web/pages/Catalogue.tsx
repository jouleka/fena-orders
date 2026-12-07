import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Search, ShoppingBag, X } from 'lucide-react'
import type { Customer, Order, Product } from '../../shared/contracts'
import { money } from '../api'
import { CustomerBar } from '../components/CustomerBar'
import { Draft } from '../components/Draft'
import { ProductCard, ProductSkeleton } from '../components/ProductCard'
import { Blank, IconButton, PageHead, Problem, useToasts } from '../components/ui'
import { arrange, categoryLabel, filters, sorts, type Basket, type Filter, type Sort } from '../lib/catalogue'
import { useDraft } from '../lib/draft'
import { useHotkey, useMediaQuery } from '../lib/hooks'

interface Props {
  products?: Product[]
  catalogError?: string
  refresh: () => void
  customer?: Customer
  email: string
  customerError?: string
  choose: (email: string) => void
  onCreated: (order: Order) => void
  basket: Basket
  updateBasket: (update: (basket: Basket) => Basket) => void
  couponCode: string
  setCoupon: (value: string) => void
}

export function Catalogue({ catalogError, email, customerError, choose, ...rest }: Props) {
  const { products, customer, basket, refresh } = rest
  const draft = useDraft(rest)
  const { currency, count, locked } = draft
  useHotkey('Enter', () => void draft.create(), true)

  const [filter, setFilter] = useState<Filter>('All')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<Sort>('featured')
  const searchField = useRef<HTMLInputElement>(null)
  useHotkey('/', (event) => {
    event.preventDefault()
    searchField.current?.focus()
  })
  const term = search.trim().toLowerCase()
  const matching = products?.filter((p) =>
    [p.name, p.shortDescription, categoryLabel(p.category)].join(' ').toLowerCase().includes(term)
  )
  const within = (item: Filter) => matching?.filter((p) => item === 'All' || categoryLabel(p.category) === item)
  const visible = matching && arrange(within(filter)!, currency, sort)

  // Wide screens keep the draft beside the catalogue. Small ones open it as a sheet.
  const wide = useMediaQuery('(min-width: 1080px)')
  const [sheetOpen, setSheetOpen] = useState(false)
  const sheet = useRef<HTMLDialogElement>(null)
  const { setHost } = useToasts()
  useEffect(() => {
    const dialog = sheet.current
    // The sheet is gone on a wide screen, so it cannot stay open.
    if (!dialog) return setSheetOpen(false)
    if (sheetOpen && !dialog.open) dialog.showModal()
    if (!sheetOpen && dialog.open) dialog.close()
    setHost(sheetOpen ? dialog : null)
    return () => setHost(null)
  }, [sheetOpen, wide, setHost])
  const barHidden = count === 0 && !draft.pending

  return (
    <div className="page">
      <PageHead eyebrow="New order">Build an order</PageHead>
      <CustomerBar
        customer={customer}
        email={email}
        error={customerError}
        prompt="Email address for this order"
        disabled={locked}
        choose={choose}
      />

      <div className="workspace">
        <section className="catalogue" aria-label="Product catalogue">
          <div className="toolbar">
            <div className="field search">
              <Search size={16} />
              <input
                ref={searchField}
                type="search"
                placeholder="Search products"
                aria-label="Search products"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return
                  setSearch('')
                  event.currentTarget.blur()
                }}
              />
              {search ? (
                <IconButton
                  label="Clear search"
                  onClick={() => {
                    setSearch('')
                    searchField.current?.focus()
                  }}
                >
                  <X size={14} />
                </IconButton>
              ) : (
                <kbd aria-hidden="true">/</kbd>
              )}
            </div>
            <div className="segmented" role="group" aria-label="Product category">
              {filters.map((item) => (
                <button key={item} aria-pressed={filter === item} onClick={() => setFilter(item)}>
                  {item}
                  <small>{within(item)?.length}</small>
                </button>
              ))}
            </div>
            <select aria-label="Sort products" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              {Object.entries(sorts).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <p className="eyebrow">
            <span>{visible ? visible.length + (visible.length === 1 ? ' product' : ' products') : 'Catalogue'}</span>
            <span>Prices in {currency}, excluding VAT</span>
          </p>

          {catalogError ? (
            <Problem retry={refresh}>{catalogError}</Problem>
          ) : !visible ? (
            <div className="grid" role="status" aria-label="Loading products…">
              {Array.from({ length: 6 }, (_, index) => (
                <ProductSkeleton key={index} />
              ))}
            </div>
          ) : visible.length ? (
            <div className="grid stagger">
              {visible.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  currency={currency}
                  quantity={basket[product.id] ?? 0}
                  locked={locked}
                  change={draft.setQuantity}
                />
              ))}
            </div>
          ) : (
            <Blank icon={Search} title="No products match" text="Try another word or a different category.">
              <button
                className="button ghost small"
                onClick={() => {
                  setSearch('')
                  setFilter('All')
                }}
              >
                Clear filters
              </button>
            </Blank>
          )}
        </section>

        {wide ? (
          <aside className="draft-rail" aria-label="Order draft">
            <Draft draft={draft} />
          </aside>
        ) : (
          <dialog
            ref={sheet}
            className="sheet"
            aria-label="Order draft"
            onClose={() => setSheetOpen(false)}
            // A click on the backdrop lands on the dialog element itself.
            onClick={(event) => event.target === event.currentTarget && setSheetOpen(false)}
          >
            <IconButton label="Close draft" onClick={() => setSheetOpen(false)}>
              <X size={18} />
            </IconButton>
            <Draft draft={draft} />
          </dialog>
        )}
      </div>

      {!wide && !sheetOpen && (
        <button className="draft-bar" inert={barHidden} onClick={() => setSheetOpen(true)}>
          <span>
            <ShoppingBag size={18} />
            <span className="count" data-draft-target aria-label={count + ' items'}>
              {count}
            </span>
          </span>
          View draft
          <span className="figure">{draft.quote && money(draft.quote.totalMinor, draft.quote.currency)}</span>
          <ArrowUpRight size={18} />
        </button>
      )}
    </div>
  )
}
