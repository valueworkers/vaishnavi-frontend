import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiPlus, FiTrash2, FiX } from 'react-icons/fi'
import { CGST_SGST_RATE_OPTIONS, IGST_RATE_OPTIONS } from '../../utils/gst'

const MODES = [
  ['resource', 'New resource'],
  ['variant', 'New variant'],
  ['quantity', 'Add quantity'],
]

let lastLineKey = 0
const newLine = () => ({ key: ++lastLineKey, name: '', sku: '', price: '', quantity: '', unitCost: '' })

const blank = () => ({
  name: '',
  categoryId: '',
  categoryName: '',
  reorderLevel: '5',
  itemId: '',
  variantId: '',
  locationId: '',
  storageLocation: '',
  lines: [newLine()], // Add quantity uses only the first line's quantity and unit cost
  gstType: 'cgst_sgst', // cgst_sgst | igst
  gstRateValue: '9', // half for cgst_sgst, total for igst
  vendorId: '',
  vendorName: '',
  vendorGstin: '',
  vendorPhone: '',
  invoiceNumber: '',
  invoiceDate: '',
  invoiceFile: null,
})

const rupees = (n) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const NEW = '__new'
const FILE_MAX = 10 * 1024 * 1024
const FILE_OK = /^(application\/pdf|image\/(jpeg|jpg|png|webp))$/i

const fieldClass =
  'h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 sm:h-9 sm:text-xs'
const labelClass = 'mb-1 block text-xs font-medium text-slate-700'

export default function StockInDrawer({
  open,
  onClose,
  onSubmit,
  initial,
  items = [],
  categories = [],
  categoriesStatus = 'ready',
  onRetryCategories,
  locations = [],
  locationsStatus = 'ready',
  onRetryLocations,
  vendors = [],
  vendorsStatus = 'ready',
  onRetryVendors,
  onLoadResource,
}) {
  const [mode, setMode] = useState('resource')
  const [f, setF] = useState(blank)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [detail, setDetail] = useState(null)
  const [detailStatus, setDetailStatus] = useState('idle') // idle | loading | ready | error
  const [detailAttempt, setDetailAttempt] = useState(0)

  useEffect(() => {
    if (!open) return
    setMode(initial?.mode || 'resource')
    setF({ ...blank(), itemId: initial?.itemId || '', variantId: initial?.variantId || '' })
    setDetail(null)
    setDetailStatus('idle')
    setError('')
  }, [open, initial])

  useEffect(() => {
    if (!open || mode === 'resource' || !f.itemId || !onLoadResource) return undefined
    let live = true
    const keepVariant = initial?.itemId === f.itemId ? initial?.variantId || '' : ''
    setDetail(null)
    setDetailStatus('loading')
    setF((prev) => ({ ...prev, variantId: keepVariant, locationId: '' }))
    onLoadResource(f.itemId)
      .then((row) => {
        if (!live) return
        setDetail(row)
        setDetailStatus('ready')
        setF((prev) => (prev.itemId === f.itemId ? { ...prev, locationId: row.venueId || '' } : prev))
      })
      .catch(() => {
        if (!live) return
        setDetailStatus('error')
      })
    return () => {
      live = false
    }
  }, [open, mode, f.itemId, onLoadResource, detailAttempt, initial])

  useEffect(() => {
    if (!open || saving) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, saving, onClose])

  if (!open) return null

  const set = (key) => (e) => {
    const value = key === 'invoiceFile' ? e.target.files?.[0] || null : e.target.value
    setF((prev) => ({ ...prev, [key]: value, ...(key === 'itemId' ? { variantId: '' } : {}) }))
    setError('')
  }

  const setLine = (lineKey, field) => (e) => {
    const { value } = e.target
    setF((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => (line.key === lineKey ? { ...line, [field]: value } : line)),
    }))
    setError('')
  }
  const addLine = () => setF((prev) => ({ ...prev, lines: [...prev.lines, newLine()] }))
  const removeLine = (lineKey) => {
    setF((prev) => ({ ...prev, lines: prev.lines.filter((line) => line.key !== lineKey) }))
    setError('')
  }

  const lines = mode === 'quantity' ? f.lines.slice(0, 1) : f.lines
  const listed = items.find((row) => String(row.id) === f.itemId)
  const item = detail && String(detail.id) === f.itemId ? detail : listed
  const needsVariant = !item || item.variants.length > 0
  const isIgst = f.gstType === 'igst'
  const rateValue = Number(f.gstRateValue) || 0
  const cgstRate = isIgst ? 0 : rateValue
  const sgstRate = cgstRate
  const igstRate = isIgst ? rateValue : 0
  const gstRate = cgstRate + sgstRate + igstRate
  const taxable = lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitCost) || 0), 0)
  const total = taxable * (1 + gstRate / 100)

  const setGstType = (e) => {
    const gstType = e.target.value
    // Same overall GST %, stored as a half for CGST + SGST and as the total for IGST.
    setF((prev) => ({
      ...prev,
      gstType,
      gstRateValue: String(gstType === 'igst' ? Number(prev.gstRateValue) * 2 : Number(prev.gstRateValue) / 2),
    }))
    setError('')
  }

  function validate() {
    const need = [
      ['locationId', 'location'],
      ['vendorId', 'vendor'],
      ['invoiceNumber', 'invoice number'],
      ['invoiceDate', 'invoice date'],
      ['invoiceFile', 'invoice file'],
    ]
    if (mode === 'resource') need.push(['name', 'resource name'], ['categoryId', 'category'])
    else need.push(['itemId', 'resource'])
    if (mode === 'resource' && f.categoryId === NEW) need.push(['categoryName', 'category name'])
    if (mode !== 'resource' && f.itemId && onLoadResource && detailStatus !== 'ready') {
      return detailStatus === 'error' ? 'Could not load this resource. Try again.' : 'Wait for the resource details to load.'
    }
    if (mode === 'quantity' && needsVariant) need.push(['variantId', 'variant'])
    if (f.vendorId === NEW) need.push(['vendorName', 'vendor name'], ['vendorPhone', 'vendor phone'])

    const missing = need.filter(([key]) => !f[key] || !String(f[key]).trim()).map(([, label]) => label)
    const lineNeed = [
      ['quantity', 'quantity'],
      ['unitCost', 'unit cost'],
    ]
    if (mode !== 'quantity') lineNeed.unshift(['name', 'name'], ['sku', 'SKU'], ['price', 'selling price'])
    lines.forEach((line, index) => {
      const prefix = mode === 'quantity' ? '' : `variant ${index + 1} `
      lineNeed.forEach(([key, label]) => {
        if (!line[key].trim()) missing.push(prefix + label)
      })
    })
    if (missing.length) return `Still needed: ${missing.join(', ')}.`

    if (lines.some((line) => !Number.isInteger(Number(line.quantity)) || Number(line.quantity) < 1)) {
      return 'Quantity must be a whole number above 0.'
    }
    if (lines.some((line) => Number(line.unitCost) < 0)) return 'Unit cost cannot be negative.'
    if (mode !== 'quantity' && lines.some((line) => Number(line.price) < 0)) return 'Selling price cannot be negative.'

    if (mode !== 'quantity') {
      const existing = new Set(
        items.flatMap((row) => (String(row.id) === f.itemId && detail ? detail : row).variants.map((v) => String(v.sku || '').toLowerCase())),
      )
      const entered = new Set()
      for (const line of lines) {
        const sku = line.sku.trim().toLowerCase()
        if (existing.has(sku)) return `SKU ${line.sku.trim()} already exists. Use Add quantity instead.`
        if (entered.has(sku)) return `SKU ${line.sku.trim()} is entered more than once.`
        entered.add(sku)
      }
    }

    if (f.vendorId === NEW) {
      const vendor = f.vendorName.trim().toLowerCase()
      if (vendors.some((v) => v.name.toLowerCase() === vendor)) return 'That vendor already exists. Select it from the list.'
      if (f.vendorPhone.replace(/\D/g, '').length !== 10) return 'Vendor phone must be 10 digits.'
    }

    const file = f.invoiceFile
    if (!FILE_OK.test(file.type) && !/\.(pdf|jpe?g|png|webp)$/i.test(file.name)) {
      return 'Invoice file must be a PDF or image.'
    }
    if (file.size > FILE_MAX) return 'Invoice file must be 10 MB or smaller.'
    return ''
  }

  function buildPayload() {
    const payload = {
      mode,
      locationId: f.locationId,
      storageLocation: f.storageLocation.trim(),
      gstType: f.gstType,
      variants: lines.map((line) => ({
        ...(mode === 'quantity' ? { id: f.variantId } : { name: line.name.trim(), sku: line.sku.trim(), price: Number(line.price) }),
        quantity: Number(line.quantity),
        unitCost: Number(line.unitCost),
      })),
      gstRate,
      cgstRate,
      sgstRate,
      igstRate,
      vendor:
        f.vendorId === NEW
          ? { name: f.vendorName.trim(), gstin: f.vendorGstin.trim(), phone: f.vendorPhone.replace(/\D/g, '') }
          : { id: f.vendorId },
      invoice: { number: f.invoiceNumber.trim(), date: f.invoiceDate, file: f.invoiceFile },
    }
    if (mode === 'resource') {
      payload.resource = {
        name: f.name.trim(),
        categoryId: f.categoryId === NEW ? '' : f.categoryId,
        categoryName: f.categoryId === NEW ? f.categoryName.trim() : '',
        reorderLevel: Number(f.reorderLevel) || 0,
      }
    } else {
      payload.itemId = f.itemId
    }
    return payload
  }

  async function submit(e) {
    e.preventDefault()
    if (saving) return
    const problem = validate()
    if (problem) {
      setError(problem)
      return
    }
    setSaving(true)
    try {
      await onSubmit(buildPayload())
      onClose()
    } catch (err) {
      setError(err.message || 'Could not save. Try again.')
    } finally {
      setSaving(false)
    }
  }

  const quantityFields = (line) => (
    <>
      <label>
        <span className={labelClass}>Quantity received</span>
        <input className={fieldClass} type="number" min="1" step="1" value={line.quantity} onChange={setLine(line.key, 'quantity')} />
      </label>
      <label>
        <span className={labelClass}>Unit cost (₹)</span>
        <input className={fieldClass} type="number" min="0" step="0.01" value={line.unitCost} onChange={setLine(line.key, 'unitCost')} />
      </label>
    </>
  )

  return createPortal(
    <div className="fixed inset-0 z-[100] flex justify-end bg-slate-900/40" role="presentation">
      <button type="button" className="absolute inset-0 cursor-default" aria-label="Close stock in" onClick={onClose} disabled={saving} />
      <form
        className="relative flex h-dvh w-full max-w-lg flex-col bg-white shadow-xl"
        onSubmit={submit}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-label="Stock in"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
          <h2 className="text-base font-semibold text-slate-900">Stock in</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            aria-label="Close"
          >
            <FiX className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Stock in mode">
            {MODES.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                className={`min-h-9 rounded-md px-3 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  mode === id ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                onClick={() => {
                  setMode(id)
                  setError('')
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Resource</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {mode === 'resource' ? (
                <>
                  <label className="sm:col-span-2">
                    <span className={labelClass}>Resource name</span>
                    <input className={fieldClass} value={f.name} onChange={set('name')} />
                  </label>
                  <label>
                    <span className={labelClass}>Category</span>
                    <select
                      className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
                      value={f.categoryId}
                      onChange={set('categoryId')}
                      disabled={categoriesStatus !== 'ready'}
                    >
                      <option value="">{{ loading: 'Loading...', error: 'Unavailable' }[categoriesStatus] || 'Select'}</option>
                      {categories.map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.name}
                        </option>
                      ))}
                      <option value={NEW}>+ New category</option>
                    </select>
                  </label>
                  <label>
                    <span className={labelClass}>Reorder level</span>
                    <input className={fieldClass} type="number" min="0" value={f.reorderLevel} onChange={set('reorderLevel')} />
                  </label>
                  {categoriesStatus === 'error' ? (
                    <p className="text-xs text-rose-700 sm:col-span-2" role="alert">
                      Could not load categories.{' '}
                      <button
                        type="button"
                        onClick={onRetryCategories}
                        className="min-h-8 font-semibold underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      >
                        Retry
                      </button>
                    </p>
                  ) : null}
                  {f.categoryId === NEW ? (
                    <label className="sm:col-span-2">
                      <span className={labelClass}>Category name</span>
                      <input className={fieldClass} value={f.categoryName} onChange={set('categoryName')} />
                    </label>
                  ) : null}
                </>
              ) : (
                <label className="sm:col-span-2">
                  <span className={labelClass}>Resource</span>
                  <select className={fieldClass} value={f.itemId} onChange={set('itemId')} disabled={saving}>
                    <option value="">Select</option>
                    {items.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {mode !== 'resource' && detailStatus === 'loading' ? (
                <p className="text-xs text-slate-500 sm:col-span-2" role="status">
                  Loading resource details...
                </p>
              ) : null}
              {mode !== 'resource' && detailStatus === 'error' ? (
                <p className="text-xs text-rose-700 sm:col-span-2" role="alert">
                  Could not load this resource.{' '}
                  <button
                    type="button"
                    onClick={() => setDetailAttempt((n) => n + 1)}
                    className="min-h-8 font-semibold underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    Retry
                  </button>
                </p>
              ) : null}
              {mode === 'quantity' && needsVariant ? (
                <label className="sm:col-span-2">
                  <span className={labelClass}>Variant</span>
                  <select className={fieldClass} value={f.variantId} onChange={set('variantId')}>
                    <option value="">Select</option>
                    {(item?.variants || []).map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name} · {row.sku}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="sm:col-span-2">
                <span className={labelClass}>Location</span>
                <select
                  className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
                  value={f.locationId}
                  onChange={set('locationId')}
                  disabled={locationsStatus !== 'ready' || detailStatus === 'loading'}
                >
                  <option value="">{{ loading: 'Loading...', error: 'Unavailable' }[locationsStatus] || 'Select'}</option>
                  {locations.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
              {locationsStatus === 'error' ? (
                <p className="text-xs text-rose-700 sm:col-span-2" role="alert">
                  Could not load locations.{' '}
                  <button
                    type="button"
                    onClick={onRetryLocations}
                    className="min-h-8 font-semibold underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    Retry
                  </button>
                </p>
              ) : null}
              <label className="sm:col-span-2">
                <span className={labelClass}>Storage location (optional)</span>
                <input className={fieldClass} value={f.storageLocation} onChange={set('storageLocation')} placeholder="e.g. Store A" />
              </label>
              {mode === 'quantity' ? quantityFields(lines[0]) : null}
              <label>
                <span className={labelClass}>GST type</span>
                <select className={fieldClass} value={f.gstType} onChange={setGstType}>
                  <option value="cgst_sgst">CGST + SGST</option>
                  <option value="igst">IGST</option>
                </select>
              </label>
              <label>
                <span className={labelClass}>GST rate</span>
                <select className={fieldClass} value={f.gstRateValue} onChange={set('gstRateValue')}>
                  {(isIgst ? IGST_RATE_OPTIONS : CGST_SGST_RATE_OPTIONS).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {mode !== 'quantity' ? (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">Variants ({lines.length})</h3>
              {lines.map((line, index) => (
                <fieldset key={line.key} className="rounded-md border border-slate-200 p-2">
                  <legend className="sr-only">Variant {index + 1}</legend>
                  <div className="mb-1 flex min-h-8 items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700" aria-hidden>
                      Variant {index + 1}
                    </span>
                    {lines.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => removeLine(line.key)}
                        disabled={saving}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-md text-slate-500 hover:bg-rose-50 hover:text-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 sm:h-8 sm:w-8"
                        aria-label={`Remove variant ${index + 1}`}
                      >
                        <FiTrash2 className="h-4 w-4" aria-hidden />
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label>
                      <span className={labelClass}>Variant name</span>
                      <input
                        className={fieldClass}
                        value={line.name}
                        onChange={setLine(line.key, 'name')}
                        placeholder="e.g. 10 × 10 cm"
                        autoFocus={index > 0}
                      />
                    </label>
                    <label>
                      <span className={labelClass}>SKU</span>
                      <input className={fieldClass} value={line.sku} onChange={setLine(line.key, 'sku')} />
                    </label>
                    <label className="sm:col-span-2">
                      <span className={labelClass}>Selling price (₹)</span>
                      <input className={fieldClass} type="number" min="0" step="0.01" value={line.price} onChange={setLine(line.key, 'price')} />
                    </label>
                    {quantityFields(line)}
                  </div>
                </fieldset>
              ))}
              <button
                type="button"
                onClick={addLine}
                disabled={saving}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 sm:min-h-9"
              >
                <FiPlus className="h-3.5 w-3.5" aria-hidden />
                Add another variant
              </button>
            </section>
          ) : null}

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Vendor</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className={labelClass}>Vendor</span>
                <select
                  className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
                  value={f.vendorId}
                  onChange={set('vendorId')}
                  disabled={vendorsStatus !== 'ready'}
                >
                  <option value="">{{ loading: 'Loading...', error: 'Unavailable' }[vendorsStatus] || 'Select'}</option>
                  {vendors.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                  <option value={NEW}>+ New vendor</option>
                </select>
              </label>
              {vendorsStatus === 'error' ? (
                <p className="text-xs text-rose-700 sm:col-span-2" role="alert">
                  Could not load vendors.{' '}
                  <button
                    type="button"
                    onClick={onRetryVendors}
                    className="min-h-8 font-semibold underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    Retry
                  </button>
                </p>
              ) : null}
              {f.vendorId === NEW ? (
                <>
                  <label>
                    <span className={labelClass}>Vendor name</span>
                    <input className={fieldClass} value={f.vendorName} onChange={set('vendorName')} />
                  </label>
                  <label>
                    <span className={labelClass}>Phone</span>
                    <input className={fieldClass} type="tel" inputMode="numeric" value={f.vendorPhone} onChange={set('vendorPhone')} />
                  </label>
                  <label className="sm:col-span-2">
                    <span className={labelClass}>GSTIN</span>
                    <input className={fieldClass} value={f.vendorGstin} onChange={set('vendorGstin')} />
                  </label>
                </>
              ) : null}
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Invoice</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label>
                <span className={labelClass}>Invoice number</span>
                <input className={fieldClass} value={f.invoiceNumber} onChange={set('invoiceNumber')} />
              </label>
              <label>
                <span className={labelClass}>Invoice date</span>
                <input className={fieldClass} type="date" value={f.invoiceDate} onChange={set('invoiceDate')} />
              </label>
            </div>
            <label>
              <span className={labelClass}>Invoice file (PDF or image)</span>
              <input className={fieldClass} type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={set('invoiceFile')} />
            </label>
            {f.invoiceFile ? <p className="text-xs text-slate-500">Attached: {f.invoiceFile.name}</p> : null}
          </section>

          <div className="rounded-md bg-slate-50 px-3 py-2 text-xs tabular-nums text-slate-700">
            <p>Taxable: {rupees(taxable)}</p>
            <p>
              {isIgst
                ? `IGST (${igstRate}%): ${rupees((taxable * igstRate) / 100)}`
                : `CGST (${cgstRate}%): ${rupees((taxable * cgstRate) / 100)} · SGST (${sgstRate}%): ${rupees((taxable * sgstRate) / 100)}`}
            </p>
            <p className="mt-1 flex items-center justify-between text-sm">
              <span>Total incl. GST</span>
              <strong className="text-slate-900">{rupees(total)}</strong>
            </p>
          </div>
          {error ? (
            <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div className="border-t border-slate-200 px-3 py-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-11 w-full rounded-md bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save stock in'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}
