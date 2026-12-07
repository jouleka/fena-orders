import type { OrderInput } from '../shared/contracts.js'
import { DomainError } from './domain-error.js'

function invalid(message: string): never {
  throw new DomainError(400, message)
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Send a JSON object.')
  return value as Record<string, unknown>
}

function shortText(value: unknown, field: string, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit || /[\x00-\x1f\x7f]/.test(value)) {
    invalid(`Enter a valid ${field}.`)
  }
  return value.trim()
}

export function readEmail(value: unknown): string {
  const email = shortText(value, 'customer email', 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalid('Enter a valid customer email.')
  return email
}

export function readCart(value: unknown): OrderInput {
  const body = record(value)
  const email = readEmail(body.email)
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 100) {
    invalid('Choose between 1 and 100 distinct products.')
  }
  const seen = new Set<string>()
  const items = body.items.map((value: unknown) => {
    const item = record(value)
    const productId = shortText(item.productId, 'product ID', 100)
    if (seen.has(productId)) invalid('Each product must appear once. Change its quantity instead.')
    seen.add(productId)
    const quantity = item.quantity
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
      invalid('Quantities must be whole numbers between 1 and 999.')
    }
    return { productId, quantity }
  })
  const couponCode =
    body.couponCode === undefined ? undefined : shortText(body.couponCode, 'coupon code', 100)
  // Canonical order makes a retry independent of the order of items in the request.
  items.sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0))
  return { email, items, couponCode: couponCode?.toUpperCase() }
}

export function readKey(key: string | undefined): string {
  if (!key || !/^[!-~]{1,128}$/.test(key))
    invalid('Supply an Idempotency-Key of 1 to 128 visible ASCII characters.')
  return key
}

export function readOutcome(value: unknown): 'success' | 'failure' {
  const { outcome } = record(value)
  if (outcome !== 'success' && outcome !== 'failure') invalid('Choose a success or failure payment outcome.')
  return outcome
}

export function requireFullRefund(value: unknown): void {
  if (value !== undefined && Object.keys(record(value)).length)
    invalid('Only full refunds are supported. Send an empty request.')
}
