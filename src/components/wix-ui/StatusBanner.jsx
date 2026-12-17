const STYLES = {
  success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  error: 'border-rose-200 bg-rose-50 text-rose-700',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
  info: 'border-teal-200 bg-teal-50 text-teal-800',
}

export default function StatusBanner({ type = 'info', children, className = '' }) {
  return (
    <div
      role="status"
      className={`rounded-lg border px-3 py-2.5 text-sm whitespace-pre-line ${STYLES[type] || STYLES.info} ${className}`}
    >
      {children}
    </div>
  )
}
