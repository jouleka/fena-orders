import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (change: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', change)
      return () => list.removeEventListener('change', change)
    },
    [query]
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

type Theme = 'light' | 'dark'

/** index.html picks the saved or system theme before first paint. This keeps it and flips it. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme as Theme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    const colour = theme === 'dark' ? '#0f0e0c' : '#efeae0'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colour)
  }, [theme])
  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem('fena.theme', next)
    } catch {
      /* The choice still applies for this visit. */
    }
    setTheme(next)
  }, [theme])
  return [theme, toggle]
}

/** Glide a number towards its latest value, so totals feel like they are being counted. */
export function useTween(target: number, duration = 380): number {
  const [value, setValue] = useState(target)
  const shown = useRef(target)
  useEffect(() => {
    const from = shown.current
    if (from === target) return
    const started = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const t = prefersReducedMotion() ? 1 : Math.min(1, Math.max(0, (now - started) / duration))
      shown.current = Math.round(from + (target - from) * (1 - Math.pow(1 - t, 3)))
      setValue(shown.current)
      if (t < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, duration])
  return value
}

/** A page-wide shortcut. Plain keys are ignored while typing in a field or while a dialog is open. */
export function useHotkey(key: string, handler: (event: KeyboardEvent) => void, mod = false) {
  const latest = useRef(handler)
  latest.current = handler
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== key || mod !== (event.metaKey || event.ctrlKey) || event.altKey) return
      const typing = (event.target as Element).closest?.('input, select, textarea')
      if (mod || !(typing || document.querySelector('dialog[open]'))) latest.current(event)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [key, mod])
}

/** The current time, refreshed every second while `active`. `clock` returns milliseconds. */
export function useNow(clock: () => number, active = true): number {
  const [now, setNow] = useState(clock)
  useEffect(() => {
    if (!active) return
    setNow(clock())
    const timer = setInterval(() => setNow(clock()), 1000)
    return () => clearInterval(timer)
  }, [clock, active])
  return now
}
