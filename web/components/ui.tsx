import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LoaderCircle, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import type { Currency, Order } from '../../shared/contracts'
import { money } from '../api'
import { useTween } from '../lib/hooks'

export function Problem({ children, retry }: { children: React.ReactNode; retry?: () => void }) {
  return (
    <div className="callout" data-tone="bad" role="alert">
      <TriangleAlert size={16} />
      <span>{children}</span>
      {retry && <button onClick={retry}>Retry</button>}
    </div>
  )
}

export const Spinner = ({ size = 16 }: { size?: number }) => <LoaderCircle className="spinner" size={size} />

/** An amount that counts towards its new value whenever it changes. */
export function Amount({ minor, currency }: { minor: number; currency: Currency }) {
  return money(useTween(minor), currency)
}

/** A round button that shows only an icon. Its label names it for assistive technology and on hover. */
export function IconButton({ label, className = '', ...rest }: { label: string } & React.ComponentProps<'button'>) {
  return <button type="button" className={'icon-button ' + className} aria-label={label} title={label} {...rest} />
}

export function PageHead({ eyebrow, children }: { eyebrow: string; children: React.ReactNode }) {
  return (
    <header className="page-head">
      <p className="eyebrow">{eyebrow}</p>
      <h1>
        {children}
        <span className="dot">.</span>
      </h1>
    </header>
  )
}

/** What a list shows when it has nothing to list. */
export function Blank(props: { icon: LucideIcon; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="blank">
      <props.icon size={28} strokeWidth={1.4} />
      <h2>{props.title}</h2>
      <p>{props.text}</p>
      {props.children}
    </div>
  )
}

type Status = Order['status'] | Order['paymentStatus']
export const tones: Record<Status, 'wait' | 'bad' | 'good' | 'off' | 'back'> = {
  open: 'wait',
  pending: 'wait',
  failed: 'bad',
  confirmed: 'good',
  paid: 'good',
  cancelled: 'off',
  expired: 'off',
  refunded: 'back'
}

export function StatusPill({ value }: { value: Status }) {
  return (
    <span className="pill" data-tone={tones[value]}>
      {value[0].toUpperCase() + value.slice(1)}
    </span>
  )
}

/* ---------- Toasts ---------- */

interface Toast {
  id: number
  message: string
  action?: { label: string; run: () => void }
}

const ToastContext = createContext({
  notify: (_message: string, _action?: Toast['action']) => {},
  /** A modal dialog makes the rest of the page inert, so toasts move inside it while it is open. */
  setHost: (_host: HTMLElement | null) => {},
  /** Withdraw offers such as Undo once the thing they act on has moved on. */
  dropActions: () => {}
})
export const useToasts = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [host, setHost] = useState<HTMLElement | null>(null)
  const nextId = useRef(1)
  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), [])
  const api = useMemo(
    () => ({
      // A new message replaces plain ones. Only the latest undo stays alongside it.
      notify: (message: string, action?: Toast['action']) =>
        setToasts((list) => [...list.filter((t) => t.action).slice(-1), { id: nextId.current++, message, action }]),
      setHost,
      dropActions: () => setToasts((list) => list.filter((t) => !t.action))
    }),
    []
  )
  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <ToastItem key={toast.id} toast={toast} dismiss={() => dismiss(toast.id)} />
          ))}
        </div>,
        host?.isConnected ? host : document.body
      )}
    </ToastContext.Provider>
  )
}

/** A toast leaves by itself, unless the pointer or the keyboard focus is resting on it. */
function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: () => void }) {
  const [held, setHeld] = useState(false)
  const leave = useRef(dismiss)
  leave.current = dismiss
  useEffect(() => {
    if (held) return
    const timer = setTimeout(() => leave.current(), toast.action ? 6000 : 3500)
    return () => clearTimeout(timer)
  }, [held, toast.action])
  const hold = () => setHeld(true)
  const release = () => setHeld(false)
  return (
    <div onPointerEnter={hold} onPointerLeave={release} onFocus={hold} onBlur={release}>
      {toast.message}
      {toast.action && (
        <button
          className="action"
          onClick={() => {
            toast.action?.run()
            dismiss()
          }}
        >
          {toast.action.label}
        </button>
      )}
      <IconButton label="Dismiss" onClick={dismiss}>
        <X size={14} />
      </IconButton>
    </div>
  )
}
