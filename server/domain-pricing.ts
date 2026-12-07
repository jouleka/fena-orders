import type { Customer, OrderInput, PricedLine, Product, Quote } from '../shared/contracts.js'

import { DomainError } from './domain-error.js'

// All inputs are nonnegative integers. Round half up once per line, before summing the order.
function percentageOf(minor: number, percentage: number): number {
  return Math.floor((minor * percentage + 50) / 100)
}

export function priceCart(customer: Customer, products: Product[], input: OrderInput): Quote {
  const coupon = input.couponCode
    ? customer.discountCoupons.find((c) => c.code.toUpperCase() === input.couponCode)
    : undefined
  if (input.couponCode && (!coupon || coupon.expired)) {
    throw new DomainError(400, 'This coupon is unavailable for this customer.')
  }
  if (products.length !== input.items.length)
    throw new DomainError(404, 'A selected product could not be found.')
  if (coupon?.category && !products.some((p) => p.category === coupon.category)) {
    throw new DomainError(400, 'This coupon does not apply to the selected products.')
  }

  const byId = new Map(products.map((product) => [product.id, product]))
  const vatPercentage = customer.deliveryCountry === 'GB' ? 20 : 23
  const items = input.items.map(({ productId, quantity }): PricedLine => {
    const product = byId.get(productId)
    if (!product) throw new DomainError(404, 'A selected product could not be found.')
    const unitPriceMinor =
      customer.orderCurrency === 'GBP' ? product.priceList.gbpMinor : product.priceList.eurMinor
    if (unitPriceMinor === undefined) {
      throw new DomainError(409, `${product.name} has no ${customer.orderCurrency} price.`)
    }
    if (!product.allowSellingWhenOutOfStock && product.inStock < quantity) {
      throw new DomainError(409, `There is not enough stock of ${product.name}.`)
    }
    const subtotalMinor = unitPriceMinor * quantity
    const discountMinor =
      coupon && (!coupon.category || coupon.category === product.category)
        ? percentageOf(subtotalMinor, coupon.discountPercentage)
        : 0
    const net = subtotalMinor - discountMinor
    const vatMinor = percentageOf(net, vatPercentage)
    return {
      productId,
      name: product.name,
      quantity,
      unitPriceMinor,
      subtotalMinor,
      discountMinor,
      vatMinor,
      totalMinor: net + vatMinor
    }
  })
  const totals = items.reduce(
    (sum, item) => ({
      subtotalMinor: sum.subtotalMinor + item.subtotalMinor,
      discountMinor: sum.discountMinor + item.discountMinor,
      vatMinor: sum.vatMinor + item.vatMinor,
      totalMinor: sum.totalMinor + item.totalMinor
    }),
    { subtotalMinor: 0, discountMinor: 0, vatMinor: 0, totalMinor: 0 }
  )
  return {
    customerEmail: customer.email,
    deliveryCountry: customer.deliveryCountry,
    currency: customer.orderCurrency,
    couponCode: coupon?.code ?? null,
    vatPercentage,
    items,
    ...totals
  }
}
