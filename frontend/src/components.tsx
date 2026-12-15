import { useEffect, useId, useRef, type ReactNode } from 'react'
import {
  AlertCircle, ChevronLeft, ChevronRight, Database, LoaderCircle, X, type LucideIcon,
} from 'lucide-react'
import type { Dataset, Language } from './api'

export const number = (value: number) => value.toLocaleString('en-US')
export const lang = (language: Language) => language === 'java' ? 'Java' : 'C'
export const ms = (value: number) => (value / 1e6).toFixed(value < 1e6 ? 3 : 2)
export const ratio = (value: number) => `${value.toFixed(2)}×`
export const percent = (value: number) => `${value.toFixed(1)}%`

export function PageHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return <header className="page-heading">
    <div><h1>{title}</h1><p>{subtitle}</p></div>{action}
  </header>
}

export function MetricStrip({ items }: { items: { label: string; value: ReactNode; icon?: LucideIcon; detail?: string }[] }) {
  return <dl className="metrics">
    {items.map(({ label, value, icon: Icon, detail }) => <div key={label} className="metric">
      {Icon && <span className="metric-icon"><Icon size={17} aria-hidden /></span>}
      <div><dt>{label}</dt><dd>{value}</dd>{detail && <p>{detail}</p>}</div>
    </div>)}
  </dl>
}

export function Empty({ icon: Icon = Database, title, children }: { icon?: LucideIcon; title: string; children: ReactNode }) {
  return <div className="empty">
    <span className="empty-icon"><Icon size={23} strokeWidth={1.6} aria-hidden /></span>
    <strong>{title}</strong><p>{children}</p>
  </div>
}

export function ErrorMessage({ children }: { children?: string }) {
  return children ? <div className="error-message" role="alert"><AlertCircle size={17} aria-hidden />{children}</div> : null
}

export function RunNotice({ busy, canCancel, cancelled, message, cancel }: {
  busy: boolean; canCancel: boolean; cancelled: boolean; message: string; cancel: () => void
}) {
  if (!busy && !cancelled) return null
  return <div className="run-notice">
    <span role="status">{busy && <LoaderCircle size={16} className="spin" aria-hidden />}{message}</span>
    {canCancel && <button className="button secondary compact" type="button" onClick={cancel}>Cancel run</button>}
  </div>
}

export function Pagination({ page, size, total, change }: {
  page: number; size: number; total: number; change: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / size))
  return <div className="pagination">
    <span>{total ? `${number((page - 1) * size + 1)}–${number(Math.min(page * size, total))} of ${number(total)}` : '0 results'}</span>
    <div>
      <button type="button" className="icon-button" aria-label="Previous page" disabled={page <= 1} onClick={() => change(page - 1)}>
        <ChevronLeft size={17} aria-hidden />
      </button>
      <span aria-live="polite">Page {number(page)} of {number(pages)}</span>
      <button type="button" className="icon-button" aria-label="Next page" disabled={page >= pages} onClick={() => change(page + 1)}>
        <ChevronRight size={17} aria-hidden />
      </button>
    </div>
  </div>
}

export function DatasetSelect({ datasets, value, onChange, label = 'Dataset' }: {
  datasets: Dataset[]; value: string; onChange: (id: string) => void; label?: string
}) {
  return <label className="field">{label}
    <select value={value} onChange={event => onChange(event.target.value)}>
      <optgroup label="Generated collections">
        {datasets.filter(dataset => dataset.kind === 'generated').map(dataset =>
          <option key={dataset.id} value={dataset.id}>{dataset.label}</option>)}
      </optgroup>
      {datasets.some(dataset => dataset.kind === 'custom') && <optgroup label="Custom collections">
        {datasets.filter(dataset => dataset.kind === 'custom').map(dataset =>
          <option key={dataset.id} value={dataset.id}>{dataset.label} ({number(dataset.count)})</option>)}
      </optgroup>}
    </select>
  </label>
}

export function LanguageSelect({ value, onChange }: { value: Language; onChange: (value: Language) => void }) {
  return <label className="field">Programming language
    <select value={value} onChange={event => onChange(event.target.value as Language)}>
      <option value="java">Java</option><option value="c">C</option>
    </select>
  </label>
}

export function Dialog({ title, onClose, children, wide = false }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean
}) {
  const reference = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  useEffect(() => {
    const dialog = reference.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={reference} className={`dialog ${wide ? 'dialog-wide' : ''}`} aria-labelledby={headingId}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <div className="dialog-heading"><h2 id={headingId}>{title}</h2>
      <button className="icon-button" type="button" aria-label="Close dialog" onClick={onClose}><X size={19} aria-hidden /></button>
    </div>
    {children}
  </dialog>
}
