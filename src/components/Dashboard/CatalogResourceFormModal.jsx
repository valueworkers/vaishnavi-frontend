import { useEffect, useRef, useState } from 'react'
import { FiImage, FiLoader, FiPlus, FiTrash2 } from 'react-icons/fi'
import {
  buildCatalogResourceBody,
  createCatalogResource,
  createResourceVariant,
  deleteCatalogPhoto,
  deleteResourceVariant,
  getCatalogResource,
  listResourceVariants,
  listVenueOptions,
  money2,
  setPrimaryCatalogPhoto,
  updateCatalogResource,
  updateResourceVariant,
  uploadCatalogPhoto,
} from '../../api/careResourcesApi'
import { btnGhost, btnPrimary, btnSecondary, fieldClass, labelClass } from '../../utils/ui'
import Modal from '../wix-ui/Modal'
import { ErrorState, LoadingState } from '../wix-ui/PageState'

const PHOTO_ACCEPT = 'image/jpeg,image/jpg,image/png,image/webp'
const PHOTO_MAX_BYTES = 10 * 1024 * 1024

const FIELD_LABELS = {
  name: 'Name',
  brand: 'Brand',
  category: 'Category',
  venueId: 'Location',
  reorderLevel: 'Reorder level',
  available: 'Available qty',
  total: 'Total qty',
  rentPrice: 'Rent / day',
  tags: 'Tags (comma)',
  address: 'Address / warehouse',
  description: 'Description',
  visible: 'Visible',
}
const VARIANT_FIELDS = [
  { key: 'type', label: 'Type', placeholder: 'e.g. Latex - Blue' },
  { key: 'pack', label: 'Pack / qty label', placeholder: 'e.g. Box of 100s' },
  { key: 'sku', label: 'SKU' },
  { key: 'price', label: 'Price *', number: true },
  { key: 'compare', label: 'Compare-at', number: true },
  { key: 'stock', label: 'Stock', number: true, readOnly: true },
]
const NUMBER_KEYS = ['reorderLevel', 'available', 'total', 'rentPrice', 'price', 'compare', 'stock']

let lastKey = 0
const nextKey = () => `row-${++lastKey}`
const newLine = () => ({ key: nextKey(), id: null, type: '', pack: '', sku: '', price: '', compare: '', stock: '' })

const text = (value) => String(value ?? '')
const parseTags = (value) => value.split(',').map((tag) => tag.trim()).filter(Boolean)

const blankForm = () => ({
  name: '',
  brand: '',
  category: '',
  venueId: '',
  reorderLevel: '5',
  available: '0',
  total: '0',
  rentPrice: '0.00',
  tags: '',
  address: '',
  description: '',
  visible: true,
  variants: [],
})

const toForm = (resource) => ({
  name: text(resource.name),
  brand: text(resource.brand),
  category: text(resource.category),
  venueId: text(resource.venue?.id ?? resource.venue),
  reorderLevel: text(resource.reorderLevel ?? 0),
  available: text(resource.availableQuantity),
  total: text(resource.totalQuantity),
  rentPrice: text(resource.rentPrice || '0.00'),
  tags: resource.tags.join(', '),
  address: text(resource.address),
  description: text(resource.description),
  visible: resource.visible !== false,
  variants: resource.variants.map((variant) => ({
    key: nextKey(),
    id: variant.id,
    type: text(variant.option_values.Type),
    pack: text(variant.option_values.Quantity),
    sku: text(variant.sku),
    price: text(variant.price),
    compare: text(variant.compareAtPrice),
    stock: text(variant.availableQuantity),
  })),
})

async function loadResource(id) {
  const detail = await getCatalogResource(id)
  if (!detail.variants.length && detail.hasVariants) detail.variants = await listResourceVariants(id)
  return detail
}

function same(key, a, b) {
  if (NUMBER_KEYS.includes(key)) return Number(a) === Number(b)
  if (key === 'tags') return parseTags(a).join() === parseTags(b).join()
  if (key === 'visible') return Boolean(a) === Boolean(b)
  return a.trim() === b.trim()
}

const changedKeys = (keys, before, after) => keys.filter((key) => !same(key, before[key], after[key]))

const isNumber = (value) => value.trim() !== '' && Number(value) >= 0
const isWhole = (value) => isNumber(value) && Number.isInteger(Number(value))

function linesToSave(form) {
  return form.variants
    .filter((line) => line.id || VARIANT_FIELDS.some(({ key }) => line[key].trim()))
    .map((line) => (line.id ? line : { ...line, type: line.type.trim() || 'Default', pack: line.pack.trim() || '1' }))
}

function validate(form, lines, resource, takenSkus) {
  if (!form.name.trim()) return 'Name is required.'
  if (!isWhole(form.reorderLevel)) return 'Reorder level must be a whole number, 0 or more.'
  if (!isNumber(form.rentPrice)) return 'Rent / day must be 0 or more.'
  const ownSkus = (resource?.variants || []).map((variant) => text(variant.sku).toLowerCase())
  const taken = takenSkus.filter((sku) => !ownSkus.includes(sku))
  const seen = new Set()
  for (const [index, line] of lines.entries()) {
    const label = `Variant ${index + 1}`
    const before = resource?.variants.find((variant) => variant.id === line.id)
    if (!line.type.trim() && before?.option_values.Type) return `${label} needs a type.`
    if (!line.sku.trim() && before?.sku) return `${label} needs a SKU.`
    if (!isNumber(line.price)) return `${label} needs a price of 0 or more.`
    if (line.compare.trim() && !isNumber(line.compare)) return `${label} compare-at price must be 0 or more.`
    const sku = line.sku.trim().toLowerCase()
    if (sku && (seen.has(sku) || taken.includes(sku))) return `SKU ${line.sku.trim()} is already used.`
    seen.add(sku)
  }
  return ''
}

const variantName = (line) => [line.type.trim(), line.pack.trim()].filter(Boolean).join(' / ') || 'Default'

const newVariantBody = (line) => ({
  name: variantName(line),
  option_values: { Type: line.type, Quantity: line.pack },
  ...(line.sku.trim() ? { sku: line.sku.trim() } : {}),
  price: money2(line.price),
  compare_at_price: money2(line.compare),
  is_active: true,
})

function variantPatch(variant, line, keys) {
  const patch = {}
  if (keys.includes('type') || keys.includes('pack')) {
    patch.option_values = { ...variant.option_values, Type: line.type.trim(), Quantity: line.pack.trim() }
  }
  if (keys.includes('sku')) patch.sku = line.sku.trim()
  if (keys.includes('price')) patch.price = money2(line.price)
  if (keys.includes('compare')) patch.compare_at_price = money2(line.compare)
  return patch
}

function resourcePatch(form, keys) {
  const patch = {}
  keys.forEach((key) => {
    if (key === 'venueId') patch.venues = form.venueId ? [Number(form.venueId)] : []
    else if (key === 'reorderLevel') patch.reorderLevel = Number(form.reorderLevel)
    else if (key === 'rentPrice') patch.rent_price_per_unit_per_day = money2(form.rentPrice)
    else if (key === 'tags') patch.tags = parseTags(form.tags)
    else if (key === 'visible') {
      patch.visible = form.visible
      patch.is_active = form.visible
    } else patch[key] = form[key].trim()
  })
  return patch
}

function saveError(err) {
  const status = err?.response?.status
  if (status === 401) return 'Your login has expired. Sign in again, then save.'
  if (status === 403) return 'You do not have permission to change resources.'
  if (status === 400) {
    const data = err?.response?.data
    if (data?.sku) return 'Enter a SKU for the new variant, then save again.'
    if (data?.name) return 'The variant needs a name. Check the type and pack, then save again.'
    if (data?.option_values) return 'Check the variant type and pack, then save again.'
    if (data?.price || data?.compare_at_price) return 'Check the variant price and compare-at price, then save again.'
    return 'The server did not accept these changes. Check the SKU, category, and numbers, then save again.'
  }
  return 'Could not save everything. Check your connection and save again.'
}

/**
 * Add (no resourceId) or edit a CARE catalog resource with variants and photos.
 * onSaved(resource, message): message is empty when the form stays open.
 */
export default function CatalogResourceFormModal({ resourceId = null, categories = [], takenSkus = [], onClose, onSaved, onStockIn }) {
  const [resource, setResource] = useState(null)
  const [form, setForm] = useState(() => (resourceId ? null : blankForm()))
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [venues, setVenues] = useState([])
  const [venuesFailed, setVenuesFailed] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [photos, setPhotos] = useState([])
  const [pendingPhotos, setPendingPhotos] = useState([])
  const [photoBusyId, setPhotoBusyId] = useState(null)
  const photoInputRef = useRef(null)
  const previewUrls = useRef([])

  useEffect(() => {
    if (!resourceId) return undefined
    let active = true
    loadResource(resourceId)
      .then((detail) => {
        if (!active) return
        setResource(detail)
        setPhotos(detail.photos)
        setForm(toForm(detail))
      })
      .catch((err) => {
        console.error('Resource load failed', err)
        if (active) setLoadFailed(true)
      })
    return () => {
      active = false
    }
  }, [resourceId, attempt])

  useEffect(() => {
    if (!form?.address || !venues.length) return
    const match = venues.find((venue) => venue.venueName === form.address || venue.name === form.address)
    if (match && match.venueName !== form.address) setForm((prev) => (prev ? { ...prev, address: match.venueName } : prev))
  }, [venues, form?.address])

  useEffect(() => {
    let active = true
    listVenueOptions()
      .then((options) => active && setVenues(options))
      .catch((err) => {
        console.error('Venue dropdown failed', err)
        if (active) setVenuesFailed(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const urls = previewUrls.current
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [])

  const busy = saving || photoBusyId != null
  const close = () => {
    if (!busy) onClose()
  }

  const set = (key) => (e) => {
    const { value } = e.target
    setForm((prev) => ({ ...prev, [key]: value }))
    setError('')
  }
  const setLine = (lineKey, key) => (e) => {
    const { value } = e.target
    setForm((prev) => ({ ...prev, variants: prev.variants.map((line) => (line.key === lineKey ? { ...line, [key]: value } : line)) }))
    setError('')
  }
  const addLine = () => setForm((prev) => ({ ...prev, variants: [...prev.variants, newLine()] }))
  const removeLine = (lineKey) => {
    setForm((prev) => ({ ...prev, variants: prev.variants.filter((line) => line.key !== lineKey) }))
    setError('')
  }

  // Stock in closes this form, so unsaved edits must be saved first.
  const startStockIn = (variantId) => {
    const plain = (value) => JSON.stringify(value, (key, v) => (key === 'key' ? undefined : v))
    if (pendingPhotos.length || plain(form) !== plain(toForm(resource))) {
      setError('Save your changes first, then add stock.')
      return
    }
    onStockIn(variantId)
  }

  const pickPhotos = (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    let problem = ''
    const next = []
    files.forEach((file) => {
      if (!/\.(jpe?g|png|webp)$/i.test(file.name)) problem = 'Photos must be JPG, PNG, or WebP.'
      else if (file.size > PHOTO_MAX_BYTES) problem = `“${file.name}” is larger than 10 MB.`
      else {
        const previewUrl = URL.createObjectURL(file)
        previewUrls.current.push(previewUrl)
        next.push({ key: nextKey(), file, previewUrl })
      }
    })
    setError(problem)
    setPendingPhotos((prev) => [...prev, ...next])
  }

  // Photo delete and primary apply straight away, not on Save.
  async function changePhoto(photo, action, failText) {
    setPhotoBusyId(photo.id)
    setError('')
    try {
      await action(photo.id)
      const fresh = await loadResource(resource.id)
      setPhotos(fresh.photos)
      onSaved(fresh, '')
    } catch (err) {
      console.error('Photo change failed', err)
      setError(failText)
    } finally {
      setPhotoBusyId(null)
    }
  }

  async function submit(e) {
    e.preventDefault()
    if (busy || !form) return
    let lines = linesToSave(form)
    const problem = validate(form, lines, resource, takenSkus)
    if (problem) {
      setError(problem)
      return
    }

    setSaving(true)
    setError('')
    const creating = !resource
    const before = resource ? toForm(resource) : blankForm()
    const keys = changedKeys(Object.keys(FIELD_LABELS), before, form)
    const lineKeys = new Map()
    let current = resource
    let wrote = false
    try {
      if (creating) {
        current = await createCatalogResource({
          ...buildCatalogResourceBody({
            name: form.name,
            brand: form.brand,
            category: form.category,
            address: form.address,
            description: form.description,
            rentPrice: form.rentPrice,
            tags: parseTags(form.tags),
            venue: form.venueId ? Number(form.venueId) : null,
            isActive: form.visible,
            visible: form.visible,
          }),
          variants: lines.map(newVariantBody),
          reorderLevel: Number(form.reorderLevel),
        })
        wrote = true
      } else {
        const removed = resource.variants.filter((variant) => !lines.some((line) => line.id === variant.id))
        for (const variant of removed) {
          await deleteResourceVariant(resource.id, variant.id)
          wrote = true
        }
        let placeholder = resource.defaultVariant
        for (const line of lines) {
          if (!line.id) {
            const body = newVariantBody(line)
            const created = placeholder
              ? await updateResourceVariant(resource.id, placeholder.id, {
                  ...body,
                  option_values: { ...placeholder.option_values, Type: line.type, Quantity: line.pack },
                })
              : await createResourceVariant(resource.id, body)
            placeholder = null
            wrote = true
            current = { ...current, variants: [...current.variants, created] }
            lines = lines.map((row) => (row.key === line.key ? { ...row, id: created.id } : row))
            continue
          }
          const changed = changedKeys(
            VARIANT_FIELDS.map((field) => field.key),
            before.variants.find((row) => row.id === line.id),
            line
          )
          if (!changed.length) continue
          lineKeys.set(line.id, changed)
          const variant = resource.variants.find((row) => row.id === line.id)
          await updateResourceVariant(resource.id, line.id, variantPatch(variant, line, changed))
          wrote = true
        }
        const patch = resourcePatch(form, keys)
        if (Object.keys(patch).length) {
          await updateCatalogResource(resource.id, patch)
          wrote = true
        }
      }

      const hasPrimary = photos.some((photo) => photo.is_primary)
      for (const [index, item] of pendingPhotos.entries()) {
        await uploadCatalogPhoto({ objectId: current.id, image: item.file, isPrimary: !hasPrimary && index === 0 })
        wrote = true
        setPendingPhotos((prev) => prev.filter((row) => row.key !== item.key))
      }

      if (!wrote) {
        onClose()
        return
      }

      // The server can ignore a field without an error, so compare what it stored.
      const fresh = await loadResource(current.id)
      const stored = toForm(fresh)
      const ignored = keys.filter((key) => !same(key, form[key], stored[key])).map((key) => FIELD_LABELS[key])
      lines.forEach((line, index) => {
        const now = stored.variants.find((row) => row.id === line.id)
        const changed = lineKeys.get(line.id)
        if (changed) {
          VARIANT_FIELDS.filter(({ key }) => changed.includes(key) && !(now && same(key, line[key], now[key]))).forEach(
            ({ label }) => ignored.push(`variant ${index + 1} ${label.replace(' *', '')}`)
          )
        } else if (line.sku.trim() && !stored.variants.some((row) => same('sku', row.sku, line.sku))) {
          ignored.push(`variant ${index + 1} SKU`)
        }
      })
      if (!ignored.length) {
        onSaved(fresh, creating ? `${fresh.name} added.` : `${fresh.name} updated.`)
        return
      }
      setResource(fresh)
      setPhotos(fresh.photos)
      setForm(stored)
      setError(`Saved, but the server did not change: ${ignored.join(', ')}.`)
      onSaved(fresh, '')
    } catch (err) {
      console.error('Resource save failed', err)
      setError(wrote && creating ? 'The resource was added, but its photos were not. Save again to retry the photos.' : saveError(err))
      if (wrote) {
        // Restart from what the server has now, so saving again never repeats finished steps.
        const fresh = await loadResource(current.id).catch(() => current)
        setResource(fresh)
        setPhotos(fresh.photos)
        setForm((prev) => (creating ? toForm(fresh) : { ...prev, variants: lines }))
        onSaved(fresh, '')
      }
    } finally {
      setSaving(false)
    }
  }

  const field = (key, { wide, ...props } = {}) => (
    <label className={wide ? 'sm:col-span-2' : ''}>
      <span className={labelClass}>{key === 'name' ? 'Name *' : FIELD_LABELS[key]}</span>
      <input className={fieldClass} value={form[key]} onChange={set(key)} {...props} />
    </label>
  )
  const number = { type: 'number', min: 0 }
  const lines = form?.variants || []
  const stockTotal = (key) => (resource?.variants || []).reduce((total, variant) => total + (Number(variant[key]) || 0), 0)
  const readOnlyStock = { ...number, disabled: true, title: 'Changes through Stock in' }
  const venueOptions =
    !form?.venueId || venues.some((venue) => venue.id === form.venueId)
      ? venues
      : [...venues, { id: form.venueId, name: resource?.venue_name || `Venue ${form.venueId}` }]
  const addressNames = venueOptions.map((venue) => venue.venueName || venue.name)
  const addressOptions = form?.address && !addressNames.includes(form.address) ? [form.address, ...addressNames] : addressNames

  return (
    <Modal
      open
      onClose={close}
      title={resourceId || resource ? 'Edit resource' : 'Add resource'}
      description="Saved to CARE Catalog Resources (with optional variants and photos)."
      size="wide"
      labelledBy="catalog-resource-form-title"
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={close} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="catalog-resource-form" className={btnPrimary} disabled={busy || !form}>
            {saving ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {saving ? 'Saving...' : resourceId || resource ? 'Save changes' : 'Create resource'}
          </button>
        </>
      }
    >
      {loadFailed ? (
        <ErrorState
          message="Could not load this resource."
          onRetry={() => {
            setLoadFailed(false)
            setAttempt((n) => n + 1)
          }}
        />
      ) : !form ? (
        <LoadingState label="Loading resource…" />
      ) : (
        <form id="catalog-resource-form" onSubmit={submit} noValidate>
          {error ? (
            <p className="sticky top-0 z-10 mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {field('name', { wide: true, maxLength: 120 })}
            {field('brand')}
            {field('category', { list: 'catalog-resource-categories' })}
            <datalist id="catalog-resource-categories">
              {categories.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <label>
              <span className={labelClass}>{FIELD_LABELS.venueId}</span>
              <select className={fieldClass} value={form.venueId} onChange={set('venueId')} disabled={venuesFailed}>
                <option value="">Not set</option>
                {venueOptions.map((venue) => (
                  <option key={venue.id} value={venue.id}>
                    {venue.name}
                  </option>
                ))}
              </select>
              {venuesFailed ? <span className="mt-1 block text-xs text-rose-700">Locations could not be loaded.</span> : null}
            </label>
            {field('reorderLevel', number)}
            {field('available', { ...readOnlyStock, ...(lines.length ? { value: stockTotal('availableQuantity') } : {}) })}
            {field('total', { ...readOnlyStock, ...(lines.length ? { value: stockTotal('totalQuantity') } : {}) })}
            {field('rentPrice', { ...number, step: '0.01' })}
            {field('tags')}
            <label>
              <span className={labelClass}>{FIELD_LABELS.visible}</span>
              <select
                className={fieldClass}
                value={form.visible ? 'true' : 'false'}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, visible: e.target.value === 'true' }))
                  setError('')
                }}
                disabled={busy}
              >
                <option value="true">True</option>
                <option value="false">False</option>
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className={labelClass}>{FIELD_LABELS.address}</span>
              <select
                className={fieldClass}
                value={form.address}
                onChange={set('address')}
                disabled={venuesFailed && !form.address}
              >
                <option value="">{venues.length || venuesFailed ? 'Not set' : 'Loading...'}</option>
                {addressOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              {venuesFailed ? <span className="mt-1 block text-xs text-rose-700">Locations could not be loaded.</span> : null}
            </label>
            <label className="sm:col-span-2">
              <span className={labelClass}>{FIELD_LABELS.description}</span>
              <textarea className={`${fieldClass} min-h-20`} rows={3} value={form.description} onChange={set('description')} />
            </label>

            <section className="border-t border-stone-100 pt-3 sm:col-span-2">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-800">Photos</h4>
                <button type="button" onClick={() => photoInputRef.current?.click()} className={btnSecondary} disabled={busy}>
                  <FiImage className="h-3.5 w-3.5" aria-hidden />
                  Add photos
                </button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept={PHOTO_ACCEPT}
                  multiple
                  className="hidden"
                  aria-label="Photo files"
                  onChange={pickPhotos}
                />
              </div>
              <p className="mb-2 text-[11px] text-slate-500">
                JPG, PNG, or WebP · max 10 MB each. New photos upload when you save. Delete and Primary apply immediately.
              </p>
              {!photos.length && !pendingPhotos.length ? (
                <p className="rounded-md border border-dashed border-stone-200 px-3 py-4 text-center text-xs text-slate-500">
                  No photos yet. Add one or more images for this resource.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {photos.map((photo, index) => (
                    <div key={photo.id} className="relative w-24 overflow-hidden rounded-md border border-slate-200 bg-white">
                      <img src={photo.url || photo.image_url || photo.image} alt={`Photo ${index + 1}`} className="h-20 w-24 object-cover" />
                      {photo.is_primary ? (
                        <span className="absolute left-1 top-1 rounded bg-emerald-700 px-1 py-0.5 text-[11px] font-semibold text-white">
                          Primary
                        </span>
                      ) : null}
                      <div className="flex border-t border-slate-100">
                        {photo.is_primary ? null : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => changePhoto(photo, setPrimaryCatalogPhoto, 'Could not set the primary photo.')}
                            className="min-h-8 flex-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                            aria-label={`Make photo ${index + 1} primary`}
                          >
                            Primary
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => changePhoto(photo, deleteCatalogPhoto, 'Could not delete the photo.')}
                          className="min-h-8 flex-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          aria-label={`Delete photo ${index + 1}`}
                        >
                          {photoBusyId === photo.id ? '…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  ))}
                  {pendingPhotos.map((photo, index) => (
                    <div key={photo.key} className="relative w-24 overflow-hidden rounded-md border border-dashed border-indigo-300 bg-indigo-50/40">
                      <img src={photo.previewUrl} alt={photo.file.name} className="h-20 w-24 object-cover" />
                      <span className="absolute left-1 top-1 rounded bg-indigo-600 px-1 py-0.5 text-[11px] font-semibold text-white">New</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPendingPhotos((prev) => prev.filter((row) => row.key !== photo.key))}
                        className="min-h-8 w-full border-t border-indigo-100 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        aria-label={`Remove new photo ${index + 1}`}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="border-t border-stone-100 pt-3 sm:col-span-2">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-800">Variants ({lines.length})</h4>
                <button type="button" onClick={addLine} className={btnSecondary} disabled={busy}>
                  <FiPlus className="h-3.5 w-3.5" aria-hidden />
                  Add variant
                </button>
              </div>
              <p className="mb-2 text-[11px] text-slate-500">
                {onStockIn
                  ? 'Use Stock in to add stock. Save a new variant before adding its stock.'
                  : 'Stock is read-only here. Add it with Stock in on Inventory Management.'}
              </p>
              {!lines.length ? (
                <p className="rounded-md border border-dashed border-stone-200 px-3 py-4 text-center text-xs text-slate-500">
                  No variants yet. Add sizes/packs with their own price.
                </p>
              ) : (
                <ul className="space-y-2">
                  {lines.map((line, index) => (
                    <li key={line.key} className="rounded-lg border border-stone-200 bg-stone-50/60 p-2.5">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold text-stone-600">
                          Variant {index + 1}
                          {line.id ? '' : ' · new'}
                        </p>
                        <button
                          type="button"
                          onClick={() => removeLine(line.key)}
                          disabled={busy}
                          className={`${btnGhost} text-rose-700`}
                          aria-label={`Remove variant ${index + 1}`}
                        >
                          <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {VARIANT_FIELDS.map(({ key, label, placeholder, number: isNumeric, readOnly }) => readOnly && onStockIn && line.id ? (
                          <div key={key}>
                            <span className={labelClass}>{label}</span>
                            <div className="flex min-h-9 items-center justify-between gap-2">
                              <span className="text-sm font-semibold tabular-nums text-slate-900">{line[key]}</span>
                              <button
                                type="button"
                                onClick={() => startStockIn(line.id)}
                                className={btnSecondary}
                                disabled={busy}
                                aria-label={`Stock in for variant ${index + 1}`}
                              >
                                <FiPlus className="h-3.5 w-3.5" aria-hidden />
                                Stock in
                              </button>
                            </div>
                          </div>
                        ) : (
                          <label key={key}>
                            <span className={labelClass}>{label}</span>
                            <input
                              className={fieldClass}
                              value={line[key]}
                              onChange={setLine(line.key, key)}
                              placeholder={readOnly ? '0' : placeholder}
                              disabled={readOnly}
                              {...(isNumeric ? { type: 'number', min: 0, step: key === 'stock' ? 1 : '0.01' } : {})}
                            />
                          </label>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </form>
      )}
    </Modal>
  )
}
