import { useMemo, useState } from 'react'
import { FiArrowLeft, FiPackage, FiPlus, FiSearch } from 'react-icons/fi'
import { EmptyState } from '../wix-ui/PageState'
import StockInDrawer from './StockInDrawer'
import { tableWrapClass } from '../../utils/ui'

// shortcut: sample rows until the inventory API is connected; replace SAMPLE_RESOURCES then.
const LOW_STOCK_AT = 15

const SAMPLE_RESOURCES = [
  {
    id: 'gauze',
    name: 'Sterile Premium Gauze Pads',
    category: 'Gauze',
    brand: 'Encare',
    items: [
      { id: 'gauze-10', name: '10 × 10 cm', sku: 'GZ-1010', category: 'Gauze', location: 'Malleshwaram', quantity: 24 },
      { id: 'gauze-10-h', name: '10 × 10 cm', sku: 'GZ-1010', category: 'Gauze', location: 'Hegde Nagar', quantity: 12 },
      { id: 'gauze-15', name: '15 × 15 cm', sku: 'GZ-1515', category: 'Gauze', location: 'Malleshwaram', quantity: 8 },
    ],
  },
  {
    id: 'sanitizer',
    name: 'Handrub Sanitizer - 2',
    category: 'Sanitizer',
    brand: 'BAJAJ',
    items: [
      { id: 'san-500', name: '500 ml', sku: 'HS-500', category: 'Sanitizer', location: 'Malleshwaram', quantity: 18 },
      { id: 'san-500-h', name: '500 ml', sku: 'HS-500', category: 'Sanitizer', location: 'Hegde Nagar', quantity: 6 },
    ],
  },
  {
    id: 'mask',
    name: 'Mask',
    category: 'Mask',
    brand: 'SVAACH',
    items: [
      { id: 'mask-3', name: '3 ply', sku: 'MK-3P', category: 'Mask', location: 'Hegde Nagar', quantity: 40 },
      { id: 'mask-n95', name: 'N95', sku: 'MK-N95', category: 'Mask', location: 'Malleshwaram', quantity: 15 },
    ],
  },
  {
    id: 'underpad',
    name: 'Underpad',
    category: 'Underpad',
    brand: '',
    items: [
      { id: 'up-l', name: 'Large', sku: 'UP-L', category: 'Underpad', location: 'Malleshwaram', quantity: 10 },
      { id: 'up-l-h', name: 'Large', sku: 'UP-L', category: 'Underpad', location: 'Hegde Nagar', quantity: 4 },
    ],
  },
  {
    id: 'gloves',
    name: 'Gloves',
    category: 'Gloves',
    brand: 'SVAACH',
    items: [
      { id: 'gl-m', name: 'Medium', sku: 'GV-M', category: 'Gloves', location: 'Hegde Nagar', quantity: 30 },
      { id: 'gl-l', name: 'Large', sku: 'GV-L', category: 'Gloves', location: 'Malleshwaram', quantity: 22 },
    ],
  },
  {
    id: 'cotton',
    name: 'Cotton Roll',
    category: 'Cotton Roll',
    brand: '',
    items: [
      { id: 'ct-100', name: '100 g', sku: 'CR-100', category: 'Cotton Roll', location: 'Malleshwaram', quantity: 9 },
    ],
  },
]

const stockOf = (resource) => resource.items.reduce((sum, item) => sum + item.quantity, 0)
const locationsOf = (resource) => [...new Set(resource.items.map((item) => item.location))].sort()
const skuOf = (resource) => resource.items[0]?.sku || resource.id

const variantsOf = (resource) => {
  const map = new Map()
  resource.items.forEach((item) => {
    if (!map.has(item.sku)) map.set(item.sku, { id: item.sku, name: item.name, sku: item.sku })
  })
  return [...map.values()]
}

const SAMPLE_VENDORS = [
  { id: 'encare', name: 'Encare Supplies', phone: '9876543210' },
  { id: 'svaach', name: 'Svaach Traders', phone: '9123456780' },
]

const statusOf = (stock) => {
  if (stock <= 0) return 'out'
  if (stock <= LOW_STOCK_AT) return 'low'
  return 'in'
}

const STATUS_LABEL = { in: 'In stock', low: 'Low stock', out: 'Out of stock' }
const STATUS_CLASS = {
  in: 'text-emerald-700',
  low: 'text-amber-700',
  out: 'text-rose-700',
}

const compareText = (a, b) => String(a || '').localeCompare(String(b || ''), 'en', { sensitivity: 'base' })

SAMPLE_RESOURCES.forEach((resource) => {
  console.assert(
    stockOf(resource) === resource.items.reduce((sum, item) => sum + item.quantity, 0),
    `${resource.name} stock must equal item quantities`,
  )
})

const fieldClass =
  'h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-base text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 sm:h-8 sm:text-xs'
const labelClass = 'mb-0.5 block text-[11px] font-medium text-slate-600'

function sortItems(items, categorySort, locationSort) {
  return [...items].sort((a, b) => {
    if (categorySort) {
      const byCategory = compareText(a.category, b.category)
      if (byCategory !== 0) return categorySort === 'desc' ? -byCategory : byCategory
    }
    if (locationSort) {
      const byLocation = compareText(a.location, b.location)
      if (byLocation !== 0) return locationSort === 'desc' ? -byLocation : byLocation
    }
    return compareText(a.location, b.location) || compareText(a.name, b.name)
  })
}

function Fact({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="truncate text-sm font-semibold text-slate-900">{value}</dd>
    </div>
  )
}

function ResourceDetail({ resource, categorySort, locationSort, onCategorySort, onLocationSort, onBack, onAddStock }) {
  const items = sortItems(resource.items, categorySort, locationSort)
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
        <button
          type="button"
          onClick={() => onAddStock()}
          className="min-h-9 rounded-md bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-8"
        >
          Add Resources
        </button>
      </div>

      <div className="flex min-w-0 items-start gap-2 rounded-lg border border-slate-200 bg-white p-2">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-slate-50 text-slate-400">
          <FiPackage className="h-5 w-5" aria-hidden />
          <span className="sr-only">No photo for {resource.name}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="text-sm font-semibold text-slate-900">{resource.name}</h2>
            <p className="text-[11px] text-slate-500">
              {resource.brand || '—'} · {resource.category} · {resource.sku}
            </p>
          </div>
          <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3 lg:grid-cols-6">
            <Fact label="SKU" value={resource.sku} />
            <Fact label="Category" value={resource.category} />
            <Fact label="Brand" value={resource.brand || '—'} />
            <Fact label="Status" value={STATUS_LABEL[resource.status]} />
            <Fact label="On hand" value={`${resource.stock} units`} />
            <Fact label="Venues" value={`${resource.locations.length}`} />
          </dl>
        </div>
      </div>

      <p className="text-[11px] text-amber-800" role="status">
        Sample stock for layout only. The inventory API is not connected yet.
      </p>

      <section className="min-w-0">
        <div className="mb-1.5 flex min-w-0 flex-wrap items-end justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">Stock by venue</h3>
          <div className="flex flex-wrap gap-2">
            <div>
              <label htmlFor="detail-category-sort" className={labelClass}>
                Sort by category
              </label>
              <select
                id="detail-category-sort"
                value={categorySort}
                onChange={(e) => onCategorySort(e.target.value)}
                className={`${fieldClass} w-32`}
              >
                <option value="">Default</option>
                <option value="asc">A to Z</option>
                <option value="desc">Z to A</option>
              </select>
            </div>
            <div>
              <label htmlFor="detail-location-sort" className={labelClass}>
                Sort by location
              </label>
              <select
                id="detail-location-sort"
                value={locationSort}
                onChange={(e) => onLocationSort(e.target.value)}
                className={`${fieldClass} w-32`}
              >
                <option value="">Default</option>
                <option value="asc">A to Z</option>
                <option value="desc">Z to A</option>
              </select>
            </div>
          </div>
        </div>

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
                    const rowStatus = statusOf(item.quantity)
                    return (
                      <tr key={item.id} className="border-t border-slate-100">
                        <td className="px-2 py-1 font-medium text-slate-900">{item.location || '—'}</td>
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
  const [categorySort, setCategorySort] = useState('')
  const [locationSort, setLocationSort] = useState('')
  const [openId, setOpenId] = useState(null)
  const [rows, setRows] = useState(SAMPLE_RESOURCES)
  const [stockInOpen, setStockInOpen] = useState(false)
  const [stockInInitial, setStockInInitial] = useState(null)
  const [vendors, setVendors] = useState(SAMPLE_VENDORS)
  const [receipts, setReceipts] = useState([])

  const catalog = useMemo(
    () =>
      rows.map((resource) => {
        const stock = stockOf(resource)
        return {
          ...resource,
          stock,
          locations: locationsOf(resource),
          sku: skuOf(resource),
          status: statusOf(stock),
        }
      }),
    [rows],
  )

  const categories = useMemo(() => [...new Set(catalog.map((row) => row.category))].sort(compareText), [catalog])
  const brands = useMemo(
    () => [...new Set(catalog.map((row) => row.brand).filter(Boolean))].sort(compareText),
    [catalog],
  )
  const locations = useMemo(
    () => [...new Set(catalog.flatMap((row) => row.locations))].sort(compareText),
    [catalog],
  )

  const resources = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const rows = catalog.filter((row) => {
      if (needle && !`${row.name} ${row.sku} ${row.brand} ${row.category}`.toLowerCase().includes(needle)) return false
      if (category && row.category !== category) return false
      if (brand && row.brand !== brand) return false
      if (location && !row.locations.includes(location)) return false
      if (status && row.status !== status) return false
      return true
    })
    rows.sort((a, b) => {
      if (categorySort) {
        const byCategory = compareText(a.category, b.category)
        if (byCategory !== 0) return categorySort === 'desc' ? -byCategory : byCategory
      }
      if (locationSort) {
        const byLocation = compareText(a.locations[0], b.locations[0])
        if (byLocation !== 0) return locationSort === 'desc' ? -byLocation : byLocation
      }
      return compareText(a.name, b.name)
    })
    return rows
  }, [catalog, query, category, brand, location, status, categorySort, locationSort])

  const openResource = catalog.find((row) => row.id === openId) || null

  const drawerItems = catalog.map((row) => ({ id: row.id, name: row.name, variants: variantsOf(row) }))
  const drawerCategories = categories.map((name) => ({ id: name, name }))
  const drawerLocations = locations.map((name) => ({ id: name, name }))

  const openStockIn = (initial = null) => {
    setStockInInitial(initial)
    setStockInOpen(true)
  }

  const saveStockIn = async (payload) => {
    const vendor =
      payload.vendor.id
        ? vendors.find((row) => row.id === payload.vendor.id)
        : { id: `v-${Date.now()}`, name: payload.vendor.name, phone: payload.vendor.phone, gstin: payload.vendor.gstin }
    if (!vendor) throw new Error('Select a vendor.')

    const target = rows.find((row) => row.id === payload.itemId)
    const lines = payload.variants.map((line) => {
      if (!line.id) return line
      const variant = target && variantsOf(target).find((row) => row.id === line.id)
      if (!variant) throw new Error('Select a variant.')
      return { ...line, name: variant.name, sku: variant.sku }
    })
    const receiptKeys = lines.map((line) =>
      [vendor.name, payload.invoice.number, line.sku, payload.locationId].join('|').toLowerCase(),
    )
    if (receiptKeys.some((key) => receipts.includes(key))) {
      throw new Error('This vendor, invoice, variant, and location are already recorded.')
    }

    const receipt = { vendorName: vendor.name, vendorPhone: vendor.phone, receivedOn: payload.invoice.date }
    const receiveLine = (resource, line) => {
      const existing = resource.items.find((item) => item.sku === line.sku && item.location === payload.locationId)
      const items = existing
        ? resource.items.map((item) =>
            item === existing ? { ...item, quantity: item.quantity + line.quantity, ...receipt } : item,
          )
        : [
            ...resource.items,
            {
              id: `${resource.id}-${line.sku}-${payload.locationId}`,
              name: line.name,
              sku: line.sku,
              category: resource.category,
              location: payload.locationId,
              quantity: line.quantity,
              ...receipt,
            },
          ]
      return { ...resource, items }
    }

    if (payload.mode === 'resource') {
      const created = {
        id: `res-${Date.now()}`,
        name: payload.resource.name,
        category: payload.resource.categoryId,
        brand: '',
        reorderLevel: payload.resource.reorderLevel,
        items: [],
      }
      setRows((prev) => [...prev, lines.reduce(receiveLine, created)])
    } else {
      setRows((prev) => prev.map((row) => (row.id === payload.itemId ? lines.reduce(receiveLine, row) : row)))
    }
    if (!payload.vendor.id) setVendors((prev) => [...prev, vendor])
    setReceipts((prev) => [...prev, ...receiptKeys])
  }

  const stockInDrawer = (
    <StockInDrawer
      open={stockInOpen}
      onClose={() => setStockInOpen(false)}
      onSubmit={saveStockIn}
      initial={stockInInitial}
      items={drawerItems}
      categories={drawerCategories}
      locations={drawerLocations}
      vendors={vendors}
    />
  )

  if (openResource) {
    return (
      <>
        <ResourceDetail
          resource={openResource}
          categorySort={categorySort}
          locationSort={locationSort}
          onCategorySort={setCategorySort}
          onLocationSort={setLocationSort}
          onBack={() => setOpenId(null)}
          onAddStock={() => openStockIn({ mode: 'quantity', itemId: openResource.id })}
        />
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
            {resources.length} of {catalog.length} resources · sample stock until the inventory API is connected
          </p>
        </div>
        <button
          type="button"
          onClick={() => openStockIn({ mode: 'resource' })}
          className="inline-flex min-h-9 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-8"
        >
          <FiPlus className="h-3.5 w-3.5" aria-hidden />
          Add Resources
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
            <select id="inventory-category" value={category} onChange={(e) => setCategory(e.target.value)} className={fieldClass}>
              <option value="">All</option>
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-32">
            <label htmlFor="inventory-brand" className={labelClass}>
              Brand
            </label>
            <select id="inventory-brand" value={brand} onChange={(e) => setBrand(e.target.value)} className={fieldClass}>
              <option value="">All</option>
              {brands.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-36">
            <label htmlFor="inventory-location" className={labelClass}>
              Location
            </label>
            <select id="inventory-location" value={location} onChange={(e) => setLocation(e.target.value)} className={fieldClass}>
              <option value="">All</option>
              {locations.map((name) => (
                <option key={name} value={name}>
                  {name}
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
          <div className="w-full sm:w-32">
            <label htmlFor="inventory-category-sort" className={labelClass}>
              Sort by category
            </label>
            <select
              id="inventory-category-sort"
              value={categorySort}
              onChange={(e) => setCategorySort(e.target.value)}
              className={fieldClass}
            >
              <option value="">Default</option>
              <option value="asc">A to Z</option>
              <option value="desc">Z to A</option>
            </select>
          </div>
          <div className="w-full sm:w-32">
            <label htmlFor="inventory-location-sort" className={labelClass}>
              Sort by location
            </label>
            <select
              id="inventory-location-sort"
              value={locationSort}
              onChange={(e) => setLocationSort(e.target.value)}
              className={fieldClass}
            >
              <option value="">Default</option>
              <option value="asc">A to Z</option>
              <option value="desc">Z to A</option>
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
        </div>
      </div>

      {resources.length === 0 ? (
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
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-50 text-slate-400">
                <FiPackage className="h-4 w-4" aria-hidden />
                <span className="sr-only">No photo for {resource.name}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">{resource.name}</span>
                  <span className={`shrink-0 text-[11px] font-medium ${STATUS_CLASS[resource.status]}`}>
                    {STATUS_LABEL[resource.status]}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                  {resource.sku} · {resource.brand || '—'} · {resource.category}
                </span>
                <span className="mt-0.5 flex items-center gap-2 text-xs text-slate-700">
                  <span className="font-semibold tabular-nums text-slate-900">{resource.stock} units</span>
                  <span>
                    {resource.locations.length} {resource.locations.length === 1 ? 'venue' : 'venues'}
                  </span>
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
                    <td className="px-2 py-1">{resource.category}</td>
                    <td className="px-2 py-1">{resource.brand || '—'}</td>
                    <td className="px-2 py-1">{resource.locations.join(', ')}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{resource.stock}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {stockInDrawer}
    </div>
  )
}
