import { FiAlertTriangle, FiInbox, FiLoader } from 'react-icons/fi'
import { btnPrimary } from '../../utils/ui'

export function LoadingState({ label = 'Loading…' }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-16 text-sm text-slate-500" role="status">
      <FiLoader className="h-4 w-4 animate-spin text-brand-600" aria-hidden />
      <p>{label}</p>
    </div>
  )
}

export function EmptyState({ title, description, actionLabel, onAction, icon }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 py-14 text-center">
      <div className="rounded-2xl bg-slate-100 p-3.5 text-slate-500">
        {icon || <FiInbox className="h-7 w-7" aria-hidden />}
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {description ? <p className="max-w-sm text-xs text-slate-500">{description}</p> : null}
      {actionLabel && onAction ? (
        <button type="button" onClick={onAction} className={`mt-1 ${btnPrimary}`}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-8 text-center">
      <FiAlertTriangle className="mx-auto h-6 w-6 text-rose-600" aria-hidden />
      <p className="mt-2 text-sm font-medium text-rose-700">{message}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className={`mt-3 ${btnPrimary}`}>
          Retry
        </button>
      ) : null}
    </div>
  )
}
