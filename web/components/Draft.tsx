import { ArrowRight, Check, Minus, Plus, X } from 'lucide-react'
import { money } from '../api'
import { MAX_QUANTITY, maxQuantity, unitPrice } from '../lib/catalogue'
import type { Draft as DraftState } from '../lib/draft'
import { Line, Paper, Totals } from './Paper'
import { IconButton, Problem, Spinner } from './ui'

const today = () => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })

/** The order being built, drawn as a receipt: lines, coupons, totals and the button that places it. */
export function Draft({ draft }: { draft: DraftState }) {
  const { customer, lines, count, quote, pending, busy } = draft
  const hint = !lines.length
    ? 'Totals appear once the draft has items.'
    : Object.keys(draft.invalid).length
      ? 'Correct the item quantity to calculate your total.'
      : !customer
        ? 'Choose a customer to calculate VAT.'
        : !draft.quoteError && 'Calculating your total…'
  const badge = (
    <span
      className="count"
      data-draft-target
      data-empty={count === 0 || undefined}
      aria-live="polite"
      aria-label={count + (count === 1 ? ' item' : ' items')}
    >
      {count}
    </span>
  )
  return (
    <Paper title="Order draft" aside={badge} meta={[today(), customer?.email ?? 'No customer yet']}>
      {lines.length ? (
        <ul className="lines">
          {lines.map(([id, quantity]) => (
            <DraftLine key={id} id={id} quantity={quantity} draft={draft} />
          ))}
        </ul>
      ) : (
        <div className="draft-empty">
          <i />
          <i />
          <i />
          <strong>Nothing on the draft yet</strong>
          Press Add on a product and it lands here.
        </div>
      )}
      {lines.length > 0 && <Coupons draft={draft} />}

      <div className="draft-checkout">
        {quote ? (
          <Totals quote={quote} stale={draft.stale} />
        ) : (
          <dl className="totals">
            <div className="grand">
              <dt>Total</dt>
              <dd>—</dd>
            </div>
          </dl>
        )}
        {!quote && hint && <p className="note">{hint}</p>}
        {draft.quoteError && <Problem retry={draft.retryQuote}>{draft.quoteError}</Problem>}
        {draft.error && <Problem>{draft.error}</Problem>}
        {pending && !busy && (
          <p className="callout" data-tone="wait" role="status">
            The order request for {pending.email} has no confirmed result. Recover it to check whether an order
            was created.
          </p>
        )}
        <button className="button primary block" disabled={!draft.canCreate} onClick={draft.create}>
          {busy ? <Spinner /> : null}
          {busy ? 'Creating order…' : pending ? 'Recover order' : 'Create order'}
          {!busy && <ArrowRight size={17} />}
        </button>
        <p className="eyebrow">
          {pending && !busy
            ? 'The draft is locked until this request is settled.'
            : 'Creating an order reserves its stock for ten minutes.'}
        </p>
      </div>
    </Paper>
  )
}

function DraftLine({ id, quantity, draft }: { id: string; quantity: number; draft: DraftState }) {
  const { currency, locked, setQuantity, remove } = draft
  const product = draft.products?.find((p) => p.id === id)
  const name = product?.name ?? id
  const price = product && unitPrice(product, currency)
  const max = product ? maxQuantity(product) : quantity
  const typed = draft.invalid[id]
  const invalid = typed !== undefined
  return (
    <Line productId={id} name={name} total={price === undefined || invalid ? '—' : money(price * quantity, currency)}>
      <div className="line-controls">
        <div className="stepper">
          <IconButton
            label={'Decrease ' + name + ' quantity'}
            disabled={locked}
            onClick={() => (quantity > 1 ? setQuantity(id, quantity - 1) : remove(id))}
          >
            <Minus size={13} />
          </IconButton>
          <input
            type="number"
            inputMode="numeric"
            aria-label={'Quantity of ' + name}
            aria-invalid={invalid}
            aria-describedby={invalid ? 'quantity-error-' + id : undefined}
            min={1}
            max={max}
            required
            value={typed ?? quantity}
            disabled={locked}
            onFocus={(event) => event.currentTarget.select()}
            onChange={({ currentTarget: field }) =>
              field.validity.valid ? setQuantity(id, field.valueAsNumber) : draft.markInvalid(id, field.value)
            }
          />
          <IconButton
            label={'Increase ' + name + ' quantity'}
            disabled={locked || quantity >= Math.min(max, MAX_QUANTITY)}
            onClick={() => setQuantity(id, quantity + 1)}
          >
            <Plus size={13} />
          </IconButton>
        </div>
        {price !== undefined && <small>{money(price, currency)} each</small>}
        <IconButton label={'Remove ' + name} disabled={locked} onClick={() => remove(id)}>
          <X size={15} />
        </IconButton>
      </div>
      {invalid && (
        <p id={'quantity-error-' + id} role="status">
          {max > 0 ? 'Enter a whole quantity from 1 to ' + max + '.' : 'This item is out of stock. Remove it to continue.'}
        </p>
      )}
    </Line>
  )
}

function Coupons({ draft }: { draft: DraftState }) {
  const coupons = draft.customer?.discountCoupons.filter((coupon) => !coupon.expired) ?? []
  if (!coupons.length) return null
  return (
    <fieldset className="coupons">
      <legend className="eyebrow">Discount coupon</legend>
      {coupons.map(({ code, category, discountPercentage }) => {
        const selected = code === draft.couponCode
        const usable = category === null || draft.categories.has(category)
        return (
          <button
            key={code}
            className="ticket"
            aria-pressed={selected}
            disabled={draft.locked || (!usable && !selected)}
            onClick={() => draft.setCoupon(selected ? '' : code)}
          >
            <b>
              {discountPercentage}
              <small>%</small>
            </b>
            <span>
              {code}
              <small>
                {category === null ? 'Off everything' : usable ? 'Off ' + category : 'Add ' + category + ' to use'}
              </small>
            </span>
            <i>{selected && <Check size={14} />}</i>
          </button>
        )
      })}
    </fieldset>
  )
}
