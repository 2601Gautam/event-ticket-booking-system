import { useEffect, useRef, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { message } from './api'

export function ErrorNotice({ error }: { error: unknown }) {
  return (
    <p role="alert" className="notice error">
      <AlertTriangle aria-hidden size={18} />
      <span>{message(error)}</span>
    </p>
  )
}

export function Loading() {
  return (
    <div className="loading-state" role="status">
      <span>Loading…</span>
      <div aria-hidden="true" className="skeleton-lines">
        <i />
        <i />
        <i />
      </div>
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="empty">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const before = document.activeElement
    const dialog = ref.current!
    dialog.showModal()
    return () => {
      dialog.close()
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function MissingPage({ admin = false }: { admin?: boolean }) {
  return (
    <section className="route-message">
      <h1>Page not found</h1>
      <p className="muted">This address doesn’t lead to a page on House List.</p>
      <Link className="button primary" to={admin ? '/admin/events' : '/events'}>
        {admin ? 'Manage events' : 'Explore events'}
      </Link>
    </section>
  )
}