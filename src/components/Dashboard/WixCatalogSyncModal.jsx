import { useEffect, useState } from 'react'
import { FiLoader } from 'react-icons/fi'
import { btnPrimary, btnSecondary } from '../../utils/ui'
import { applyWixCatalogSync, needsSync, planWixCatalogSync } from '../../utils/wixCatalogSync'
import Modal from '../wix-ui/Modal'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function actionText({ resource, missing, needsLink }) {
  if (!resource) return `New, ${plural(missing.length, 'variant')}`
  if (missing.length) return `Add ${plural(missing.length, 'variant')}`
  return needsLink ? 'Link to Wix' : 'Already there'
}

function summaryText({ resources, variants, linked, photoFailed }) {
  const text = `Added ${plural(resources, 'resource')} and ${plural(variants, 'variant')} from Wix.`
  return [
    text,
    linked ? `Linked ${plural(linked, 'existing resource')}.` : '',
    photoFailed.length ? `Photo not copied for: ${photoFailed.join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export default function WixCatalogSyncModal({ onClose, onChanged, onDone }) {
  const [plan, setPlan] = useState(null)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')

  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    planWixCatalogSync()
      .then((next) => {
        if (active) setPlan(next)
      })
      .catch((err) => {
        console.error('Wix sync comparison failed', err)
        if (!active) return
        setError(
          err?.response?.status === 401
            ? 'Your login has expired. Sign in again, then retry.'
            : 'Could not compare Wix with Custom API. Please retry.'
        )
      })
    return () => {
      active = false
    }
  }, [attempt])

  const retry = () => {
    setError('')
    setPlan(null)
    setAttempt((n) => n + 1)
  }

  const pending = (plan || []).filter(needsSync)
  const noStock = pending.flatMap((item) => item.missing).filter((v) => v.stockUnknown).length
  const busy = Boolean(progress)

  const close = () => {
    if (!busy) onClose()
  }

  const run = async () => {
    setError('')
    setProgress('Starting…')
    const result = await applyWixCatalogSync(pending, (n, total) => setProgress(`Adding ${n} of ${total}…`))
    setProgress('')
    onChanged()
    if (!result.failed.length) {
      onDone(summaryText(result))
      return
    }
    retry()
    setError(`Could not finish: ${result.failed.join(', ')}. ${summaryText(result)} The list below shows what is left.`)
  }

  return (
    <Modal
      open
      onClose={close}
      title="Sync from Wix"
      description="Adds Wix resources and variants that are missing in Custom API. Existing prices, stock, and details are not changed."
      labelledBy="wix-catalog-sync-title"
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={close} disabled={busy}>
            Close
          </button>
          {!plan && error ? (
            <button type="button" className={btnPrimary} onClick={retry}>
              Retry
            </button>
          ) : (
            <button
              type="button"
              className={`${btnPrimary} disabled:cursor-not-allowed disabled:opacity-50`}
              onClick={run}
              disabled={busy || !pending.length}
            >
              {busy ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {busy ? progress : 'Add to Custom API'}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-2">
        {error ? (
          <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
            {error}
          </p>
        ) : null}
        {!plan && !error ? (
          <p className="flex items-center gap-2 text-xs text-slate-600" role="status">
            <FiLoader className="h-3.5 w-3.5 animate-spin text-indigo-600" aria-hidden />
            Comparing Wix with Custom API…
          </p>
        ) : null}
        {plan && !pending.length ? (
          <p className="text-xs text-slate-600">
            {plan.length ? 'Custom API already has every Wix resource and variant.' : 'Wix has no resources to add.'}
          </p>
        ) : null}
        {plan?.length ? (
          <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 text-xs">
            {plan.map((item) => (
              <li key={item.product.id} className="flex items-center justify-between gap-3 px-2.5 py-1.5">
                <span className="min-w-0 truncate font-medium text-slate-900">{item.product.name}</span>
                <span className={`shrink-0 ${needsSync(item) ? 'font-medium text-indigo-700' : 'text-slate-500'}`}>
                  {actionText(item)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {noStock ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {plural(noStock, 'variant')} {noStock === 1 ? 'has' : 'have'} no stock count in Wix and will be added with
            stock 0. Update the stock in Custom API afterwards.
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
