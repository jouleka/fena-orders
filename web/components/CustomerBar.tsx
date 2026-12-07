import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Mail, Repeat2 } from 'lucide-react'
import type { Customer } from '../../shared/contracts'
import { countryName } from '../api'
import { Problem, Spinner } from './ui'

const demos = [
  { label: 'UK', sign: '£', email: 'alex@example.test' },
  { label: 'Ireland', sign: '€', email: 'aoife@example.test' }
]

export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <li>
      <small className="eyebrow">{label}</small>
      {children}
    </li>
  )
}

interface Props {
  customer?: Customer
  email: string
  error?: string
  choose: (email: string) => void
  disabled?: boolean
  /** What the lookup is for, shown above the field. */
  prompt: string
  /** Extra facts shown beside a chosen customer. */
  children?: React.ReactNode
}

export function CustomerBar({ customer, email, error, choose, disabled = false, prompt, children }: Props) {
  const [entry, setEntry] = useState(email)
  const field = useRef<HTMLInputElement>(null)
  const refocus = useRef(false)
  const loading = !!email && !customer && !error
  // After "Change", put the keyboard back in the field with the old address selected.
  useEffect(() => {
    if (customer || !refocus.current) return
    refocus.current = false
    field.current?.focus()
    field.current?.select()
  }, [customer])

  if (customer)
    return (
      <section className="customer surface" aria-label="Customer">
        <span className="avatar" aria-hidden="true">
          {customer.name.replace(/(\S)\S*\s*/g, '$1').slice(0, 2).toUpperCase()}
        </span>
        <div className="customer-id">
          <strong>{customer.name}</strong>
          <span>{customer.email}</span>
        </div>
        <ul className="facts">
          <Fact label="Delivers to">{countryName(customer.deliveryCountry)}</Fact>
          <Fact label="Pays in">{customer.orderCurrency}</Fact>
          {children ?? (
            <Fact label="Coupons">{customer.discountCoupons.filter((c) => !c.expired).length || 'None'}</Fact>
          )}
        </ul>
        <button
          className="button ghost small"
          aria-label="Change customer"
          title="Change customer"
          disabled={disabled}
          onClick={() => {
            setEntry(customer.email)
            refocus.current = true
            choose('')
          }}
        >
          <Repeat2 size={15} />
          <span>Change</span>
        </button>
      </section>
    )

  return (
    <section className="customer surface" aria-label="Customer">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          choose(entry.trim())
        }}
      >
        <span className="eyebrow" aria-hidden="true">
          {prompt}
        </span>
        <div className="field">
          <Mail size={17} />
          <input
            ref={field}
            type="email"
            aria-label="Customer email"
            autoComplete="email"
            placeholder="customer@example.com"
            required
            value={entry}
            disabled={disabled}
            onChange={(event) => setEntry(event.target.value)}
          />
          <button type="submit" aria-label="Look up customer" title="Look up customer" disabled={disabled || !entry.trim()}>
            {loading ? <Spinner /> : <ArrowRight size={17} />}
          </button>
        </div>
      </form>
      <div className="demos">
        or try a demo customer
        {demos.map((demo) => (
          <button
            key={demo.email}
            className="button ghost chip"
            disabled={disabled}
            onClick={() => {
              setEntry(demo.email)
              choose(demo.email)
            }}
          >
            <span className="count" aria-hidden="true">
              {demo.sign}
            </span>
            {demo.label}
          </button>
        ))}
      </div>
      {loading && (
        <p className="note" role="status">
          Finding customer…
        </p>
      )}
      {error && <Problem>{error}</Problem>}
    </section>
  )
}
