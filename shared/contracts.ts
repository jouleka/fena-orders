export const ORDER_PAGE_SIZE = 25

export type Currency = 'GBP' | 'EUR'
export type Country = 'GB' | 'IE'
export type Category = 'furniture' | 'electronics' | null

export interface Coupon {
  code: string
  expired: boolean
  discountPercentage: number
  category: Category
}

export interface Customer {
  id: string
  name: string
  email: string
  deliveryCountry: Country
  orderCurrency: Currency
  completedOrdersCount: number
  abandonedOrdersCount: number
  discountCoupons: Coupon[]
}

export interface Product {
  id: string
  name: string
  shortDescription: string
  inStock: number
  allowSellingWhenOutOfStock: boolean
  category: Category
  priceList: { gbpMinor?: number; eurMinor?: number }
}

export interface OrderInput {
  email: string
  items: { productId: string; quantity: number }[]
  couponCode?: string
}

export interface PricedLine {
  productId: string
  name: string
  quantity: number
  unitPriceMinor: number
  subtotalMinor: number
  discountMinor: number
  vatMinor: number
  totalMinor: number
}

export interface Quote {
  customerEmail: string
  deliveryCountry: Country
  currency: Currency
  couponCode: string | null
  vatPercentage: number
  items: PricedLine[]
  subtotalMinor: number
  discountMinor: number
  vatMinor: number
  totalMinor: number
}

export interface Order extends Quote {
  id: string
  createdAt: string
  expiresAt: string
  status: 'open' | 'confirmed' | 'cancelled' | 'refunded'
  paymentStatus: 'pending' | 'failed' | 'paid' | 'expired' | 'refunded'
}

export type OrderSummary = Pick<
  Order,
  'id' | 'createdAt' | 'expiresAt' | 'status' | 'paymentStatus' | 'totalMinor' | 'currency'
>
