import type { Category, Currency, Product } from '../../shared/contracts'

export type Basket = Record<string, number>

export const MAX_QUANTITY = 999

/** Position of a product's photo in the 3 × 2 sprite sheet. */
const pictures = ['oak-tray', 'task-lamp', 'linen-mat', 'peg-rail', 'pocket-speaker', 'bookends']
export function picturePosition(productId: string): string | undefined {
  const cell = pictures.indexOf(productId)
  return cell < 0 ? undefined : (cell % 3) * 50 + '% ' + Math.floor(cell / 3) * 100 + '%'
}

export const filters = ['All', 'Furniture', 'Electronics', 'Other'] as const
export type Filter = (typeof filters)[number]

export const categoryLabel = (category: Category): Exclude<Filter, 'All'> =>
  category === 'furniture' ? 'Furniture' : category === 'electronics' ? 'Electronics' : 'Other'

export const unitPrice = (product: Product, currency: Currency) =>
  currency === 'GBP' ? product.priceList.gbpMinor : product.priceList.eurMinor

/** The most units of a product one draft may hold. */
export const maxQuantity = (product: Product) =>
  product.allowSellingWhenOutOfStock ? MAX_QUANTITY : Math.min(MAX_QUANTITY, Math.max(0, product.inStock))

export const sorts = {
  featured: 'Featured',
  'price-asc': 'Price: low to high',
  'price-desc': 'Price: high to low',
  name: 'Name'
} as const
export type Sort = keyof typeof sorts

export function arrange(products: Product[], currency: Currency, sort: Sort): Product[] {
  if (sort === 'featured') return products
  if (sort === 'name') return [...products].sort((a, b) => a.name.localeCompare(b.name))
  // Products without a price in this currency always sink to the end.
  const rank = (product: Product) => {
    const price = unitPrice(product, currency)
    return price === undefined ? Infinity : sort === 'price-asc' ? price : -price
  }
  return [...products].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) < rank(b) ? -1 : 1))
}
