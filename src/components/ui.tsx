import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { Children, forwardRef, isValidElement, useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, ArrowLeft, LoaderCircle, X } from 'lucide-react'
import { navigate } from '../app/router'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; loading?: boolean }

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className = '', children, disabled, variant = 'primary', loading = false, ...props }, ref) {
  return (
    <button ref={ref} className={`button button--${variant} ${className}`} disabled={disabled || loading} {...props}>
      {loading ? <LoaderCircle className="spin" aria-hidden="true" size={18} /> : null}
      <span>{children}</span>
    </button>
  )
})

export function IconButton({ label, children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) {
  return <button className={`iconButton ${className}`} aria-label={label} {...props}>{children}</button>
}

export function BackButton({ fallback = '#/' }: { fallback?: string }) {
  return <button className="backButton" onClick={() => navigate(fallback)}><ArrowLeft size={18} aria-hidden="true" />Volver</button>
}

export function ScreenHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="screenHeader">
      <div className="screenHeader__copy">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {description ? <p className="screenHeader__description">{description}</p> : null}
      </div>
      {actions ? <div className="screenHeader__actions">{actions}</div> : null}
    </header>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const isGroup = Children.toArray(children).some((child) => isValidElement(child) && child.type === SegmentedControl)
  if (isGroup) {
    return <fieldset className="field"><legend className="field__label">{label}</legend>{children}{hint ? <span className="field__hint">{hint}</span> : null}</fieldset>
  }
  return <label className="field"><span className="field__label">{label}</span>{children}{hint ? <span className="field__hint">{hint}</span> : null}</label>
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className="input" {...props} />
}

export function SelectInput(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className="input" {...props} />
}

export function SegmentedControl<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; detail?: string }[]; onChange: (value: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={value === option.value} className={`segmented__option ${value === option.value ? 'is-active' : ''}`} onClick={() => onChange(option.value)}>
          <strong>{option.label}</strong>{option.detail ? <small>{option.detail}</small> : null}
        </button>
      ))}
    </div>
  )
}

export function Skeleton({ variant = 'line' }: { variant?: 'line' | 'title' | 'card' | 'chart' }) {
  return <div className={`skeleton skeleton--${variant}`} aria-hidden="true" />
}

export function LoadingScreen({ cards = 4 }: { cards?: number }) {
  return <div className="loadingGrid" aria-busy="true"><span className="srOnly">Cargando…</span><Skeleton variant="title" />{Array.from({ length: cards }, (_, index) => <Skeleton key={index} variant="card" />)}</div>
}

export function EmptyState({ icon, title, description, action }: { icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  return <section className="emptyState"><div className="emptyState__icon">{icon}</div><h2>{title}</h2><p>{description}</p>{action}</section>
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <section className="errorState" role="alert"><AlertTriangle aria-hidden="true" /><div><strong>No pudimos cargar esta vista</strong><p>{message}</p></div>{onRetry ? <Button variant="secondary" onClick={onRetry}>Reintentar</Button> : null}</section>
}

export function Toast({ message, tone = 'success' }: { message: string | null; tone?: 'success' | 'error' }) {
  return <AnimatePresence>{message ? <motion.div className={`toast toast--${tone}`} role="status" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}>{message}</motion.div> : null}</AnimatePresence>
}

export function ConfirmDialog({ open, title, description, confirmLabel, pending, onConfirm, onClose }: { open: boolean; title: string; description: string; confirmLabel: string; pending?: boolean; onConfirm: () => void; onClose: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  const pendingRef = useRef(Boolean(pending))

  useEffect(() => { onCloseRef.current = onClose }, [onClose])
  useEffect(() => {
    pendingRef.current = Boolean(pending)
    if (open && pending) dialogRef.current?.focus()
  }, [open, pending])

  useEffect(() => {
    if (!open) return
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    cancelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pendingRef.current) {
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
      if (!focusable.length) {
        event.preventDefault()
        dialogRef.current.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previousFocusRef.current?.focus()
    }
  }, [open])

  return (
    <AnimatePresence>
      {open ? <motion.div className="dialogBackdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) onClose() }}>
        <motion.section ref={dialogRef} tabIndex={-1} aria-busy={pending || undefined} className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-description" initial={{ opacity: 0, y: 24, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 14, scale: .98 }}>
          <IconButton className="dialog__close" label="Cerrar" onClick={onClose} disabled={pending}><X size={20} /></IconButton>
          <div className="dialog__icon"><AlertTriangle size={24} /></div>
          <h2 id="dialog-title">{title}</h2>
          <p id="dialog-description">{description}</p>
          <div className="dialog__actions"><Button ref={cancelRef} variant="secondary" onClick={onClose} disabled={pending}>Cancelar</Button><Button variant="danger" loading={pending} onClick={onConfirm}>{confirmLabel}</Button></div>
        </motion.section>
      </motion.div> : null}
    </AnimatePresence>
  )
}
