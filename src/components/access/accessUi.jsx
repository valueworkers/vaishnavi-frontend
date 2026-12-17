import { useEffect } from 'react'
import { FiAlertCircle, FiLoader, FiPlus, FiUsers } from 'react-icons/fi'

export const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20'

export const labelClass = 'mb-1.5 block text-sm font-medium text-slate-800'

export const btnPrimary =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:cursor-not-allowed disabled:opacity-50'

export const btnSecondary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 disabled:cursor-not-allowed disabled:opacity-50'

export const btnDangerOutline =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-rose-200 bg-white px-3.5 py-1.5 text-sm font-medium text-rose-600 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-50'

export const btnDanger =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 disabled:cursor-not-allowed disabled:opacity-50'

export const chipClass =
  'inline-flex items-center rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-700'

export const cardClass = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5'

export function friendlyError(err, fallback = 'Something went wrong. Please try again.') {
  const data = err?.response?.data
  if (!data) return err?.message || fallback
  if (typeof data === 'string' && data.trim()) return data.trim()
  if (typeof data.detail === 'string') return data.detail
  if (typeof data.error === 'string') return data.error
  if (typeof data.message === 'string') return data.message
  if (typeof data === 'object') {
    const key = Object.keys(data)[0]
    const val = data[key]
    if (Array.isArray(val) && val[0]) return String(val[0])
    if (typeof val === 'string') return val
  }
  return fallback
}

export function splitFullName(fullName = '') {
  const parts = String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return { first_name: '', middle_name: '', last_name: '' }
  if (parts.length === 1) return { first_name: parts[0], middle_name: '', last_name: '' }
  if (parts.length === 2) return { first_name: parts[0], middle_name: '', last_name: parts[1] }
  return {
    first_name: parts[0],
    middle_name: parts.slice(1, -1).join(' '),
    last_name: parts[parts.length - 1],
  }
}

export function joinName(row) {
  return [row?.first_name, row?.middle_name, row?.last_name].filter(Boolean).join(' ') || '—'
}

export function Field({ id, label, value, onChange, type = 'text', required = false, placeholder }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
        autoComplete={type === 'password' ? 'new-password' : 'off'}
      />
    </div>
  )
}

export function FormError({ message }) {
  if (!message) return null
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
      {message}
    </div>
  )
}

export function StatusLoading({ label }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-500" role="status">
      <FiLoader className="h-6 w-6 animate-spin text-teal-700" aria-hidden />
      <p className="text-sm">{label}</p>
    </div>
  )
}

export function StatusError({ message, onRetry }) {
  return (
    <div className={`${cardClass} text-center`}>
      <FiAlertCircle className="mx-auto h-6 w-6 text-rose-600" aria-hidden />
      <p className="mt-2 text-sm font-medium text-rose-700">{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className={`mt-3 ${btnPrimary}`}>
          Retry
        </button>
      ) : null}
    </div>
  )
}

export function StatusEmpty({ title, description, actionLabel, onAction }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center shadow-sm">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-700">
        <FiUsers className="h-6 w-6" aria-hidden />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="max-w-sm text-xs text-slate-500">{description}</p>
      {onAction ? (
        <button type="button" onClick={onAction} className={`mt-1 ${btnPrimary}`}>
          <FiPlus className="h-3.5 w-3.5" aria-hidden />
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}

export function ConfirmDelete({ title, message, deleting, onCancel, onConfirm, confirmLabel = 'Delete' }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !deleting) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleting, onCancel])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="access-delete-title"
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-md"
      >
        <h3 id="access-delete-title" className="text-sm font-semibold text-slate-900">
          {title}
        </h3>
        <p className="mt-2 text-xs text-slate-600">{message}</p>
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" disabled={deleting} onClick={onCancel} className={btnSecondary}>
            Cancel
          </button>
          <button type="button" disabled={deleting} onClick={onConfirm} className={btnDanger}>
            {deleting ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {deleting ? 'Deleting…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export function FormActions({ onCancel, saving, submitLabel }) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button type="button" disabled={saving} onClick={onCancel} className={btnSecondary}>
        Cancel
      </button>
      <button type="submit" disabled={saving} className={btnPrimary}>
        {saving ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
        {saving ? 'Saving…' : submitLabel}
      </button>
    </div>
  )
}

export function RowActions({ onEdit, onRemove, removeLabel = 'Remove', editLabel = 'Edit' }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      {onEdit ? (
        <button type="button" onClick={onEdit} className={btnSecondary}>
          {editLabel}
        </button>
      ) : null}
      {onRemove ? (
        <button type="button" onClick={onRemove} className={btnDangerOutline}>
          {removeLabel}
        </button>
      ) : null}
    </div>
  )
}
