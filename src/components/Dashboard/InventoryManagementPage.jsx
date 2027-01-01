import { useCallback, useEffect, useMemo, useState } from 'react'
import { FiArrowLeft, FiEdit2, FiPackage, FiSearch } from 'react-icons/fi'
import { EmptyState, ErrorState, LoadingState } from '../wix-ui/PageState'
import CatalogResourceFormModal from './CatalogResourceFormModal'
import StockInDrawer from './StockInDrawer'
import {
  buildCatalogResourceBody,
  createCatalogResource,
  createResourceVariant,
  createResourceCategory,
  createVendor,
  getCatalogResource,
  listAllCatalogResources,
  listResourceCategories,
  listVendors,
  listVenueOptions,
  money2,
  receiveStock,
} from '../../api/careResourcesApi'
import { tableWrapClass } from '../../utils/ui'

function itemName(variant) {
  const { Type, Quantity } = variant.option_values
  const parts = [Type, String(Quantity ?? '') === '1' ? '' : Quantity].filter(Boolean)
  return parts.join(' / ') || variant.label
}

function toInventoryRow(resource) {
  const place = {
    category: resource.category,
    venueId: resource.venue == null ? '' : String(resource.venue),
    location: resource.venue_name || '',
  }
  return {
    id: String(resource.id),
    name: resource.name,
    brand: resource.brand,
    category: resource.category,
    categoryId: resource.categoryId == null ? '' : String(resource.categoryId),
    reorderLevel: Number(resource.reorderLevel) || 0,
    imageUrl: resource.imageUrl,
    items: resource.variants.length
      ? resource.variants.map((variant) => ({
          ...place,
          id: `variant-${variant.id}`,
          variantId: String(variant.id),
          name: itemName(variant),
          sku: variant.sku || '',
          quantity: Number(variant.availableQuantity) || 0,
        })).map((item, _, items) => (
          items.length === 1 && item.quantity === 0 && Number(resource.availableQuantity) > 0
            ? { ...item, quantity: Number(resource.availableQuantity) || 0 }
            : item
        ))
      : [
          {
            ...place,
            id: `resource-${resource.id}`,
            variantId: '',
            name: resource.name,
            sku: resource.sku || '',
            quantity: Number(resource.availableQuantity) || 0,
          },
        ],
  }
}

const stockOf = (resource) => resource.items.reduce((sum, item) => sum + item.quantity, 0)

const variantsOf = (resource) => {
  const map = new Map()
  resource.items.forEach((item) => {
    if (item.variantId && !map.has(item.variantId)) {
      map.set(item.variantId, { id: item.variantId, name: item.name, sku: item.sku })
    }
  })
  return [...map.values()]
}

const variantText = (resource) => {
  const variants = variantsOf(resource)
  return variants.length > 1 ? `${variants.length} variants` : variants[0]?.sku || 'No variants'
}

const newVariantBody = (line) => ({
  option_values: { Type: line.name, Quantity: '1' },
  name: line.name,
  sku: line.sku,
  price: money2(line.price),
  compare_at_price: money2(0),
  is_active: true,
})

const quantityOf = (row, variantId) =>
  (row?.items || []).filter((item) => item.variantId === String(variantId || '')).reduce((sum, item) => sum + item.quantity, 0)

const SERVER_FIELDS = {
  venue_id: 'location',
  storage_location: 'storage location',
  quantity: 'quantity',
  vendor: 'vendor',
  unit_cost: 'unit cost',
  gst_type: 'GST type',
  gst_rate: 'GST rate',
  invoice_number: 'invoice number',
  invoice_date: 'invoice date',
  invoice_file: 'invoice file',
  name: 'name',
  phone: 'vendor phone',
  gstin: 'GSTIN',
  sku: 'SKU',
  price: 'selling price',
  categoryId: 'category',
  reorderLevel: 'reorder level',
}

function stockError(err) {
  const status = err?.response?.status
  if (status === 401) return 'Your login has expired. Sign in again, then save.'
  if (status === 403) return 'You do not have permission to add stock.'
  if (status === 400) {
    const data = err.response.data
    const fields = [data, data?.receipt, data?.errors]
      .filter((part) => part && typeof part === 'object')
      .flatMap((part) => Object.keys(part))
      .map((key) => SERVER_FIELDS[key])
      .filter(Boolean)
    return fields.length
      ? `The server did not accept: ${[...new Set(fields)].join(', ')}.`
      : 'The server did not accept this entry. Check the details and save again.'
  }
  return 'The server did not confirm this entry. Check the stock before saving again, so it is not added twice.'
}

const statusOf = (stock, reorderLevel) => {
  if (stock <= 0) return 'out'
  if (stock <= reorderLevel) return 'low'
  return 'in'
}

const STATUS_LABEL = { in: 'In stock', low: 'Low stock', out: 'Out of stock' }
const STATUS_CLASS = {
  in: 'text-emerald-700',
  low: 'text-amber-700',
  out: 'text-rose-700',
}

const compareText = (a, b) => String(a || '').localeCompare(String(b || ''), 'en', { sensitivity: 'base' })

const fieldClass =
  'h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-base text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 sm:h-8 sm:text-xs'
const labelClass = 'mb-0.5 block text-[11px] font-medium text-slate-600'

function ResourcePhoto({ url, className }) {
  const [failedUrl, setFailedUrl] = useState('')
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-slate-50 text-slate-400 ${className}`}>
      {url && url !== failedUrl ? (
        <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setFailedUrl(url)} />
      ) : (
        <FiPackage className="h-4 w-4" aria-hidden />
      )}
    </span>
  )
}

function Fact({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="truncate text-sm font-semibold text-slate-900">{value}</dd>
    </div>
  )
}

function ResourceDetail({ resource, notes, onBack, onEdit, onAddStock }) {
  const items = [...resource.items].sort((a, b) => compareText(a.location, b.location) || compareText(a.name, b.name))
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-9 w-fit items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-8"
        >
          <FiArrowLeft className="h-3.5 w-3.5" aria-hidden />
          Back to inventory
        </button>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-8"
          >
            <FiEdit2 className="h-3.5 w-3.5" aria-hidden />
            Edit
          </button>
          <button
            type="button"
            onClick={() => onAddStock()}
            className="min-h-9 rounded-md bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-8"
          >
            Stock in
          </button>
        </div>
      </div>

      <div className="flex min-w-0 items-start gap-2 rounded-lg border border-slate-200 bg-white p-2">
        <ResourcePhoto url={resource.imageUrl} className="h-12 w-12" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="text-sm font-semibold text-slate-900">{resource.name}</h2>
            <p className="text-[11px] text-slate-500">
              {variantText(resource)}
            </p>
          </div>
          <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3 lg:grid-cols-6">
            <Fact label="Category" value={resource.category || '—'} />
            <Fact label="Brand" value={resource.brand || '—'} />
            <Fact label="Status" value={STATUS_LABEL[resource.status]} />
            <Fact label="On hand" value={`${resource.stock} units`} />
            <Fact label="Reorder level" value={`${resource.reorderLevel} units`} />
            <Fact label="Location" value={resource.locations.join(', ') || 'Not set'} />
          </dl>
        </div>
      </div>

      {notes}

      <section className="min-w-0">
        <h3 className="mb-1.5 text-sm font-semibold text-slate-900">Stock by venue</h3>

        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-3 text-center text-xs text-slate-500">
            No stock rows for this resource.
          </p>
        ) : (
          <div className={`${tableWrapClass} min-w-0 max-w-full overflow-x-hidden`}>
            <div className="min-w-0 max-w-full overflow-x-auto">
              <table className="w-full min-w-max border-collapse text-left text-[11px] text-slate-700">
                <thead className="bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-2 py-1.5">Venue</th>
                    <th className="px-2 py-1.5">Item</th>
                    <th className="px-2 py-1.5">SKU</th>
                    <th className="px-2 py-1.5">Category</th>
                    <th className="px-2 py-1.5 text-right">On hand</th>
                    <th className="px-2 py-1.5">Status</th>
                    <th className="px-2 py-1.5">Vendor</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const rowStatus = statusOf(item.quantity, resource.reorderLevel)
                    return (
                      <tr key={item.id} className="border-t border-slate-100">
                        <td className="px-2 py-1 font-medium text-slate-900">{item.location || 'Not set'}</td>
                        <td className="px-2 py-1">{item.name}</td>
                        <td className="px-2 py-1">{item.sku || '—'}</td>
                        <td className="px-2 py-1">{item.category || '—'}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{item.quantity}</td>
                        <td className={`px-2 py-1 font-medium ${STATUS_CLASS[rowStatus]}`}>{STATUS_LABEL[rowStatus]}</td>
                        <td className="px-2 py-1">
                          {item.vendorName ? (
                            <span>
                              {item.vendorName}
                              {item.vendorPhone ? <span className="block text-slate-500">{item.vendorPhone}</span> : null}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

export default function InventoryManagementPage() {
  const [view, setView] = useState('grid')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [brand, setBrand] = useState('')
  const [location, setLocation] = useState('')
  const [status, setStatus] = useState('')
  const [openId, setOpenId] = useState(null)
  const [formTarget, setFormTarget] = useState(null)
  const [savedText, setSavedText] = useState('')
  const [warnText, setWarnText] = useState('')
  const [rows, setRows] = useState([])
  const [rowsStatus, setRowsStatus] = useState('loading') // loading | ready | error | expired
  const [rowsAttempt, setRowsAttempt] = useState(0)
  const [matches, setMatches] = useState(null) // { key, status, ids } for the last category/brand request
  const [matchesAttempt, setMatchesAttempt] = useState(0)
  const [stockInOpen, setStockInOpen] = useState(false)
  const [stockInInitial, setStockInInitial] = useState(null)
  const [vendors, setVendors] = useState([])
  const [vendorsStatus, setVendorsStatus] = useState('loading') // loading | ready | error
  const [vendorsAttempt, setVendorsAttempt] = useState(0)
  const [receipts, setReceipts] = useState([])
  const [venues, setVenues] = useState([])
  const [venuesStatus, setVenuesStatus] = useState('loading') // loading | ready | error
  const [venuesAttempt, setVenuesAttempt] = useState(0)
  const [categories, setCategories] = useState([])
  const [categoriesStatus, setCategoriesStatus] = useState('loading') // loading | ready | error
  const [categoriesAttempt, setCategoriesAttempt] = useState(0)

  useEffect(() => {
    let active = true
    listVenueOptions()
      .then((options) => {
        if (!active) return
        setVenues(options)
        setVenuesStatus('ready')
      })
      .catch((err) => {
        console.error('Venue dropdown failed', err)
        if (active) setVenuesStatus('error')
      })
    return () => {
      active = false
    }
  }, [venuesAttempt])

  useEffect(() => {
    let active = true
    listVendors()
      .then((list) => {
        if (!active) return
        setVendors(list)
        setVendorsStatus('ready')
      })
      .catch((err) => {
        console.error('Vendors failed', err)
        if (active) setVendorsStatus('error')
      })
    return () => {
      active = false
    }
  }, [vendorsAttempt])

  useEffect(() => {
    let active = true
    listResourceCategories()
      .then((list) => {
        if (!active) return
        setCategories(list)
        setCategoriesStatus('ready')
      })
      .catch((err) => {
        console.error('Resource categories failed', err)
        if (active) setCategoriesStatus('error')
      })
    return () => {
      active = false
    }
  }, [categoriesAttempt])

  useEffect(() => {
    let active = true
    listAllCatalogResources()
      .then((list) => {
        if (!active) return
        setRows(list.map(toInventoryRow))
        setRowsStatus('ready')
      })
      .catch((err) => {
        console.error('Inventory resources failed', err)
        if (active) setRowsStatus(err?.response?.status === 401 ? 'expired' : 'error')
      })
    return () => {
      active = false
    }
  }, [rowsAttempt])

  const categoryParam = category.trim()
  const brandParam = brand.trim()
  const filterKey = categoryParam || brandParam ? JSON.stringify([categoryParam, brandParam]) : ''

  useEffect(() => {
    if (!filterKey) return undefined
    let active = true
    const timer = setTimeout(() => {
      listAllCatalogResources({ category: categoryParam, brand: brandParam })
        .then((list) => {
          if (active) setMatches({ key: filterKey, status: 'ready', ids: new Set(list.map((row) => String(row.id))) })
        })
        .catch((err) => {
          console.error('Inventory filter failed', err)
          if (active) {
            setMatches({ key: filterKey, status: err?.response?.status === 401 ? 'expired' : 'error', ids: new Set() })
          }
        })
    }, 400)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [filterKey, categoryParam, brandParam, matchesAttempt])

  const matchesStatus = !filterKey ? 'ready' : matches?.key === filterKey ? matches.status : 'loading'
  const listStatus = rowsStatus === 'ready' ? matchesStatus : rowsStatus

  const hasFilters = Boolean(query || category || brand || location || status)
  const clearFilters = () => {
    setQuery('')
    setCategory('')
    setBrand('')
    setLocation('')
    setStatus('')
  }

  const retryMatches = () => {
    setMatches(null)
    setMatchesAttempt((n) => n + 1)
  }

  const retryRows = () => {
    setRowsStatus('loading')
    setRowsAttempt((n) => n + 1)
  }

  const retryVenues = () => {
    setVenuesStatus('loading')
    setVenuesAttempt((n) => n + 1)
  }

  const retryVendors = () => {
    setVendorsStatus('loading')
    setVendorsAttempt((n) => n + 1)
  }

  const retryCategories = () => {
    setCategoriesStatus('loading')
    setCategoriesAttempt((n) => n + 1)
  }

  const closeStockIn = useCallback(() => setStockInOpen(false), [])
  const loadStockInResource = useCallback(async (id) => {
    const fresh = await getCatalogResource(id)
    const row = toInventoryRow(fresh)
    return { id: row.id, name: row.name, venueId: row.items[0]?.venueId || '', variants: variantsOf(row) }
  }, [])

  const catalog = useMemo(() => {
    const venueNames = new Map(venues.map((venue) => [venue.id, venue.name]))
    return rows.map((resource) => {
      const stock = stockOf(resource)
      const items = resource.items.map((item) => ({ ...item, location: venueNames.get(item.venueId) || item.location }))
      return {
        ...resource,
        items,
        stock,
        locations: [...new Set(items.map((item) => item.location).filter(Boolean))].sort(compareText),
        status: statusOf(stock, resource.reorderLevel),
      }
    })
  }, [rows, venues])

  const resources = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const rows = catalog.filter((row) => {
      const text = [row.name, row.brand, row.category, ...row.items.map((item) => item.sku)].join(' ')
      if (needle && !text.toLowerCase().includes(needle)) return false
      if (filterKey && !matches?.ids.has(row.id)) return false
      if (location && !row.items.some((item) => item.venueId === location)) return false
      if (status && row.status !== status) return false
      return true
    })
    return rows.sort((a, b) => compareText(a.name, b.name))
  }, [catalog, query, filterKey, matches, location, status])

  const openResource = catalog.find((row) => row.id === openId) || null

  const drawerItems = catalog.map((row) => ({ id: row.id, name: row.name, variants: variantsOf(row) }))
  const drawerCategories = categories.length
    ? categories
    : [...new Map(rows.filter((row) => row.categoryId).map((row) => [row.categoryId, { id: row.categoryId, name: row.category }])).values()].sort(
        (a, b) => compareText(a.name, b.name),
      )

  const openStockIn = (initial = null) => {
    setStockInInitial(initial)
    setStockInOpen(true)
  }

  const saveStockIn = async (payload) => {
    clearNotes()
    const target = rows.find((row) => row.id === payload.itemId)
    const lineName = (line) =>
      line.name || (target && variantsOf(target).find((row) => row.id === line.id)?.name) || target?.name || 'this resource'
    const keyOf = (vendorName, line) =>
      [vendorName, payload.invoice.number, payload.itemId, line.id || line.sku, payload.locationId].join('|').toLowerCase()

    let vendor = vendors.find((row) => row.id === payload.vendor.id)
    if (payload.vendor.id && payload.variants.some((line) => receipts.includes(keyOf(vendor?.name, line)))) {
      throw new Error('This vendor, invoice, variant, and location are already recorded.')
    }

    let resourceId = payload.itemId
    let created = null
    try {
      if (!payload.vendor.id) {
        vendor = await createVendor(payload.vendor)
        setVendors((prev) => [...prev, vendor].sort((a, b) => compareText(a.name, b.name)))
      }
      if (payload.mode === 'resource' || payload.mode === 'resources') {
        let category =
          categories.find((row) => row.id === payload.resource.categoryId) ||
          categories.find((row) => row.name.toLowerCase() === String(payload.resource.categoryName || '').toLowerCase())
        if (!category && payload.resource.categoryName) {
          category = await createResourceCategory({ name: payload.resource.categoryName })
          setCategories((prev) => [...prev, category].sort((a, b) => compareText(a.name, b.name)))
        }
        if (!category?.id) throw new Error('Choose a category.')
        payload.category = category
        if (payload.mode === 'resource') {
          created = await createCatalogResource({
            ...buildCatalogResourceBody({
              name: payload.resource.name,
              category: category?.name,
              venue: Number(payload.locationId),
            }),
            variants: payload.variants.map(newVariantBody),
            categoryId: category?.id,
            reorderLevel: payload.resource.reorderLevel,
          })
          resourceId = String(created.id)
        }
      }
    } catch (err) {
      console.error('Stock in failed', err)
      if (!err?.response && err?.message === 'The server did not return the new category.') throw err
      if (!err?.response && err?.message === 'Choose a category.') throw err
      throw new Error(stockError(err), { cause: err })
    }

    // Once anything is stored, a failure is reported instead of thrown, so saving again cannot repeat it.
    let wrote = Boolean(created)
    const sent = []
    const failed = []
    let reason = ''
    for (const line of payload.variants) {
      try {
        let variantId = line.id
        if (payload.mode === 'resources') {
          const made = await createCatalogResource({
            ...buildCatalogResourceBody({
              name: line.name,
              category: payload.category?.name,
              venue: Number(payload.locationId),
              rentPrice: line.price,
            }),
            variants: [newVariantBody(line)],
            sku: line.sku,
            categoryId: payload.category?.id,
            reorderLevel: payload.resource.reorderLevel,
          })
          resourceId = String(made.id)
          const stored = made.variants?.length ? made : await getCatalogResource(made.id)
          variantId =
            stored.variants.find((row) => String(row.sku || '').toLowerCase() === line.sku.toLowerCase())?.id ||
            stored.variants[0]?.id ||
            ''
          if (!variantId) throw new Error('The new resource variant was not created')
          wrote = true
          const row = toInventoryRow(made)
          setRows((prev) => (prev.some((r) => r.id === row.id) ? prev.map((r) => (r.id === row.id ? row : r)) : [...prev, row]))
        } else if (created) {
          variantId = created.variants.find((row) => String(row.sku || '').toLowerCase() === line.sku.toLowerCase())?.id
          if (!variantId) throw new Error('The new variant was not in the response')
        } else if (payload.mode === 'variant') {
          variantId = (await createResourceVariant(resourceId, newVariantBody(line))).id
          wrote = true
        }
        await receiveStock({
          resourceId,
          variantId: variantId || undefined,
          invoiceFile: payload.invoice.file,
          receipt: {
            venue_id: payload.locationId,
            ...(payload.storageLocation ? { storage_location: payload.storageLocation } : {}),
            quantity: line.quantity,
            vendor: vendor.id,
            unit_cost: money2(line.unitCost),
            gst_type: payload.gstType === 'igst' ? 'INTERSTATE' : 'INTRASTATE',
            gst_rate: String(payload.gstRate),
            invoice_number: payload.invoice.number,
            invoice_date: payload.invoice.date,
          },
        })
        wrote = true
        sent.push({ ...line, variantId })
      } catch (err) {
        console.error('Stock in failed', err)
        if (!wrote) throw new Error(stockError(err), { cause: err })
        failed.push(lineName(line))
        reason = stockError(err)
      }
    }
    setReceipts((prev) => [...prev, ...sent.map((line) => keyOf(vendor.name, line))])
    setMatchesAttempt((n) => n + 1)

    const warnings = failed.length
      ? [`Stock was not added for ${failed.join(', ')}. ${reason} Use Add quantity for anything already in the list.`]
      : []
    if (payload.mode === 'resources') {
      if (sent.length) setSavedText(`Stock added to ${sent.length} resource${sent.length === 1 ? '' : 's'}.`)
      setWarnText(warnings.join(' '))
      setMatchesAttempt((n) => n + 1)
      retryRows()
      return
    }
    const fresh = await getCatalogResource(resourceId).catch((err) => {
      console.error('Resource reload failed', err)
      return null
    })
    if (fresh) {
      const row = toInventoryRow(fresh)
      const unchanged = sent.filter((line) => quantityOf(row, line.variantId) <= quantityOf(target, line.variantId))
      if (unchanged.length) {
        warnings.push(
          `The server accepted the entry but still shows the old stock for ${unchanged.map(lineName).join(', ')}. Check before adding it again.`
        )
      } else if (sent.length) {
        setSavedText(`Stock added to ${row.name}.`)
      }
      // The resource API does not return the vendor, so it shows only until the page reloads.
      const sentIds = sent.map((line) => String(line.variantId || ''))
      row.items = row.items.map((item) =>
        sentIds.includes(item.variantId) ? { ...item, vendorName: vendor.name, vendorPhone: vendor.phone } : item
      )
      setRows((prev) => (prev.some((r) => r.id === row.id) ? prev.map((r) => (r.id === row.id ? row : r)) : [...prev, row]))
    } else {
      retryRows()
    }
    setWarnText(warnings.join(' '))
  }

  const stockInDrawer = (
    <StockInDrawer
      open={stockInOpen}
      onClose={closeStockIn}
      onSubmit={saveStockIn}
      initial={stockInInitial}
      items={drawerItems}
      categories={drawerCategories}
      categoriesStatus={categoriesStatus}
      onRetryCategories={retryCategories}
      locations={venues}
      locationsStatus={venuesStatus}
      onRetryLocations={retryVenues}
      vendors={vendors}
      vendorsStatus={vendorsStatus}
      onRetryVendors={retryVendors}
      onLoadResource={loadStockInResource}
    />
  )

  const warnNote = warnText ? (
    <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800" role="alert">
      {warnText}
    </p>
  ) : null

  const clearNotes = () => {
    setSavedText('')
    setWarnText('')
  }

  const savedNote = savedText ? (
    <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800" role="status">
      {savedText}
    </p>
  ) : null

  const openForm = (id) => {
    clearNotes()
    setFormTarget({ id })
  }

  const resourceForm = formTarget ? (
    <CatalogResourceFormModal
      resourceId={formTarget.id}
      categories={drawerCategories.map((row) => row.name)}
      takenSkus={rows
        .filter((row) => row.id !== formTarget.id)
        .flatMap((row) => row.items.map((item) => item.sku.toLowerCase()))}
      onStockIn={(variantId) => {
        setFormTarget(null)
        openStockIn({ mode: 'quantity', itemId: formTarget.id, variantId: String(variantId) })
      }}
      onClose={() => setFormTarget(null)}
      onSaved={(fresh, message) => {
        const saved = toInventoryRow(fresh)
        setRows((prev) =>
          prev.some((row) => row.id === saved.id) ? prev.map((row) => (row.id === saved.id ? saved : row)) : [...prev, saved]
        )
        setMatchesAttempt((n) => n + 1)
        if (!message) return
        setFormTarget(null)
        setSavedText(message)
      }}
    />
  ) : null

  if (openResource) {
    return (
      <>
        <ResourceDetail
          resource={openResource}
          notes={
            <>
              {savedNote}
              {warnNote}
            </>
          }
          onBack={() => {
            clearNotes()
            setOpenId(null)
          }}
          onEdit={() => openForm(openResource.id)}
          onAddStock={() => openStockIn({ mode: 'quantity', itemId: openResource.id })}
        />
        {resourceForm}
        {stockInDrawer}
      </>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900">Inventory Management</h2>
          <p className="text-[11px] text-slate-500">
            {listStatus === 'ready' ? `${resources.length} of ${catalog.length} resources` : 'Stock by resource and location'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => openStockIn({ mode: 'resource' })}
          disabled={rowsStatus !== 'ready'}
          className="min-h-9 rounded-md bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8"
        >
          Stock in
        </button>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-2">
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <div className="min-w-[12rem] flex-1">
            <label htmlFor="inventory-search" className={labelClass}>
              Search
            </label>
            <div className="relative">
              <FiSearch className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                id="inventory-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, SKU, brand"
                className={`${fieldClass} pl-7`}
              />
            </div>
          </div>
          <div className="w-full sm:w-32">
            <label htmlFor="inventory-category" className={labelClass}>
              Category
            </label>
            <input
              id="inventory-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="All"
              className={fieldClass}
            />
          </div>
          <div className="w-full sm:w-32">
            <label htmlFor="inventory-brand" className={labelClass}>
              Brand
            </label>
            <input
              id="inventory-brand"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="All"
              className={fieldClass}
            />
          </div>
          <div className="w-full sm:w-36">
            <label htmlFor="inventory-location" className={labelClass}>
              Location
            </label>
            <select
              id="inventory-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              disabled={venuesStatus !== 'ready'}
              className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <option value="">{{ loading: 'Loading...', error: 'Unavailable' }[venuesStatus] || 'All'}</option>
              {venues.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  {venue.name}
                </option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-32">
            <label htmlFor="inventory-status" className={labelClass}>
              Status
            </label>
            <select id="inventory-status" value={status} onChange={(e) => setStatus(e.target.value)} className={fieldClass}>
              <option value="">All</option>
              <option value="in">In stock</option>
              <option value="low">Low stock</option>
              <option value="out">Out of stock</option>
            </select>
          </div>
          <div>
            <p className={labelClass} id="inventory-view-label">
              View
            </p>
            <div className="inline-flex h-9 rounded-md border border-slate-300 p-0.5 sm:h-8" role="group" aria-labelledby="inventory-view-label">
              {['grid', 'table'].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setView(mode)}
                  aria-pressed={view === mode}
                  className={`rounded px-2.5 text-xs font-semibold capitalize focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    view === mode ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={clearFilters}
            disabled={!hasFilters}
            className="h-9 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 sm:h-8"
          >
            Clear filters
          </button>
        </div>
      </div>

      {venuesStatus === 'error' ? (
        <p className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-700" role="alert">
          Could not load locations.
          <button
            type="button"
            onClick={retryVenues}
            className="min-h-8 font-semibold underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Retry
          </button>
        </p>
      ) : null}

      {savedNote}
      {warnNote}

      {listStatus === 'loading' ? (
        <LoadingState label="Loading resources…" />
      ) : listStatus !== 'ready' ? (
        <ErrorState
          message={listStatus === 'expired' ? 'Your login has expired. Sign in again.' : 'Could not load resources.'}
          onRetry={rowsStatus === 'ready' ? retryMatches : retryRows}
        />
      ) : catalog.length === 0 ? (
        <EmptyState
          title="No resources yet"
          description="Resources added to the Custom API catalog show here."
          icon={<FiPackage className="h-7 w-7" aria-hidden />}
        />
      ) : resources.length === 0 ? (
        <EmptyState
          title="No matching resources"
          description="Try a different search, category, brand, location, or status."
          icon={<FiPackage className="h-7 w-7" aria-hidden />}
        />
      ) : view === 'grid' ? (
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
          {resources.map((resource) => (
            <button
              key={resource.id}
              type="button"
              onClick={() => setOpenId(resource.id)}
              className="flex min-w-0 items-start gap-2 rounded-lg border border-slate-200 bg-white p-2 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <ResourcePhoto url={resource.imageUrl} className="h-10 w-10" />
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">{resource.name}</span>
                  <span className={`shrink-0 text-[11px] font-medium ${STATUS_CLASS[resource.status]}`}>
                    {STATUS_LABEL[resource.status]}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                  {[variantText(resource), resource.brand, resource.category].filter(Boolean).join(' · ')}
                </span>
                <span className="mt-0.5 flex items-center gap-2 text-xs text-slate-700">
                  <span className="font-semibold tabular-nums text-slate-900">{resource.stock} units</span>
                  <span className="truncate">{resource.locations.join(', ') || 'No location'}</span>
                </span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className={`${tableWrapClass} min-w-0 max-w-full overflow-x-hidden`}>
          <div className="min-w-0 max-w-full overflow-x-auto">
            <table className="w-full min-w-max border-collapse text-left text-[11px] text-slate-700">
              <thead className="bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-2 py-1.5">Resource</th>
                  <th className="px-2 py-1.5">Category</th>
                  <th className="px-2 py-1.5">Brand</th>
                  <th className="px-2 py-1.5">Location</th>
                  <th className="px-2 py-1.5 text-right">Stock</th>
                  <th className="px-2 py-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {resources.map((resource) => (
                  <tr
                    key={resource.id}
                    tabIndex={0}
                    aria-label={`Open ${resource.name}`}
                    onClick={() => setOpenId(resource.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setOpenId(resource.id)
                      }
                    }}
                    className="cursor-pointer border-t border-slate-100 hover:bg-slate-50/80 focus:outline-none focus-visible:bg-indigo-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500"
                  >
                    <td className="px-2 py-1 font-semibold text-slate-900">{resource.name}</td>
                    <td className="px-2 py-1">{resource.category || '—'}</td>
                    <td className="px-2 py-1">{resource.brand || '—'}</td>
                    <td className="px-2 py-1">{resource.locations.join(', ') || 'Not set'}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{resource.stock}</td>
                    <td className={`px-2 py-1 font-medium ${STATUS_CLASS[resource.status]}`}>{STATUS_LABEL[resource.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {resourceForm}
      {stockInDrawer}
    </div>
  )
}
