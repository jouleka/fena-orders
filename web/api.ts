import { useEffect, useState } from 'react'
import type { Currency, Country } from '../shared/contracts'

export class HttpError extends Error {
  constructor(
    readonly status: number,
    description: string
  ) {
    super(description)
  }
}

// The countdown follows the API clock, even if the device clock changes while the order is open.
let serverEpoch: number | undefined
export function serverNow(): number {
  return serverEpoch === undefined ? Date.now() : serverEpoch + performance.now()
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, init)
  const serverDate = Date.parse(response.headers.get('Date') ?? '')
  if (Number.isFinite(serverDate)) serverEpoch = serverDate - performance.now()
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new HttpError(
      response.status,
      typeof body.error === 'string' ? body.error : 'The request could not be completed. Please try again.'
    )
  }
  return response.json() as Promise<T>
}

export function message(error: unknown) {
  return error instanceof TypeError
    ? 'Could not reach the order desk. Check your connection and try again.'
    : error instanceof Error
      ? error.message
      : 'Something went wrong. Please try again.'
}

/** Hide responses from a previous customer or cart as soon as the request changes. */
export function useResource<T>(path: string | null, revision = 0, postBody?: string) {
  const key = JSON.stringify([path, postBody])
  const [result, setResult] = useState<{ key: string; data?: T; error?: string } | null>(null)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    const options: RequestInit = { signal: controller.signal }
    if (postBody !== undefined) {
      options.method = 'POST'
      options.headers = { 'Content-Type': 'application/json' }
      options.body = postBody
    }
    request<T>(path, options)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key, error: message(error) })
      })
    return () => controller.abort()
  }, [path, key, postBody, revision])
  return result?.key === key ? result : { key }
}

const moneyFormats: Record<Currency, Intl.NumberFormat> = {
  GBP: new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }),
  EUR: new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR' })
}
export const money = (minor: number, currency: Currency) => moneyFormats[currency].format(minor / 100)

export const countryName = (country: Country) => (country === 'GB' ? 'United Kingdom' : 'Ireland')

const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
})
export const dateTime = (iso: string) => dateTimeFormat.format(new Date(iso))

export const orderNumber = (id: string) => '#' + id.slice(0, 8).toUpperCase()

/** Whole seconds from `now` (in milliseconds) until an ISO time, never negative. */
export const secondsUntil = (iso: string, now: number) => Math.max(0, Math.floor((Date.parse(iso) - now) / 1000))

/** Seconds as m:ss. */
export const minutes = (seconds: number) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
