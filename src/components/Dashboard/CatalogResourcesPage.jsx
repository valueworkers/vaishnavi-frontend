import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  FiChevronDown,
  FiChevronRight,
  FiEdit2,
  FiFilter,
  FiImage,
  FiLoader,
  FiPackage,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
} from 'react-icons/fi'
import {
  buildCatalogResourceBody,
  createCatalogResource,
  createResourceVariant,
  deleteCatalogPhoto,
  deleteCatalogResource,
  deleteResourceVariant,
  friendlyCareResourcesError,
  getCatalogResource,
  listCatalogResources,
  listResourceVariants,
  replaceCatalogResource,
  setPrimaryCatalogPhoto,
  updateCatalogResource,
  updateResourceVariant,
  uploadCatalogPhoto,
  variantWriteBody,
} from '../../api/careResourcesApi'

const PHOTO_ACCEPT = 'image/jpeg,image/jpg,image/png,image/webp'
const PHOTO_MAX_BYTES = 10 * 1024 * 1024

function isAllowedPhotoFile(file) {
  if (!file) return false
  const type = String(file.type || '').toLowerCase()
  const name = String(file.name || '').toLowerCase()
  if (type.startsWith('image/') && /jpeg|jpg|png|webp/.test(type)) return true
  return /\.(jpe?g|png|webp)$/i.test(name)
}
import { btnGhost, btnPrimary, btnSecondary, fieldClass, labelClass, tableWrapClass } from '../../utils/ui'
import ConfirmDialog from '../wix-ui/ConfirmDialog'
import Modal from '../wix-ui/Modal'
import { EmptyState, ErrorState } from '../wix-ui/PageState'
import StatusBanner from '../wix-ui/StatusBanner'

const PAGE_SIZE = 20

const ACTIVE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
]
const LS_ORDER = 'catalogResources_columnOrder'
const LS_VIS = 'catalogResources_columnVisibility'
function catalogDescriptionText(value) {
  const raw = String(value || '')
  if (!raw) return ''
  return raw
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

function catalogVariantLabel(variant) {
  const ov = variant?.option_values && typeof variant.option_values === 'object' ? variant.option_values : {}
  const parts = Object.entries(ov)
    .filter(([key, val]) => val && !/^wix/i.test(key))
    .map(([key, val]) => `${key}: ${val}`)
  if (parts.length) return parts.join(' · ')
  return variant?.label || 'Default'
}

function catalogVariantStock(variant) {
  const qty = variant?.availableQuantity ?? variant?.available_quantity ?? variant?.totalQuantity ?? variant?.total_quantity
  if (qty != null && qty !== '') return String(qty)
  return '—'
}

// shortcut: low stock is 5 or fewer until the catalog has its own threshold.
function catalogVariantStockLine(variant) {
  const raw = variant?.availableQuantity ?? variant?.available_quantity ?? variant?.totalQuantity ?? variant?.total_quantity
  const qty = raw != null && raw !== '' ? Number(raw) : null
  if (qty == null || !Number.isFinite(qty)) return '—'
  const status = qty <= 0 ? 'Out of stock' : qty <= 5 ? 'Low stock' : 'In stock'
  return `${qty} - ${status}`
}

function catalogAverageBuyingPrice(variant) {
  return (
    variant?.averageBuyingPrice ??
    variant?.average_buying_price ??
    variant?.buying_price ??
    variant?.cost ??
    ''
  )
}

const CATALOG_VARIANT_COLUMNS = [
  { id: 'variant', label: 'Variant' },
  { id: 'stock', label: 'Stock' },
  { id: 'price', label: 'Price' },
  { id: 'compareAt', label: 'Compare at' },
  { id: 'avgBuy', label: 'Average buying price' },
  { id: 'visible', label: 'Visible' },
]
const CATALOG_VARIANT_COLUMN_IDS = CATALOG_VARIANT_COLUMNS.map((c) => c.id)
const CATALOG_VARIANT_COLUMN_LABEL = Object.fromEntries(CATALOG_VARIANT_COLUMNS.map((c) => [c.id, c.label]))

function reorderCatalogVariantColumns(order, fromId, toId) {
  if (!fromId || !toId || fromId === toId) return order
  const next = order.filter((id) => id !== fromId)
  const toIdx = next.indexOf(toId)
  if (toIdx < 0) return order
  next.splice(toIdx, 0, fromId)
  return next
}

let variantKeySeq = 0
const nextVariantKey = () => `v-${Date.now()}-${++variantKeySeq}`

const emptyVariantRow = () => ({
  key: nextVariantKey(),
  id: null,
  type: '',
  qtyLabel: '',
  price: '',
  compare: '',
  stock: '',
  optionExtra: {},
})

const EMPTY_FORM = {
  name: '',
  brand: '',
  category: '',
  address: '',
  description: '',
  totalQuantity: '0',
  availableQuantity: '0',
  rentPrice: '0.00',
  tags: '',
  variants: [],
}

const CATALOG_COLUMNS = [
  { id: 'expand', label: '', locked: true },
  { id: 'photo', label: 'Photo' },
  { id: 'name', label: 'Resource' },
  { id: 'category', label: 'Category' },
  { id: 'brand', label: 'Brand' },
  { id: 'address', label: 'Address' },
  { id: 'description', label: 'Description' },
  { id: 'tags', label: 'Tags' },
  { id: 'price', label: 'Price' },
  { id: 'rent_price', label: 'Rent / day' },
  { id: 'available_quantity', label: 'Available' },
  { id: 'total_quantity', label: 'Total qty' },
  { id: 'variants_count', label: 'Variants' },
  { id: 'venue_name', label: 'Venue' },
  { id: 'service_name', label: 'Service' },
  { id: 'is_active', label: 'Active' },
  { id: 'created_at', label: 'Created' },
  { id: 'updated_at', label: 'Updated' },
  { id: 'id', label: 'ID' },
  { id: 'actions', label: 'Actions', locked: true },
]

const COLUMN_IDS = CATALOG_COLUMNS.map((c) => c.id)
const COLUMN_LABEL = Object.fromEntries(CATALOG_COLUMNS.map((c) => [c.id, c.label]))
const DEFAULT_HIDDEN = new Set([
  'description',
  'rent_price',
  'venue_name',
  'service_name',
  'updated_at',
  'id',
])

function loadColumnOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_ORDER) || '[]')
    if (!Array.isArray(raw) || !raw.length) return [...COLUMN_IDS]
    const allowed = new Set(COLUMN_IDS)
    const next = raw.filter((id) => allowed.has(id))
    for (const id of COLUMN_IDS) {
      if (!next.includes(id)) next.push(id)
    }
    const withoutLocked = next.filter((id) => id !== 'expand' && id !== 'actions')
    return ['expand', ...withoutLocked, 'actions']
  } catch {
    return [...COLUMN_IDS]
  }
}

function loadColumnVisibility() {
  const base = Object.fromEntries(
    COLUMN_IDS.map((id) => [
      id,
      id === 'expand' || id === 'actions' ? true : !DEFAULT_HIDDEN.has(id),
    ])
  )
  try {
    const saved = JSON.parse(localStorage.getItem(LS_VIS) || '{}')
    if (!saved || typeof saved !== 'object') return base
    for (const id of COLUMN_IDS) {
      if (id === 'expand' || id === 'actions') {
        base[id] = true
        continue
      }
      if (typeof saved[id] === 'boolean') base[id] = saved[id]
    }
    return base
  } catch {
    return base
  }
}

function reorderColumns(order, fromId, toId) {
  if (!fromId || !toId || fromId === toId) return order
  if (fromId === 'expand' || fromId === 'actions' || toId === 'expand' || toId === 'actions') {
    return order
  }
  const middle = order.filter((id) => id !== 'expand' && id !== 'actions' && id !== fromId)
  const toIdx = middle.indexOf(toId)
  if (toIdx < 0) return order
  middle.splice(toIdx, 0, fromId)
  return ['expand', ...middle, 'actions']
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatMoney(value) {
  if (value == null || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

function formatDateTime(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return String(value)
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function photoUrl(p) {
  if (!p) return ''
  if (typeof p === 'string') return p
  return p.url || p.image_url || p.src || p.image || ''
}

function variantFromApi(v) {
  const ov = v?.option_values && typeof v.option_values === 'object' ? { ...v.option_values } : {}
  const type = ov.Type || ov.type || ''
  const qtyLabel = ov.Quantity || ov.quantity || ''
  const { Type: _t, type: _t2, Quantity: _q, quantity: _q2, ...optionExtra } = ov
  return {
    key: nextVariantKey(),
    id: v?.id ?? null,
    type: type || (v?.label ? String(v.label).split(' / ')[0] : ''),
    qtyLabel,
    price: v?.price != null ? String(v.price) : '',
    compare:
      v?.compareAtPrice != null
        ? String(v.compareAtPrice)
        : v?.compare_at_price != null
          ? String(v.compare_at_price)
          : '',
    stock: String(v?.availableQuantity ?? v?.available_quantity ?? v?.totalQuantity ?? 0),
    optionExtra,
  }
}

function cellText(row, colId) {
  if (!row) return ''
  switch (colId) {
    case 'photo':
      return row.photos?.length ? `${row.photos.length} photo(s)` : '—'
    case 'name':
      return row.name || '—'
    case 'category':
      return row.category || '—'
    case 'brand':
      return row.brand || '—'
    case 'address':
      return row.address || '—'
    case 'description':
      return row.description || '—'
    case 'tags':
      return Array.isArray(row.tags) && row.tags.length ? row.tags.join(', ') : '—'
    case 'price':
      if (row.priceMax && Number(row.priceMax) !== Number(row.price)) {
        return `${formatMoney(row.price)} - ${formatMoney(row.priceMax)}`
      }
      return formatMoney(row.price ?? row.rentPrice)
    case 'rent_price':
      return formatMoney(row.rentPrice)
    case 'available_quantity':
      return String(row.availableQuantity ?? 0)
    case 'total_quantity':
      return String(row.totalQuantity ?? 0)
    case 'variants_count':
      return String(row.variants?.length || (row.hasVariants ? 'Yes' : 0))
    case 'venue_name':
      return row.venue_name || row.venue?.name || '—'
    case 'service_name':
      return row.service_name || row.service?.name || '—'
    case 'is_active':
      return row.isActive ? 'Yes' : 'No'
    case 'created_at':
      return formatDateTime(row.created_at)
    case 'updated_at':
      return formatDateTime(row.updated_at)
    case 'id':
      return String(row.id ?? '—')
    default:
      return '—'
  }
}

const CATALOG_VARIANT_EXPORT_COLUMNS = [
  { label: 'Variant', value: (v) => (v ? catalogVariantLabel(v) : '—') },
  { label: 'SKU', value: (v) => v?.sku || '—' },
  { label: 'Variant price', value: (v) => (v ? formatMoney(v.price) : '—') },
  {
    label: 'Compare at',
    value: (v) => {
      const compare = v?.compareAtPrice ?? v?.compare_at_price
      return compare ? formatMoney(compare) : '—'
    },
  },
  { label: 'Variant stock', value: (v) => (v ? catalogVariantStock(v) : '—') },
  {
    label: 'Visible',
    value: (v) => (!v ? '—' : v.isActive === false || v.is_active === false ? 'Hidden' : 'Visible'),
  },
]

async function loadCatalogExportLines(rows) {
  const lines = []
  for (const row of rows) {
    const detail = await getCatalogResource(row.id)
    const merged = { ...row, ...(detail || {}) }
    const variants = Array.isArray(detail?.variants) && detail.variants.length
      ? detail.variants
      : Array.isArray(row.variants)
        ? row.variants
        : []
    if (!variants.length) lines.push({ row: merged, variant: null })
    else variants.forEach((variant) => lines.push({ row: merged, variant }))
  }
  return lines
}

export default function CatalogResourcesPage({ headerActions = null, reloadToken = 0 }) {
  const searchId = useId()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [banner, setBanner] = useState(null)
  const [searchInput, setSearchInput] = useState('')
  const [q, setQ] = useState('')
  const [activeFilter, setActiveFilter] = useState('all')
  const [activeFilterOpen, setActiveFilterOpen] = useState(false)
  const activeFilterRef = useRef(null)
  const [page, setPage] = useState(1)
  const [count, setCount] = useState(0)
  const [hasNext, setHasNext] = useState(false)
  const [hasPrev, setHasPrev] = useState(false)

  const [columnOrder, setColumnOrder] = useState(loadColumnOrder)
  const [columnVisibility, setColumnVisibility] = useState(loadColumnVisibility)
  const [showColumnChooser, setShowColumnChooser] = useState(false)
  const [dragColId, setDragColId] = useState(null)
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState(false)
  const chooserRef = useRef(null)

  const [expandedId, setExpandedId] = useState(null)
  const [expandedVariants, setExpandedVariants] = useState([])
  const [expandedPhotos, setExpandedPhotos] = useState([])
  const [expandedDescription, setExpandedDescription] = useState('')
  const [expandLoading, setExpandLoading] = useState(false)
  const [variantColumnOrder, setVariantColumnOrder] = useState(CATALOG_VARIANT_COLUMN_IDS)
  const [variantDragColId, setVariantDragColId] = useState(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [formLoading, setFormLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [originalVariantIds, setOriginalVariantIds] = useState([])
  const [existingPhotos, setExistingPhotos] = useState([])
  const [pendingPhotos, setPendingPhotos] = useState([])
  const [photoBusyId, setPhotoBusyId] = useState(null)
  const photoInputRef = useRef(null)

  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const clearPendingPhotos = useCallback(() => {
    setPendingPhotos((prev) => {
      prev.forEach((p) => {
        if (p?.previewUrl) URL.revokeObjectURL(p.previewUrl)
      })
      return []
    })
  }, [])

  const load = useCallback(
    async (pageNum = 1) => {
      setLoading(true)
      setError('')
      setExportError('')
      try {
        const data = await listCatalogResources({
          page: pageNum,
          pageSize: PAGE_SIZE,
          search: q,
          isActive:
            activeFilter === 'active' ? true : activeFilter === 'inactive' ? false : undefined,
        })
        setRows(data.results)
        setPage(pageNum)
        setCount(Number(data.count) || data.results.length)
        setHasNext(Boolean(data.next))
        setHasPrev(Boolean(data.previous) || pageNum > 1)
        setExpandedId(null)
        setExpandedVariants([])
        setExpandedPhotos([])
      } catch (err) {
        setRows([])
        setCount(0)
        setHasNext(false)
        setHasPrev(false)
        setError(friendlyCareResourcesError(err, 'Could not load catalog resources.'))
      } finally {
        setLoading(false)
      }
    },
    [q, activeFilter]
  )

  useEffect(() => {
    if (!activeFilterOpen) return undefined
    const onDoc = (e) => {
      if (activeFilterRef.current && !activeFilterRef.current.contains(e.target)) {
        setActiveFilterOpen(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setActiveFilterOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [activeFilterOpen])

  useEffect(() => {
    load(1)
  }, [load, reloadToken])

  useEffect(() => {
    if (!banner) return undefined
    const t = setTimeout(() => setBanner(null), 4000)
    return () => clearTimeout(t)
  }, [banner])

  useEffect(() => {
    try {
      localStorage.setItem(LS_ORDER, JSON.stringify(columnOrder))
    } catch {
      /* ignore */
    }
  }, [columnOrder])

  useEffect(() => {
    try {
      localStorage.setItem(LS_VIS, JSON.stringify(columnVisibility))
    } catch {
      /* ignore */
    }
  }, [columnVisibility])

  useEffect(() => {
    if (!showColumnChooser) return undefined
    const onDoc = (e) => {
      if (chooserRef.current && !chooserRef.current.contains(e.target)) {
        setShowColumnChooser(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setShowColumnChooser(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [showColumnChooser])

  const visibleColumns = useMemo(
    () => columnOrder.filter((id) => id === 'expand' || id === 'actions' || columnVisibility[id] !== false),
    [columnOrder, columnVisibility]
  )

  const exportColumnIds = useMemo(
    () => visibleColumns.filter((id) => id !== 'expand' && id !== 'actions'),
    [visibleColumns]
  )

  const rangeLabel = useMemo(() => {
    if (!count) return '0 of 0'
    const start = (page - 1) * PAGE_SIZE + 1
    const end = Math.min(page * PAGE_SIZE, count)
    return `${start}–${end} of ${count}`
  }, [page, count])

  const exportPdf = useCallback(async () => {
    if (!exportColumnIds.length) {
      setExportError('Keep at least one data column visible before exporting.')
      return
    }
    if (!rows.length) {
      setExportError('No resources to export on this page.')
      return
    }
    setExportError('')
    const printWindow = window.open('', '_blank', 'width=1100,height=800')
    if (!printWindow) {
      setExportError('Unable to open print window. Please allow popups.')
      return
    }
    setExporting(true)
    try {
      const lines = await loadCatalogExportLines(rows)
      const headers = [
        ...exportColumnIds.map((id) => `<th>${escapeHtml(COLUMN_LABEL[id] || id)}</th>`),
        ...CATALOG_VARIANT_EXPORT_COLUMNS.map((col) => `<th>${escapeHtml(col.label)}</th>`),
      ].join('')
      const body = lines
        .map(({ row, variant }) => {
          const cells = [
            ...exportColumnIds.map((id) => `<td>${escapeHtml(cellText(row, id))}</td>`),
            ...CATALOG_VARIANT_EXPORT_COLUMNS.map((col) => `<td>${escapeHtml(col.value(variant))}</td>`),
          ].join('')
          return `<tr>${cells}</tr>`
        })
        .join('')
      printWindow.document.write(`
      <html>
        <head>
          <title>Catalog resources</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #0f172a; }
            h2 { margin: 0 0 8px; font-size: 18px; }
            p { margin: 0 0 16px; color: #475569; font-size: 12px; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
            th { background: #f1f5f9; font-weight: 700; }
          </style>
        </head>
        <body>
          <h2>CARE catalog resources</h2>
          <p>Page ${page} · ${escapeHtml(rangeLabel)} · ${lines.length} row(s) with variants · ${exportColumnIds.length + CATALOG_VARIANT_EXPORT_COLUMNS.length} column(s)</p>
          <table>
            <thead><tr>${headers}</tr></thead>
            <tbody>${body}</tbody>
          </table>
        </body>
      </html>
    `)
      printWindow.document.close()
      printWindow.focus()
      printWindow.print()
    } catch {
      printWindow.close()
      setExportError('Could not load resource variants for export.')
    } finally {
      setExporting(false)
    }
  }, [exportColumnIds, rows, page, rangeLabel])

  const exportExcel = useCallback(async () => {
    if (!exportColumnIds.length) {
      setExportError('Keep at least one data column visible before exporting.')
      return
    }
    if (!rows.length) {
      setExportError('No resources to export on this page.')
      return
    }
    setExportError('')
    setExporting(true)
    try {
      const lines = await loadCatalogExportLines(rows)
      const headerRow = [
        ...exportColumnIds.map((id) => COLUMN_LABEL[id] || id),
        ...CATALOG_VARIANT_EXPORT_COLUMNS.map((col) => col.label),
      ]
      const dataRows = lines.map(({ row, variant }) => [
        ...exportColumnIds.map((id) => {
          const text = cellText(row, id)
          return text === '—' ? '' : text
        }),
        ...CATALOG_VARIANT_EXPORT_COLUMNS.map((col) => {
          const text = col.value(variant)
          return text === '—' ? '' : text
        }),
      ])
      const sheet = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows])
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, 'Catalog resources')
      XLSX.writeFile(workbook, `catalog-resources-p${page}.xlsx`)
    } catch {
      setExportError('Could not load resource variants for export.')
    } finally {
      setExporting(false)
    }
  }, [exportColumnIds, rows, page])

  const onSearch = (e) => {
    e.preventDefault()
    setQ(searchInput.trim())
  }

  const openCreate = () => {
    setEditingId(null)
    setOriginalVariantIds([])
    setExistingPhotos([])
    clearPendingPhotos()
    if (photoInputRef.current) photoInputRef.current.value = ''
    setForm({ ...EMPTY_FORM, variants: [] })
    setFormError('')
    setFormLoading(false)
    setModalOpen(true)
  }

  const openEdit = async (row) => {
    setFormError('')
    setEditingId(row.id)
    setFormLoading(true)
    setModalOpen(true)
    clearPendingPhotos()
    if (photoInputRef.current) photoInputRef.current.value = ''
    setExistingPhotos(Array.isArray(row.photos) ? row.photos : [])
    setForm({
      ...EMPTY_FORM,
      name: row.name || '',
      brand: row.brand || '',
      category: row.category || '',
      address: row.address || '',
      description: row.description || '',
      totalQuantity: String(row.totalQuantity ?? 0),
      availableQuantity: String(row.availableQuantity ?? 0),
      rentPrice: String(row.rentPrice ?? '0.00'),
      tags: Array.isArray(row.tags) ? row.tags.join(', ') : '',
      variants: (row.variants || []).map(variantFromApi),
    })
    try {
      const detail = await getCatalogResource(row.id)
      let variants = Array.isArray(detail.variants) ? detail.variants : []
      if (!variants.length) {
        variants = await listResourceVariants(row.id).catch(() => [])
      }
      const variantRows = variants.map(variantFromApi)
      setOriginalVariantIds(variantRows.map((v) => v.id).filter(Boolean))
      setExistingPhotos(Array.isArray(detail.photos) ? detail.photos : [])
      setForm({
        name: detail.name || row.name || '',
        brand: detail.brand || '',
        category: detail.category || '',
        address: detail.address || '',
        description: detail.description || '',
        totalQuantity: String(detail.totalQuantity ?? 0),
        availableQuantity: String(detail.availableQuantity ?? 0),
        rentPrice: String(detail.rentPrice ?? '0.00'),
        tags: Array.isArray(detail.tags) ? detail.tags.join(', ') : '',
        variants: variantRows,
      })
    } catch (err) {
      setFormError(friendlyCareResourcesError(err, 'Could not load resource details.'))
    } finally {
      setFormLoading(false)
    }
  }

  const onPickPhotos = (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return
    const next = []
    for (const file of files) {
      if (!isAllowedPhotoFile(file)) {
        setFormError('Photos must be JPG, PNG, or WebP.')
        continue
      }
      if (file.size > PHOTO_MAX_BYTES) {
        setFormError(`“${file.name}” is larger than 10 MB.`)
        continue
      }
      next.push({
        key: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      })
    }
    if (next.length) {
      setFormError('')
      setPendingPhotos((prev) => [...prev, ...next])
    }
  }

  const removePendingPhoto = (key) => {
    setPendingPhotos((prev) => {
      const target = prev.find((p) => p.key === key)
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((p) => p.key !== key)
    })
  }

  const removeExistingPhoto = async (photo) => {
    if (!photo?.id) return
    setPhotoBusyId(photo.id)
    setFormError('')
    try {
      await deleteCatalogPhoto(photo.id)
      setExistingPhotos((prev) => prev.filter((p) => String(p.id) !== String(photo.id)))
    } catch (err) {
      setFormError(friendlyCareResourcesError(err, 'Could not delete photo.'))
    } finally {
      setPhotoBusyId(null)
    }
  }

  const makePrimaryPhoto = async (photo) => {
    if (!photo?.id) return
    setPhotoBusyId(photo.id)
    setFormError('')
    try {
      await setPrimaryCatalogPhoto(photo.id)
      setExistingPhotos((prev) =>
        prev.map((p) => ({
          ...p,
          is_primary: String(p.id) === String(photo.id),
          isPrimary: String(p.id) === String(photo.id),
        }))
      )
    } catch (err) {
      setFormError(friendlyCareResourcesError(err, 'Could not set primary photo.'))
    } finally {
      setPhotoBusyId(null)
    }
  }

  const uploadPendingForResource = async (resourceId) => {
    if (!resourceId || !pendingPhotos.length) return
    const hasPrimary = existingPhotos.some((p) => p.is_primary || p.isPrimary)
    for (let i = 0; i < pendingPhotos.length; i += 1) {
      const item = pendingPhotos[i]
      await uploadCatalogPhoto({
        entityType: 'resource',
        objectId: resourceId,
        image: item.file,
        isPrimary: !hasPrimary && i === 0,
      })
    }
  }

  const updateVariantRow = (key, patch) => {
    setForm((prev) => ({
      ...prev,
      variants: prev.variants.map((v) => (v.key === key ? { ...v, ...patch } : v)),
    }))
  }

  const addVariantRow = () => {
    setForm((prev) => ({ ...prev, variants: [...prev.variants, emptyVariantRow()] }))
  }

  const removeVariantRow = (key) => {
    setForm((prev) => ({ ...prev, variants: prev.variants.filter((v) => v.key !== key) }))
  }

  const toggleExpand = async (row) => {
    if (expandedId === row.id) {
      setExpandedId(null)
      setExpandedVariants([])
      setExpandedPhotos([])
      setExpandedDescription('')
      return
    }
    setExpandedId(row.id)
    setExpandLoading(true)
    setExpandedPhotos(Array.isArray(row.photos) ? row.photos : [])
    setExpandedDescription(row.description || '')
    setExpandedVariants(Array.isArray(row.variants) ? row.variants : [])
    try {
      const detail = await getCatalogResource(row.id)
      if (Array.isArray(detail?.variants)) setExpandedVariants(detail.variants)
      if (detail?.description) setExpandedDescription(detail.description)
      if (detail?.photos?.length) setExpandedPhotos(detail.photos)
    } catch (err) {
      if (!row.variants?.length) {
        setExpandedVariants([])
        setBanner({ type: 'error', text: friendlyCareResourcesError(err, 'Could not load variants.') })
      }
    } finally {
      setExpandLoading(false)
    }
  }

  const onSave = async (e) => {
    e?.preventDefault?.()
    if (!form.name.trim()) {
      setFormError('Name is required.')
      return
    }
    for (const v of form.variants) {
      if (!String(v.type || '').trim() && v.price === '' && !v.id) continue
      if (v.price === '' || v.price == null) {
        setFormError('Each variant needs a price (or remove empty rows).')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      const tags = String(form.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
      const variantPayload = form.variants
        .filter((v) => String(v.type || '').trim() || v.price !== '' || v.id)
        .map((v) => ({
          ...(v.id ? { id: v.id } : {}),
          type: v.type,
          qtyLabel: v.qtyLabel,
          option_values: {
            ...(v.optionExtra && typeof v.optionExtra === 'object' ? v.optionExtra : {}),
            Type: String(v.type || '').trim() || 'Default',
            Quantity: String(v.qtyLabel || '').trim() || '1',
          },
          price: v.price,
          compareAtPrice: v.compare,
          totalQuantity: Number(v.stock) || 0,
          availableQuantity: Number(v.stock) || 0,
          isActive: true,
        }))

      const body = buildCatalogResourceBody({
        name: form.name,
        brand: form.brand,
        category: form.category,
        address: form.address,
        description: form.description,
        totalQuantity: form.totalQuantity,
        availableQuantity: form.availableQuantity,
        rentPrice: form.rentPrice,
        tags,
        variants: variantPayload,
      })

      let savedId = editingId
      if (editingId) {
        try {
          await replaceCatalogResource(editingId, body)
        } catch {
          const { variants: _ignored, ...patchBody } = body
          await updateCatalogResource(editingId, patchBody)
          const keptIds = new Set(variantPayload.filter((v) => v.id).map((v) => String(v.id)))
          for (const id of originalVariantIds) {
            if (!keptIds.has(String(id))) {
              await deleteResourceVariant(editingId, id).catch(() => {})
            }
          }
          for (const v of variantPayload) {
            const write = variantWriteBody(v)
            if (v.id) await updateResourceVariant(editingId, v.id, write)
            else await createResourceVariant(editingId, write)
          }
        }
      } else {
        const created = await createCatalogResource(body)
        savedId = created?.id
      }

      if (pendingPhotos.length) {
        if (!savedId) throw new Error('Resource saved but missing id for photo upload.')
        await uploadPendingForResource(savedId)
      }

      setBanner({
        type: 'success',
        text: editingId
          ? pendingPhotos.length
            ? 'Resource and photos updated.'
            : 'Resource updated.'
          : pendingPhotos.length
            ? 'Resource created with photos.'
            : 'Resource created.',
      })
      clearPendingPhotos()
      setExistingPhotos([])
      if (photoInputRef.current) photoInputRef.current.value = ''
      setModalOpen(false)
      await load(page)
    } catch (err) {
      setFormError(friendlyCareResourcesError(err, 'Could not save resource.'))
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async () => {
    if (!deleteTarget?.id) return
    setDeleting(true)
    try {
      await deleteCatalogResource(deleteTarget.id)
      setDeleteTarget(null)
      setBanner({ type: 'success', text: 'Resource deleted.' })
      await load(page)
    } catch (err) {
      setBanner({ type: 'error', text: friendlyCareResourcesError(err, 'Could not delete resource.') })
    } finally {
      setDeleting(false)
    }
  }

  const renderCell = (row, colId) => {
    if (colId === 'expand') {
      const open = expandedId === row.id
      return (
        <button
          type="button"
          onClick={() => toggleExpand(row)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          aria-expanded={open}
          aria-label={open ? 'Collapse variants and photos' : 'Expand variants and photos'}
        >
          {open ? <FiChevronDown className="h-3.5 w-3.5" /> : <FiChevronRight className="h-3.5 w-3.5" />}
        </button>
      )
    }
    if (colId === 'actions') {
      return (
        <div className="flex flex-wrap items-center justify-end gap-1">
          <button type="button" className={btnGhost} onClick={() => openEdit(row)}>
            <FiEdit2 className="h-3.5 w-3.5" aria-hidden />
            Edit
          </button>
          <button
            type="button"
            className={`${btnGhost} text-rose-700`}
            onClick={() => setDeleteTarget(row)}
          >
            <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
            Delete
          </button>
        </div>
      )
    }
    if (colId === 'photo') {
      const url = photoUrl(row.photos?.[0]) || row.imageUrl
      if (!url) {
        return <span className="text-slate-400">—</span>
      }
      return (
        <img
          src={url}
          alt=""
          className="h-9 w-9 rounded-md border border-slate-200 object-cover"
        />
      )
    }
    if (colId === 'name') {
      return (
        <div className="min-w-0">
          <p className="font-semibold text-slate-900">{row.name}</p>
          {row.hasVariants || row.variants?.length ? (
            <button
              type="button"
              onClick={() => toggleExpand(row)}
              className="mt-0.5 inline-flex items-center gap-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {row.variants?.length ? `${row.variants.length} variants` : 'variants'}
            </button>
          ) : null}
        </div>
      )
    }
    if (colId === 'tags') {
      const tags = Array.isArray(row.tags) ? row.tags : []
      if (!tags.length) return '—'
      return (
        <div className="flex max-w-[12rem] flex-wrap gap-0.5">
          {tags.slice(0, 4).map((t) => (
            <span
              key={t}
              className="inline-flex rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-700"
            >
              {t}
            </span>
          ))}
          {tags.length > 4 ? (
            <span className="text-[10px] text-slate-500">+{tags.length - 4}</span>
          ) : null}
        </div>
      )
    }
    if (colId === 'is_active') {
      return (
        <span
          className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
            row.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {row.isActive ? 'Active' : 'Inactive'}
        </span>
      )
    }
    return cellText(row, colId)
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {headerActions}

      <form
        onSubmit={onSearch}
        className="flex min-w-0 flex-col gap-2 rounded-lg border border-slate-200 bg-white p-2 sm:flex-row sm:flex-wrap sm:items-end"
      >
        <div className="min-w-0 flex-1">
          <label htmlFor={searchId} className={labelClass}>
            Search
          </label>
          <div className="relative">
            <FiSearch
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400"
              aria-hidden
            />
            <input
              id={searchId}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name, brand, category"
              className={`${fieldClass} pl-8`}
            />
          </div>
        </div>
        <button type="submit" className={btnSecondary}>
          Search
        </button>
        <button type="button" onClick={() => load(1)} disabled={loading} className={btnSecondary}>
          <FiRefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden />
          Refresh
        </button>
        <div className="relative" ref={chooserRef}>
          <button
            type="button"
            onClick={() => setShowColumnChooser((prev) => !prev)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            aria-expanded={showColumnChooser}
          >
            Column Chooser
          </button>
          {showColumnChooser ? (
            <div
              className="absolute left-0 top-full z-50 mt-1 max-h-72 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
              role="dialog"
              aria-label="Column chooser"
            >
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Columns
              </p>
              <div className="space-y-0.5">
                {columnOrder
                  .filter((id) => id !== 'expand' && id !== 'actions')
                  .map((colId) => (
                    <label
                      key={colId}
                      className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-700 hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={columnVisibility[colId] !== false}
                        onChange={() =>
                          setColumnVisibility((prev) => ({
                            ...prev,
                            [colId]: !(prev[colId] !== false),
                          }))
                        }
                      />
                      <span>{COLUMN_LABEL[colId] || colId}</span>
                    </label>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={exportPdf}
          disabled={loading || exporting || rows.length === 0}
          className="rounded-md border border-indigo-600 bg-indigo-600 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {exporting ? 'Preparing…' : 'Export PDF'}
        </button>
        <button
          type="button"
          onClick={exportExcel}
          disabled={loading || exporting || rows.length === 0}
          className="rounded-md border border-emerald-700 bg-emerald-700 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {exporting ? 'Preparing…' : 'Export Excel'}
        </button>
        <button type="button" onClick={openCreate} className={btnPrimary}>
          <FiPlus className="h-3.5 w-3.5" aria-hidden />
          Add resource
        </button>
      </form>

      {banner ? (
        <StatusBanner type={banner.type === 'success' ? 'success' : 'error'}>{banner.text}</StatusBanner>
      ) : null}

      {exportError ? (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
          {exportError}
        </div>
      ) : null}

      {loading ? (
        <div className={`${tableWrapClass} overflow-x-auto`}>
          <div className="space-y-2 p-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-md bg-stone-100" />
            ))}
          </div>
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => load(1)} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={q || activeFilter !== 'all' ? 'No matching resources' : 'No catalog resources'}
          description={
            q || activeFilter !== 'all'
              ? 'Try another search or Active filter (Active, Inactive, or All).'
              : 'Create a CARE catalog resource (with optional variants) to map to patients in Resource Booking.'
          }
          actionLabel={activeFilter !== 'all' ? 'Show all' : 'Add resource'}
          onAction={activeFilter !== 'all' ? () => setActiveFilter('all') : openCreate}
          icon={<FiPackage className="h-7 w-7" aria-hidden />}
        />
      ) : (
        <div className={`${tableWrapClass} min-w-0 max-w-full overflow-x-hidden`}>
          <div
            className={`min-w-0 max-w-full overflow-x-auto ${
              showColumnChooser || activeFilterOpen || rows.length <= 2 ? 'min-h-[12rem]' : ''
            }`}
          >
            <table className="w-full min-w-max border-collapse text-left text-[11px] text-slate-700">
              <thead className="bg-slate-100 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  {visibleColumns.map((colId) => {
                    const locked = colId === 'expand' || colId === 'actions'
                    return (
                      <th
                        key={colId}
                        draggable={!locked}
                        onDragStart={
                          locked
                            ? undefined
                            : (e) => {
                                if (e.target.closest('button')) {
                                  e.preventDefault()
                                  return
                                }
                                setDragColId(colId)
                                e.dataTransfer.effectAllowed = 'move'
                              }
                        }
                        onDragEnd={() => setDragColId(null)}
                        onDragOver={
                          locked
                            ? undefined
                            : (e) => {
                                if (!dragColId || dragColId === colId) return
                                e.preventDefault()
                                e.dataTransfer.dropEffect = 'move'
                              }
                        }
                        onDrop={
                          locked
                            ? undefined
                            : (e) => {
                                e.preventDefault()
                                setColumnOrder((prev) => reorderColumns(prev, dragColId, colId))
                                setDragColId(null)
                              }
                        }
                        className={`whitespace-nowrap px-1.5 py-1.5 text-left sm:px-2 ${
                          locked ? '' : 'cursor-grab active:cursor-grabbing'
                        } ${dragColId === colId ? 'bg-indigo-50' : ''} ${
                          colId === 'actions' ? 'text-right' : ''
                        }`}
                      >
                        {colId === 'expand' ? (
                          <span className="sr-only">Expand</span>
                        ) : colId === 'is_active' ? (
                          <span className="relative inline-flex items-center gap-1" ref={activeFilterRef}>
                            <span className="text-slate-400" aria-hidden>
                              ⋮
                            </span>
                            {COLUMN_LABEL[colId] || colId}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setActiveFilterOpen((prev) => !prev)
                              }}
                              className={`inline-flex h-5 w-5 items-center justify-center rounded hover:bg-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                                activeFilter !== 'all' ? 'text-indigo-700' : 'text-slate-500'
                              }`}
                              aria-label="Filter by active status"
                              aria-expanded={activeFilterOpen}
                              aria-haspopup="menu"
                            >
                              <FiFilter className="h-3 w-3" aria-hidden />
                            </button>
                            {activeFilterOpen ? (
                              <span
                                className="absolute left-0 top-full z-50 mt-1 min-w-[7.5rem] rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                                role="menu"
                                aria-label="Active status filter"
                              >
                                {ACTIVE_FILTERS.map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={activeFilter === opt.id}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setActiveFilter(opt.id)
                                      setActiveFilterOpen(false)
                                    }}
                                    className={`flex w-full rounded px-2 py-1 text-left text-[11px] font-medium ${
                                      activeFilter === opt.id
                                        ? 'bg-indigo-50 text-indigo-700'
                                        : 'text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            {!locked ? (
                              <span className="text-slate-400" aria-hidden>
                                ⋮
                              </span>
                            ) : null}
                            {COLUMN_LABEL[colId] || colId}
                          </span>
                        )}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const open = expandedId === row.id
                  return (
                    <Fragment key={row.id}>
                      <tr className="border-t border-slate-100 hover:bg-slate-50/80">
                        {visibleColumns.map((colId) => (
                          <td
                            key={colId}
                            className={`max-w-[16rem] px-1.5 py-1.5 align-middle sm:px-2 ${
                              colId === 'actions' ? 'text-right' : ''
                            } ${colId === 'description' ? 'truncate' : ''}`}
                            title={
                              colId === 'expand' || colId === 'actions' || colId === 'photo'
                                ? undefined
                                : cellText(row, colId)
                            }
                          >
                            {renderCell(row, colId)}
                          </td>
                        ))}
                      </tr>
                      {open ? (
                        <tr className="border-t border-slate-50 bg-slate-50/70">
                          <td colSpan={visibleColumns.length} className="px-3 py-3">
                            <div className="w-0 min-w-full">
                            {expandLoading ? (
                              <p className="inline-flex items-center gap-2 text-xs text-slate-500">
                                <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                Loading variants…
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {catalogDescriptionText(expandedDescription) ? (
                                  <p className="whitespace-pre-line text-xs text-slate-600">
                                    {catalogDescriptionText(expandedDescription)}
                                  </p>
                                ) : null}
                                {expandedVariants.length === 0 ? (
                                  <p className="text-xs text-slate-500">No variants for this resource.</p>
                                ) : (
                                  <div className="inline-block max-w-full overflow-x-auto rounded-lg border border-slate-200 bg-white align-top">
                                    <table className="w-max text-left text-[11px] text-slate-700">
                                      <thead className="bg-slate-100 text-[11px] font-semibold uppercase text-slate-600">
                                        <tr>
                                          {variantColumnOrder.map((colId) => (
                                            <th
                                              key={colId}
                                              scope="col"
                                              draggable
                                              onDragStart={(e) => {
                                                setVariantDragColId(colId)
                                                e.dataTransfer.effectAllowed = 'move'
                                              }}
                                              onDragEnd={() => setVariantDragColId(null)}
                                              onDragOver={(e) => {
                                                if (!variantDragColId || variantDragColId === colId) return
                                                e.preventDefault()
                                                e.dataTransfer.dropEffect = 'move'
                                              }}
                                              onDrop={(e) => {
                                                e.preventDefault()
                                                setVariantColumnOrder((prev) =>
                                                  reorderCatalogVariantColumns(prev, variantDragColId, colId),
                                                )
                                                setVariantDragColId(null)
                                              }}
                                              className={`w-px cursor-grab whitespace-nowrap px-2 py-1.5 active:cursor-grabbing ${
                                                variantDragColId === colId ? 'bg-indigo-50' : ''
                                              }`}
                                            >
                                              <span className="inline-flex items-center gap-1">
                                                <span className="text-slate-400" aria-hidden>
                                                  ⋮
                                                </span>
                                                {CATALOG_VARIANT_COLUMN_LABEL[colId] || colId}
                                              </span>
                                            </th>
                                          ))}
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {expandedVariants.map((v, idx) => {
                                          const compare = v.compareAtPrice ?? v.compare_at_price
                                          const avgBuy = catalogAverageBuyingPrice(v)
                                          const cell = {
                                            variant: catalogVariantLabel(v),
                                            stock: catalogVariantStockLine(v),
                                            price: formatMoney(v.price),
                                            compareAt: compare ? formatMoney(compare) : '—',
                                            avgBuy: avgBuy !== '' && avgBuy != null ? formatMoney(avgBuy) : '—',
                                            visible:
                                              v.isActive === false || v.is_active === false ? 'Hidden' : 'Visible',
                                          }
                                          return (
                                            <tr key={v.id || idx} className="border-t border-slate-100">
                                              {variantColumnOrder.map((colId) => (
                                                <td
                                                  key={colId}
                                                  className={`w-px whitespace-nowrap px-2 py-1.5 ${
                                                    colId === 'variant' ? 'font-medium text-slate-900' : ''
                                                  }`}
                                                >
                                                  {cell[colId] || '—'}
                                                </td>
                                              ))}
                                            </tr>
                                          )
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                                {expandedPhotos.length ? (
                                  <div className="flex flex-wrap gap-2">
                                    {expandedPhotos.map((p, idx) => {
                                      const url = photoUrl(p)
                                      if (!url) return null
                                      return (
                                        <a
                                          key={p.id || url || idx}
                                          href={url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="block overflow-hidden rounded-md border border-slate-200 bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                                        >
                                          <img
                                            src={url}
                                            alt={p.alt || `Photo ${idx + 1}`}
                                            className="h-16 w-16 object-cover"
                                          />
                                        </a>
                                      )
                                    })}
                                  </div>
                                ) : null}
                              </div>
                            )}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-3 py-2">
            <p className="text-[10px] text-slate-500">
              Page {page} · {rangeLabel} · {PAGE_SIZE} / page
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className={btnSecondary}
                disabled={!hasPrev || loading}
                onClick={() => load(page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className={btnSecondary}
                disabled={!hasNext || loading}
                onClick={() => load(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          if (saving || photoBusyId) return
          clearPendingPhotos()
          setExistingPhotos([])
          setModalOpen(false)
        }}
        title={editingId ? 'Edit resource' : 'Add resource'}
        description="Saved to CARE Catalog Resources (with optional variants and photos)."
        size="wide"
        footer={
          <>
            <button
              type="button"
              disabled={saving || Boolean(photoBusyId)}
              onClick={() => {
                clearPendingPhotos()
                setExistingPhotos([])
                setModalOpen(false)
              }}
              className={btnSecondary}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || formLoading || Boolean(photoBusyId)}
              onClick={onSave}
              className={btnPrimary}
            >
              {saving ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {editingId ? 'Save changes' : 'Create resource'}
            </button>
          </>
        }
      >
        {formError ? (
          <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs text-rose-700">
            {formError}
          </p>
        ) : null}
        {formLoading ? (
          <p className="inline-flex items-center gap-2 text-sm text-slate-500">
            <FiLoader className="h-4 w-4 animate-spin" aria-hidden />
            Loading resource…
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={labelClass}>Name *</label>
              <input
                className={fieldClass}
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                maxLength={120}
              />
            </div>
            <div>
              <label className={labelClass}>Brand</label>
              <input
                className={fieldClass}
                value={form.brand}
                onChange={(e) => setForm((p) => ({ ...p, brand: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>Category</label>
              <input
                className={fieldClass}
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>Available qty</label>
              <input
                type="number"
                className={fieldClass}
                value={form.availableQuantity}
                onChange={(e) => setForm((p) => ({ ...p, availableQuantity: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>Total qty</label>
              <input
                type="number"
                className={fieldClass}
                value={form.totalQuantity}
                onChange={(e) => setForm((p) => ({ ...p, totalQuantity: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>Rent / day</label>
              <input
                type="number"
                className={fieldClass}
                value={form.rentPrice}
                onChange={(e) => setForm((p) => ({ ...p, rentPrice: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>Tags (comma)</label>
              <input
                className={fieldClass}
                value={form.tags}
                onChange={(e) => setForm((p) => ({ ...p, tags: e.target.value }))}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Address / warehouse</label>
              <input
                className={fieldClass}
                value={form.address}
                onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Description</label>
              <textarea
                className={`${fieldClass} min-h-20`}
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                rows={3}
              />
            </div>

            <div className="sm:col-span-2 border-t border-stone-100 pt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">Photos</p>
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className={btnSecondary}
                  disabled={saving}
                >
                  <FiImage className="h-3.5 w-3.5" aria-hidden />
                  Add photos
                </button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept={PHOTO_ACCEPT}
                  multiple
                  className="sr-only"
                  onChange={onPickPhotos}
                />
              </div>
              <p className="mb-2 text-[11px] text-slate-500">
                JPG, PNG, or WebP · max 10 MB each. New files upload after you save the resource.
              </p>
              {existingPhotos.length === 0 && pendingPhotos.length === 0 ? (
                <p className="rounded-md border border-dashed border-stone-200 px-3 py-4 text-center text-xs text-slate-500">
                  No photos yet. Add one or more images for this resource.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {existingPhotos.map((p, idx) => {
                    const url = photoUrl(p)
                    const primary = Boolean(p.is_primary || p.isPrimary)
                    const busy = photoBusyId != null && String(photoBusyId) === String(p.id)
                    return (
                      <div
                        key={p.id || url || `ex-${idx}`}
                        className="relative w-20 overflow-hidden rounded-md border border-slate-200 bg-white"
                      >
                        {url ? (
                          <img src={url} alt={p.alt || `Photo ${idx + 1}`} className="h-20 w-20 object-cover" />
                        ) : (
                          <div className="flex h-20 w-20 items-center justify-center text-[10px] text-slate-400">
                            —
                          </div>
                        )}
                        {primary ? (
                          <span className="absolute left-1 top-1 rounded bg-emerald-600 px-1 py-0.5 text-[9px] font-semibold uppercase text-white">
                            Primary
                          </span>
                        ) : null}
                        <div className="flex border-t border-slate-100">
                          {!primary && p.id ? (
                            <button
                              type="button"
                              disabled={busy || saving}
                              onClick={() => makePrimaryPhoto(p)}
                              className="flex-1 px-1 py-1 text-[9px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                            >
                              Primary
                            </button>
                          ) : null}
                          <button
                            type="button"
                            disabled={busy || saving}
                            onClick={() => removeExistingPhoto(p)}
                            className="flex-1 px-1 py-1 text-[9px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            aria-label={`Delete photo ${idx + 1}`}
                          >
                            {busy ? '…' : 'Delete'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                  {pendingPhotos.map((p, idx) => (
                    <div
                      key={p.key}
                      className="relative w-20 overflow-hidden rounded-md border border-dashed border-indigo-300 bg-indigo-50/40"
                    >
                      <img
                        src={p.previewUrl}
                        alt={p.file?.name || `New photo ${idx + 1}`}
                        className="h-20 w-20 object-cover"
                      />
                      <span className="absolute left-1 top-1 rounded bg-indigo-600 px-1 py-0.5 text-[9px] font-semibold uppercase text-white">
                        New
                      </span>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => removePendingPhoto(p.key)}
                        className="w-full border-t border-indigo-100 px-1 py-1 text-[9px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                        aria-label={`Remove new photo ${idx + 1}`}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="sm:col-span-2 border-t border-stone-100 pt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">Variants</p>
                <button type="button" onClick={addVariantRow} className={btnSecondary}>
                  <FiPlus className="h-3.5 w-3.5" aria-hidden />
                  Add variant
                </button>
              </div>
              {form.variants.length === 0 ? (
                <p className="rounded-md border border-dashed border-stone-200 px-3 py-4 text-center text-xs text-slate-500">
                  No variants yet. Add sizes/packs with their own price and stock.
                </p>
              ) : (
                <ul className="space-y-3">
                  {form.variants.map((v, idx) => (
                    <li
                      key={v.key}
                      className="rounded-lg border border-stone-200 bg-stone-50/60 p-3"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                          Variant {idx + 1}
                          {v.id ? ` · #${v.id}` : ' · new'}
                        </p>
                        <button
                          type="button"
                          onClick={() => removeVariantRow(v.key)}
                          className={`${btnGhost} text-rose-700`}
                          aria-label={`Remove variant ${idx + 1}`}
                        >
                          <FiTrash2 className="h-3.5 w-3.5" aria-hidden />
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className={labelClass}>Type</label>
                          <input
                            className={fieldClass}
                            value={v.type}
                            onChange={(e) => updateVariantRow(v.key, { type: e.target.value })}
                            placeholder="e.g. Latex - Blue"
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Pack / qty label</label>
                          <input
                            className={fieldClass}
                            value={v.qtyLabel}
                            onChange={(e) => updateVariantRow(v.key, { qtyLabel: e.target.value })}
                            placeholder="e.g. Box of 100s"
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Price *</label>
                          <input
                            type="number"
                            className={fieldClass}
                            value={v.price}
                            onChange={(e) => updateVariantRow(v.key, { price: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Compare-at</label>
                          <input
                            type="number"
                            className={fieldClass}
                            value={v.compare}
                            onChange={(e) => updateVariantRow(v.key, { compare: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Stock</label>
                          <input
                            type="number"
                            className={fieldClass}
                            value={v.stock}
                            onChange={(e) => updateVariantRow(v.key, { stock: e.target.value })}
                          />
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete resource?"
        message={
          deleteTarget
            ? `Soft-delete “${deleteTarget.name}” from the CARE catalog.`
            : ''
        }
        confirmLabel="Delete"
        loading={deleting}
        onConfirm={onDelete}
        onClose={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  )
}
