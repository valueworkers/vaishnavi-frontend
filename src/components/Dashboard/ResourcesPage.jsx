import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as XLSX from 'xlsx'
import {
  FiChevronDown,
  FiChevronRight,
  FiEdit2,
  FiImage,
  FiLoader,
  FiPackage,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
  FiUpload,
  FiX,
} from 'react-icons/fi'
import {
  createProduct,
  deleteProduct,
  getProduct,
  createProductCategory,
  listProductCategories,
  listProducts,
  updateProduct,
  uploadProductMedia,
} from '../../api/products'
import { btnGhost, btnPrimary, btnSecondary, fieldClass, labelClass, tableWrapClass } from '../../utils/ui'
import PageHeader from '../wix-ui/PageHeader'
import StatusBanner from '../wix-ui/StatusBanner'
import ConfirmDialog from '../wix-ui/ConfirmDialog'
import Modal from '../wix-ui/Modal'
import { EmptyState, ErrorState } from '../wix-ui/PageState'
import CatalogResourcesPage from './CatalogResourcesPage'
import ResourceExcelImportModal from './ResourceExcelImportModal'
import WixCatalogSyncModal from './WixCatalogSyncModal'

const EMPTY_FORM = {
  name: '',
  plainDescription: '',
  brand: '',
  categoryId: '',
  visible: true,
  price: '',
  compareAtPrice: '',
  stockQuantity: '',
  imageUrl: '',
  mediaId: '',
  hasOptions: false,
  options: [],
  variants: [],
  optionDraftName: '',
  choiceDraft: '',
}

const CATALOG_SOURCES = [
  { key: 'wix', label: 'Wix' },
  { key: 'zoho', label: 'Zoho' },
  { key: 'custom', label: 'Custom API' },
]

const WIX_LS_ORDER = 'wixResources_columnOrder'
const WIX_LS_VIS = 'wixResources_columnVisibility'

const WIX_COLUMNS = [
  { id: 'expand', label: '', locked: true },
  { id: 'product', label: 'Product' },
  { id: 'category', label: 'Category' },
  { id: 'brand', label: 'Brand' },
  { id: 'price', label: 'Price' },
  { id: 'stock', label: 'Stock' },
  { id: 'actions', label: 'Actions', locked: true },
]

const WIX_COLUMN_IDS = WIX_COLUMNS.map((c) => c.id)
const WIX_COLUMN_LABEL = Object.fromEntries(WIX_COLUMNS.map((c) => [c.id, c.label]))

function loadWixColumnOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(WIX_LS_ORDER) || '[]')
    if (!Array.isArray(raw) || !raw.length) return [...WIX_COLUMN_IDS]
    const allowed = new Set(WIX_COLUMN_IDS)
    const next = raw.filter((id) => allowed.has(id))
    for (const id of WIX_COLUMN_IDS) {
      if (!next.includes(id)) next.push(id)
    }
    const middle = next.filter((id) => id !== 'expand' && id !== 'actions')
    return ['expand', ...middle, 'actions']
  } catch {
    return [...WIX_COLUMN_IDS]
  }
}

function loadWixColumnVisibility() {
  const base = Object.fromEntries(WIX_COLUMN_IDS.map((id) => [id, true]))
  try {
    const saved = JSON.parse(localStorage.getItem(WIX_LS_VIS) || '{}')
    if (!saved || typeof saved !== 'object') return base
    for (const id of WIX_COLUMN_IDS) {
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

function reorderWixColumns(order, fromId, toId) {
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

const CATALOG_SOURCE_META = {
  wix: {
    eyebrow: 'Wix catalog',
    description: 'Create and manage Wix Stores products (Catalog V3).',
  },
  zoho: {
    eyebrow: 'Zoho catalog',
    description: 'Create and manage products from Zoho Inventory.',
  },
  custom: {
    eyebrow: 'Custom API',
    description: 'Connect and manage products from your custom catalog API.',
  },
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
  if (typeof value === 'object' && value !== null) {
    const nested = value.amount ?? value.value ?? value.price
    if (nested != null && nested !== value) return formatMoney(nested)
  }
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

function PriceCell({ price, compareAt, priceMax }) {
  const hasPrice = price != null && price !== '' && Number.isFinite(Number(price))
  const hasMax = priceMax != null && priceMax !== '' && Number.isFinite(Number(priceMax))
  const sell =
    hasPrice && hasMax && Number(priceMax) !== Number(price)
      ? `${formatMoney(price)} - ${formatMoney(priceMax)}`
      : hasPrice
        ? formatMoney(price)
        : '—'
  const hasCompare =
    compareAt != null && compareAt !== '' && Number.isFinite(Number(compareAt)) && Number(compareAt) > 0
  return (
    <div className="whitespace-nowrap">
      {hasCompare ? (
        <span className="mr-1 text-xs text-slate-400 line-through">{formatMoney(compareAt)}</span>
      ) : null}
      <span className="font-semibold text-slate-900">{sell}</span>
    </div>
  )
}

function StockPills({ visible, stockQuantity, inStock: inStockProp }) {
  const inStock =
    typeof inStockProp === 'boolean'
      ? inStockProp
      : stockQuantity == null
        ? true
        : Number(stockQuantity) > 0
  return (
    <div className="flex flex-wrap gap-1">
      <span
        className={`inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
          visible !== false ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
        }`}
      >
        {visible !== false ? 'Visible' : 'Hidden'}
      </span>
      <span
        className={`inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
          inStock ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'
        }`}
      >
        {inStock ? 'In stock' : 'Out of stock'}
      </span>
    </div>
  )
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Could not read image'))
    reader.readAsDataURL(file)
  })
}

function friendlyError(err) {
  if (err?.code === 'WIX_NOT_CONFIGURED') {
    return 'Wix is not configured. Ask an admin to set WIX_API_KEY and WIX_SITE_ID on the server.'
  }
  return err?.message || 'Something went wrong. Please try again.'
}

function productCategoryIds(product) {
  if (Array.isArray(product?.categoryIds) && product.categoryIds.length) return product.categoryIds.map(String)
  if (product?.categoryId) return [String(product.categoryId)]
  if (Array.isArray(product?.categories) && product.categories.length) {
    return product.categories.map(String)
  }
  return []
}

function preferredCategory(product, categories, allProductsId) {
  const ids = productCategoryIds(product)
  const resolved = ids.map((id) => categories.find((c) => String(c.id) === id)).filter(Boolean)
  return (
    resolved.find((c) => !c.isAllProducts && String(c.id) !== String(allProductsId || '')) ||
    resolved[0] ||
    null
  )
}

function wixExportText(product, colId, categories, allProductsId) {
  if (colId === 'product') return product?.name || '—'
  if (colId === 'category') return categoryLabel(product, categories, allProductsId)
  if (colId === 'brand') return product?.brand || '—'
  if (colId === 'price') {
    const sell =
      product?.priceMax && Number(product.priceMax) !== Number(product.price)
        ? `${formatMoney(product.price)} - ${formatMoney(product.priceMax)}`
        : formatMoney(product?.price)
    const compare =
      product?.compareAtPrice != null && Number(product.compareAtPrice) > 0
        ? `${formatMoney(product.compareAtPrice)} `
        : ''
    return `${compare}${sell}`.trim()
  }
  if (colId === 'stock') {
    const visibility = product?.visible === false ? 'Hidden' : 'Visible'
    const stock =
      typeof product?.inStock === 'boolean'
        ? product.inStock
          ? 'In stock'
          : 'Out of stock'
        : product?.stockQuantity == null
          ? 'In stock'
          : Number(product.stockQuantity) > 0
            ? 'In stock'
            : 'Out of stock'
    const qty = product?.stockQuantity != null && product.stockQuantity !== '' ? ` (${product.stockQuantity})` : ''
    return `${visibility} · ${stock}${qty}`
  }
  return '—'
}

const WIX_VARIANT_EXPORT_COLUMNS = [
  { label: 'Variant', value: (v) => (v ? variantLabel(v) : '—') },
  { label: 'SKU', value: (v) => v?.sku || '—' },
  { label: 'Variant price', value: (v) => (v ? formatMoney(v.price) : '—') },
  { label: 'Compare at', value: (v) => (v?.compareAtPrice ? formatMoney(v.compareAtPrice) : '—') },
  { label: 'Variant stock', value: (v) => (v ? variantStockText(v) : '—') },
  { label: 'Visible', value: (v) => (!v ? '—' : v.visible === false ? 'Hidden' : 'Visible') },
]

async function loadWixExportLines(products) {
  const lines = []
  for (const product of products) {
    const detail = await getProduct(product.id)
    const merged = { ...product, ...(detail || {}) }
    const variants = Array.isArray(detail?.variants) ? detail.variants : []
    if (!variants.length) lines.push({ product: merged, variant: null })
    else variants.forEach((variant) => lines.push({ product: merged, variant }))
  }
  return lines
}

function categoryLabel(product, categories, allProductsId) {
  const preferred = preferredCategory(product, categories, allProductsId)
  if (preferred) return preferred.path || preferred.name

  const ids = productCategoryIds(product)
  const named = ids.filter((id) => !/^[0-9a-f-]{20,}$/i.test(id))
  if (named.length) {
    const withoutAll = named.filter((n) => !/^all products$/i.test(n))
    return withoutAll[0] || named[0] || '—'
  }
  return '—'
}

function cartesianVariants(options, basePrice = '', baseCompare = '', baseStock = '') {
  const opts = (options || []).filter((o) => o.name && Array.isArray(o.choices) && o.choices.length)
  if (!opts.length) return []
  let combos = [[]]
  opts.forEach((opt) => {
    const next = []
    combos.forEach((prefix) => {
      opt.choices.forEach((choice) => {
        next.push([...prefix, { optionName: opt.name, choiceName: choice }])
      })
    })
    combos = next
  })
  return combos.map((choices) => ({
    choices,
    price: basePrice || '0.00',
    compareAtPrice: baseCompare || '',
    stockQuantity: baseStock !== '' ? Number(baseStock) : 0,
    sku: '',
    visible: true,
  }))
}

function variantKey(variant) {
  return (variant?.choices || []).map((c) => `${c.optionName}=${c.choiceName}`).join('|')
}

function keepVariantState(next, prev) {
  const previous = new Map((prev || []).map((row) => [variantKey(row), row]))
  return next.map((row) => {
    const old = previous.get(variantKey(row))
    if (!old) return row
    return { ...row, id: old.id, visible: old.visible !== false }
  })
}

function decodeHtmlEntities(text) {
  return String(text)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
}

function htmlToPlain(value) {
  const raw = String(value || '')
  if (!/<[a-z!/]/i.test(raw) && !/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i.test(raw)) return raw.trim()
  return decodeHtmlEntities(
    raw
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

function plainDescription(value) {
  if (value == null || value === '') return ''
  if (typeof value === 'string') return htmlToPlain(value)
  if (typeof value !== 'object') return htmlToPlain(String(value))
  const parts = []
  const walk = (node) => {
    if (node == null) return
    if (typeof node === 'string') {
      parts.push(node)
      return
    }
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    const text = node.textData?.text || node.text
    if (text) parts.push(String(text))
    if (Array.isArray(node.nodes)) node.nodes.forEach(walk)
  }
  walk(value.nodes || value)
  return decodeHtmlEntities(parts.join(' ')).replace(/\s+/g, ' ').trim()
}

function variantLabel(v) {
  return (v.choices || []).map((c) => `${c.optionName}: ${c.choiceName}`).join(' · ') || 'Default'
}

function variantStockText(v) {
  if (v.stockQuantity != null && v.stockQuantity !== '') return String(v.stockQuantity)
  if (v.inStock === true) return 'In stock'
  if (v.inStock === false) return 'Out of stock'
  return '—'
}

// shortcut: low stock is 5 or fewer until the catalog has its own threshold.
const LOW_STOCK_AT = 5

function variantStockLine(v) {
  const qty = v?.stockQuantity != null && v.stockQuantity !== '' ? Number(v.stockQuantity) : null
  if (qty != null && Number.isFinite(qty)) {
    const status = qty <= 0 ? 'Out of stock' : qty <= LOW_STOCK_AT ? 'Low stock' : 'In stock'
    return `${qty} - ${status}`
  }
  if (v?.inStock === false) return 'Out of stock'
  if (v?.inStock === true) return 'In stock'
  return '—'
}

const VARIANT_COLUMNS = [
  { id: 'variant', label: 'Variant' },
  { id: 'stock', label: 'Stock' },
  { id: 'price', label: 'Price' },
  { id: 'compareAt', label: 'Compare at' },
  { id: 'avgBuy', label: 'Average buying price' },
  { id: 'visible', label: 'Visible' },
]
const VARIANT_COLUMN_IDS = VARIANT_COLUMNS.map((c) => c.id)
const VARIANT_COLUMN_LABEL = Object.fromEntries(VARIANT_COLUMNS.map((c) => [c.id, c.label]))

function reorderVariantColumns(order, fromId, toId) {
  if (!fromId || !toId || fromId === toId) return order
  const next = order.filter((id) => id !== fromId)
  const toIdx = next.indexOf(toId)
  if (toIdx < 0) return order
  next.splice(toIdx, 0, fromId)
  return next
}

function variantCell(v, colId) {
  if (colId === 'variant') return variantLabel(v)
  if (colId === 'stock') return variantStockLine(v)
  if (colId === 'price') return formatMoney(v.price)
  if (colId === 'compareAt') return v.compareAtPrice ? formatMoney(v.compareAtPrice) : '—'
  if (colId === 'avgBuy') return v.averageBuyingPrice ? formatMoney(v.averageBuyingPrice) : '—'
  if (colId === 'visible') return v.visible === false ? 'Hidden' : 'Visible'
  return '—'
}

function WixVariantDetails({ detail }) {
  const variants = Array.isArray(detail?.variants) ? detail.variants : []
  const [columnOrder, setColumnOrder] = useState(VARIANT_COLUMN_IDS)
  const [dragColId, setDragColId] = useState(null)
  return (
    <div className="space-y-2">
      {plainDescription(detail?.description) ? (
        <p className="whitespace-pre-line text-xs text-slate-600">{plainDescription(detail.description)}</p>
      ) : null}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-left text-[11px] text-slate-700">
          <thead className="bg-slate-100 text-[11px] font-semibold uppercase text-slate-600">
            <tr>
              {columnOrder.map((colId) => (
                <th
                  key={colId}
                  scope="col"
                  draggable
                  onDragStart={(e) => {
                    setDragColId(colId)
                    e.dataTransfer.effectAllowed = 'move'
                  }}
                  onDragEnd={() => setDragColId(null)}
                  onDragOver={(e) => {
                    if (!dragColId || dragColId === colId) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    setColumnOrder((prev) => reorderVariantColumns(prev, dragColId, colId))
                    setDragColId(null)
                  }}
                  className={`cursor-grab whitespace-nowrap px-2 py-1.5 active:cursor-grabbing ${
                    dragColId === colId ? 'bg-indigo-50' : ''
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <span className="text-slate-400" aria-hidden>
                      ⋮
                    </span>
                    {VARIANT_COLUMN_LABEL[colId] || colId}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {variants.map((v, idx) => (
              <tr key={v.id || idx} className="border-t border-slate-100">
                {columnOrder.map((colId) => (
                  <td
                    key={colId}
                    className={`px-2 py-1.5 ${colId === 'variant' ? 'font-medium text-slate-900' : ''}`}
                  >
                    {variantCell(v, colId)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function ResourcesPage({ toolbarHost = null }) {
  const searchId = useId()
  const categoryFilterId = useId()

  const [catalogSource, setCatalogSource] = useState('wix')
  const [importOpen, setImportOpen] = useState(false)
  const [catalogReload, setCatalogReload] = useState(0)
  const [wixSyncOpen, setWixSyncOpen] = useState(false)
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [allProductsId, setAllProductsId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [banner, setBanner] = useState(null)
  const [q, setQ] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [filterCategoryId, setFilterCategoryId] = useState('')
  const [nextCursor, setNextCursor] = useState(null)
  const [hasNext, setHasNext] = useState(false)
  const [expandedId, setExpandedId] = useState(null)
  const [expandedDetail, setExpandedDetail] = useState(null)
  const [expandLoading, setExpandLoading] = useState(false)

  const isWix = catalogSource === 'wix'
  const sourceMeta = CATALOG_SOURCE_META[catalogSource] || CATALOG_SOURCE_META.wix

  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [formError, setFormError] = useState('')
  const [newCategoryOpen, setNewCategoryOpen] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [removeVariantIdx, setRemoveVariantIdx] = useState(null)

  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const [columnOrder, setColumnOrder] = useState(loadWixColumnOrder)
  const [columnVisibility, setColumnVisibility] = useState(loadWixColumnVisibility)
  const [showColumnChooser, setShowColumnChooser] = useState(false)
  const [dragColId, setDragColId] = useState(null)
  const chooserRef = useRef(null)
  const firstFieldRef = useRef(null)
  const fileInputRef = useRef(null)
  const [exportError, setExportError] = useState('')
  const [exporting, setExporting] = useState(false)

  const visibleColumns = useMemo(
    () =>
      columnOrder.filter(
        (id) => id === 'expand' || id === 'actions' || columnVisibility[id] !== false
      ),
    [columnOrder, columnVisibility]
  )

  const exportColumnIds = useMemo(
    () => visibleColumns.filter((id) => id !== 'expand' && id !== 'actions'),
    [visibleColumns]
  )

  const exportPdf = useCallback(async () => {
    if (!exportColumnIds.length) {
      setExportError('Keep at least one data column visible before exporting.')
      return
    }
    if (!products.length) {
      setExportError('No products to export.')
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
      const lines = await loadWixExportLines(products)
      const headers = [
        ...exportColumnIds.map((id) => `<th>${escapeHtml(WIX_COLUMN_LABEL[id] || id)}</th>`),
        ...WIX_VARIANT_EXPORT_COLUMNS.map((col) => `<th>${escapeHtml(col.label)}</th>`),
      ].join('')
      const body = lines
        .map(({ product, variant }) => {
          const cells = [
            ...exportColumnIds.map((id) => `<td>${escapeHtml(wixExportText(product, id, categories, allProductsId))}</td>`),
            ...WIX_VARIANT_EXPORT_COLUMNS.map((col) => `<td>${escapeHtml(col.value(variant))}</td>`),
          ].join('')
          return `<tr>${cells}</tr>`
        })
        .join('')
      printWindow.document.write(`
      <html>
        <head>
          <title>Wix resources</title>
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
          <h2>Wix resources</h2>
          <p>${products.length} product(s) · ${lines.length} row(s) with variants · ${exportColumnIds.length + WIX_VARIANT_EXPORT_COLUMNS.length} column(s)</p>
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
      setExportError('Could not load product variants for export.')
    } finally {
      setExporting(false)
    }
  }, [exportColumnIds, products, categories, allProductsId])

  const exportExcel = useCallback(async () => {
    if (!exportColumnIds.length) {
      setExportError('Keep at least one data column visible before exporting.')
      return
    }
    if (!products.length) {
      setExportError('No products to export.')
      return
    }
    setExportError('')
    setExporting(true)
    try {
      const lines = await loadWixExportLines(products)
      const headerRow = [
        ...exportColumnIds.map((id) => WIX_COLUMN_LABEL[id] || id),
        ...WIX_VARIANT_EXPORT_COLUMNS.map((col) => col.label),
      ]
      const dataRows = lines.map(({ product, variant }) => [
        ...exportColumnIds.map((id) => {
          const text = wixExportText(product, id, categories, allProductsId)
          return text === '—' ? '' : text
        }),
        ...WIX_VARIANT_EXPORT_COLUMNS.map((col) => {
          const text = col.value(variant)
          return text === '—' ? '' : text
        }),
      ])
      const sheet = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows])
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, 'Wix resources')
      XLSX.writeFile(workbook, 'wix-resources.xlsx')
    } catch {
      setExportError('Could not load product variants for export.')
    } finally {
      setExporting(false)
    }
  }, [exportColumnIds, products, categories, allProductsId])

  useEffect(() => {
    try {
      localStorage.setItem(WIX_LS_ORDER, JSON.stringify(columnOrder))
    } catch {
      /* ignore */
    }
  }, [columnOrder])

  useEffect(() => {
    try {
      localStorage.setItem(WIX_LS_VIS, JSON.stringify(columnVisibility))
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
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [showColumnChooser])

  const loadCategories = useCallback(async () => {
    try {
      const data = await listProductCategories()
      setCategories(Array.isArray(data?.categories) ? data.categories : [])
      setAllProductsId(data?.allProductsId || null)
    } catch {
      setCategories([])
      setAllProductsId(null)
    }
  }, [])

  const loadProducts = useCallback(
    async ({ cursor = '', append = false } = {}) => {
      if (append) setLoadingMore(true)
      else {
        setLoading(true)
        setError('')
      }
      try {
        const data = await listProducts({
          cursor,
          q,
          limit: 50,
          categoryId: filterCategoryId,
        })
        const rows = Array.isArray(data?.products) ? data.products : []
        setProducts((prev) => (append ? [...prev, ...rows] : rows))
        setNextCursor(data?.nextCursor || null)
        setHasNext(Boolean(data?.hasNext))
      } catch (err) {
        if (!append) {
          setProducts([])
          setError(friendlyError(err))
        } else {
          setBanner({ type: 'error', text: friendlyError(err) })
        }
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [q, filterCategoryId]
  )

  useEffect(() => {
    if (!isWix) {
      setCategories([])
      setAllProductsId(null)
      return
    }
    loadCategories()
  }, [isWix, loadCategories])

  useEffect(() => {
    if (!isWix) {
      setProducts([])
      setNextCursor(null)
      setHasNext(false)
      setError('')
      setLoading(false)
      return
    }
    loadProducts()
  }, [isWix, loadProducts])

  useEffect(() => {
    if (!banner) return undefined
    const t = setTimeout(() => setBanner(null), 4000)
    return () => clearTimeout(t)
  }, [banner])

  useEffect(() => {
    if (modalOpen) {
      const t = setTimeout(() => firstFieldRef.current?.focus(), 50)
      return () => clearTimeout(t)
    }
    return undefined
  }, [modalOpen])

  const onSearch = (e) => {
    e?.preventDefault?.()
    setQ(searchInput.trim())
  }

  const openCreate = () => {
    setEditingId(null)
    setForm({ ...EMPTY_FORM, categoryId: filterCategoryId || '' })
    setFormError('')
    setNewCategoryOpen(false)
    setNewCategoryName('')
    setModalOpen(true)
  }

  const openEdit = async (product) => {
    setEditingId(product.id)
    setFormError('')
    setNewCategoryOpen(false)
    setNewCategoryName('')
    setModalOpen(true)
    const listCat = preferredCategory(product, categories, allProductsId)
    setForm({
      ...EMPTY_FORM,
      name: product.name || '',
      brand: product.brand || '',
      plainDescription: plainDescription(product.description),
      categoryId: listCat?.id || filterCategoryId || '',
      visible: product.visible !== false,
      price: product.price || '',
      compareAtPrice: product.compareAtPrice || '',
      imageUrl: product.imageUrl || '',
    })
    try {
      const detail = await getProduct(product.id)
      const opts = detail.options || []
      const detailCat = preferredCategory(detail, categories, allProductsId)
      setForm({
        name: detail.name || '',
        plainDescription: plainDescription(detail.description || detail.plainDescription),
        brand: detail.brand || '',
        categoryId: detailCat?.id || listCat?.id || '',
        visible: detail.visible !== false,
        price: detail.price || '',
        compareAtPrice: detail.compareAtPrice || '',
        stockQuantity: detail.stockQuantity != null ? String(detail.stockQuantity) : '',
        imageUrl: detail.imageUrl || '',
        mediaId: '',
        hasOptions: opts.length > 0,
        options: opts,
        variants: detail.variants || [],
        optionDraftName: '',
        choiceDraft: '',
      })
    } catch (err) {
      setFormError(friendlyError(err))
    }
  }

  const toggleExpand = async (product) => {
    if (expandedId === product.id) {
      setExpandedId(null)
      setExpandedDetail(null)
      return
    }
    setExpandedId(product.id)
    setExpandLoading(true)
    setExpandedDetail(null)
    try {
      const detail = await getProduct(product.id)
      setExpandedDetail(detail)
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err) })
      setExpandedId(null)
    } finally {
      setExpandLoading(false)
    }
  }

  const onPickImage = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const okTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    if (!okTypes.includes(file.type)) {
      setFormError('Use a JPEG, PNG, WebP, or GIF image.')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      setFormError('Image must be 8MB or smaller.')
      return
    }
    setUploading(true)
    setFormError('')
    try {
      const dataUrl = await fileToDataUrl(file)
      const uploaded = await uploadProductMedia({
        fileName: file.name,
        mimeType: file.type,
        data: dataUrl,
      })
      if (!uploaded?.url && !uploaded?.mediaId) {
        throw new Error('Upload succeeded but no image URL was returned.')
      }
      setForm((prev) => ({
        ...prev,
        imageUrl: uploaded.url || prev.imageUrl,
        mediaId: uploaded.mediaId || uploaded.id || '',
      }))
    } catch (err) {
      setFormError(friendlyError(err))
    } finally {
      setUploading(false)
    }
  }

  const addOption = () => {
    const name = form.optionDraftName.trim()
    if (!name) return
    if (form.options.some((o) => o.name.toLowerCase() === name.toLowerCase())) {
      setFormError('Option name already exists.')
      return
    }
    setForm((prev) => ({
      ...prev,
      options: [...prev.options, { name, choices: [] }],
      optionDraftName: '',
    }))
    setFormError('')
  }

  const addChoice = (optIdx) => {
    const choice = form.choiceDraft.trim()
    if (!choice) return
    setForm((prev) => {
      const options = prev.options.map((o, i) => {
        if (i !== optIdx) return o
        if (o.choices.includes(choice)) return o
        return { ...o, choices: [...o.choices, choice] }
      })
      const variants = keepVariantState(
        cartesianVariants(options, prev.price, prev.compareAtPrice, prev.stockQuantity),
        prev.variants
      )
      return { ...prev, options, variants, choiceDraft: '' }
    })
  }

  const rebuildVariants = () => {
    setForm((prev) => ({
      ...prev,
      variants: keepVariantState(
        cartesianVariants(prev.options, prev.price, prev.compareAtPrice, prev.stockQuantity),
        prev.variants
      ),
    }))
  }

  const onAddCategory = async () => {
    const name = newCategoryName.trim()
    if (!name) {
      setFormError('Enter a category name.')
      return
    }
    const existing = categories.find(
      (c) => !c.isAllProducts && String(c.name || '').toLowerCase() === name.toLowerCase()
    )
    if (existing?.id) {
      setForm((p) => ({ ...p, categoryId: existing.id }))
      setNewCategoryOpen(false)
      setNewCategoryName('')
      setFormError('')
      return
    }
    setCreatingCategory(true)
    setFormError('')
    try {
      const created = await createProductCategory({ name })
      if (!created?.id) throw new Error('Could not add that category.')
      await loadCategories()
      setCategories((prev) => (prev.some((c) => String(c.id) === String(created.id)) ? prev : [...prev, created]))
      setForm((p) => ({ ...p, categoryId: created.id }))
      setNewCategoryOpen(false)
      setNewCategoryName('')
    } catch {
      setFormError('Could not add that category. Please try again.')
    } finally {
      setCreatingCategory(false)
    }
  }

  const onSave = async (e) => {
    e.preventDefault()
    const name = form.name.trim()
    if (!name) {
      setFormError('Name is required.')
      firstFieldRef.current?.focus()
      return
    }
    if (form.hasOptions && form.variants.length < 1) {
      setFormError('Keep at least one variant.')
      return
    }
    setSaving(true)
    setFormError('')
    const payload = {
      name: name.slice(0, 80),
      plainDescription: String(form.plainDescription || '').slice(0, 16000),
      brand: form.brand.trim(),
      categoryId: form.categoryId || undefined,
      visible: form.visible,
      imageUrl: form.imageUrl || undefined,
      mediaId: form.mediaId || undefined,
      price: form.hasOptions ? form.variants[0]?.price || form.price || '0.00' : form.price || '0.00',
      compareAtPrice: form.hasOptions
        ? form.variants[0]?.compareAtPrice || undefined
        : form.compareAtPrice || undefined,
      stockQuantity: form.hasOptions
        ? undefined
        : form.stockQuantity !== ''
          ? Number(form.stockQuantity)
          : undefined,
      options: form.hasOptions ? form.options : [],
      variants: form.hasOptions
        ? form.variants
        : [
            {
              id: form.variants[0]?.id,
              sku: form.variants[0]?.sku || undefined,
              price: form.price || '0.00',
              compareAtPrice: form.compareAtPrice || undefined,
              stockQuantity: form.stockQuantity !== '' ? Number(form.stockQuantity) : undefined,
            },
          ],
    }
    try {
      if (editingId) await updateProduct(editingId, payload)
      else await createProduct(payload)
      setModalOpen(false)
      setBanner({
        type: 'success',
        text: editingId ? 'Product updated.' : 'Product created.',
      })
      await loadProducts()
      if (expandedId) {
        try {
          setExpandedDetail(await getProduct(expandedId))
        } catch {
          setExpandedDetail(null)
        }
      }
    } catch (err) {
      setFormError(friendlyError(err))
    } finally {
      setSaving(false)
    }
  }

  const onConfirmDelete = async () => {
    if (!deleteTarget?.id) return
    setDeleting(true)
    try {
      await deleteProduct(deleteTarget.id)
      setDeleteTarget(null)
      setBanner({ type: 'success', text: 'Product deleted.' })
      if (expandedId === deleteTarget.id) {
        setExpandedId(null)
        setExpandedDetail(null)
      }
      await loadProducts()
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err) })
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const skeletonRows = useMemo(() => Array.from({ length: 6 }, (_, i) => i), [])

  const renderProductCell = (product, colId, cat) => {
    switch (colId) {
      case 'expand':
        return (
          <button
            type="button"
            onClick={() => toggleExpand(product)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            aria-expanded={expandedId === product.id}
            aria-label={
              expandedId === product.id ? `Collapse ${product.name}` : `Expand ${product.name}`
            }
          >
            {expandedId === product.id ? (
              <FiChevronDown className="h-4 w-4" />
            ) : (
              <FiChevronRight className="h-4 w-4" />
            )}
          </button>
        )
      case 'product':
        return (
          <div className="flex items-center gap-2">
            {product.imageUrl ? (
              <img
                src={product.imageUrl}
                alt=""
                className="h-10 w-10 shrink-0 rounded-md border border-slate-200 object-cover"
              />
            ) : (
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-[10px] text-slate-400">
                —
              </span>
            )}
            <div className="min-w-0">
              <p className="line-clamp-2 font-medium text-slate-900">{product.name || '—'}</p>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {product.variantsCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => toggleExpand(product)}
                    className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-800 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    aria-expanded={expandedId === product.id}
                  >
                    {product.variantsCount} variants
                  </button>
                ) : null}
                {product.visible === false ? (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                    Hidden
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        )
      case 'category':
        return cat !== '—' ? (
          <span
            className="inline-block max-w-full truncate rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
            title={cat}
          >
            {cat}
          </span>
        ) : (
          '—'
        )
      case 'brand':
        return product.brand || '—'
      case 'price':
        return (
          <PriceCell
            price={product.price}
            compareAt={product.compareAtPrice}
            priceMax={product.priceMax}
          />
        )
      case 'stock':
        return (
          <StockPills
            visible={product.visible}
            stockQuantity={product.stockQuantity}
            inStock={product.inStock}
          />
        )
      case 'actions':
        return (
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => openEdit(product)}
              className={btnGhost}
              aria-label={`Edit ${product.name}`}
            >
              <FiEdit2 className="h-3.5 w-3.5" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget(product)}
              className={`${btnGhost} text-rose-700 hover:bg-rose-50`}
              aria-label={`Delete ${product.name}`}
            >
              <FiTrash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        )
      default:
        return null
    }
  }

  const renderProductRow = (product) => {
    const open = expandedId === product.id
    const cat = categoryLabel(product, categories, allProductsId)
    return (
      <Fragment key={product.id}>
        <tr className="border-t border-slate-100 hover:bg-slate-50/80">
          {visibleColumns.map((colId) => (
            <td
              key={colId}
              className={`px-1.5 py-1 sm:px-2 ${
                colId === 'actions'
                  ? 'text-right'
                  : colId === 'brand'
                    ? 'max-w-[8rem] truncate text-slate-600'
                    : colId === 'category'
                      ? 'max-w-[9rem]'
                      : ''
              }`}
            >
              {renderProductCell(product, colId, cat)}
            </td>
          ))}
        </tr>
        {open && (
          <tr className="border-t border-slate-100 bg-slate-50/60">
            <td colSpan={Math.max(visibleColumns.length, 1)} className="px-3 py-3">
              {expandLoading ? (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <FiLoader className="h-3.5 w-3.5 animate-spin text-indigo-600" aria-hidden />
                  Loading variants…
                </div>
              ) : expandedDetail?.variants?.length ? (
                <WixVariantDetails detail={expandedDetail} />
              ) : (
                <p className="text-xs text-slate-500">No variant details.</p>
              )}
            </td>
          </tr>
        )}
      </Fragment>
    )
  }

  const catalogToolbar = (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <div
        role="tablist"
        aria-label="Catalog source"
        className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1"
      >
        {CATALOG_SOURCES.map((src) => {
          const active = catalogSource === src.key
          return (
            <button
              key={src.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCatalogSource(src.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                active
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {src.label}
            </button>
          )
        })}
      </div>
      <button
        type="button"
        onClick={() => setImportOpen(true)}
        className={btnSecondary}
      >
        <FiUpload className="h-3.5 w-3.5" aria-hidden />
        Import Excel
      </button>
      {catalogSource === 'custom' ? (
        <button type="button" onClick={() => setWixSyncOpen(true)} className={btnSecondary}>
          <FiRefreshCw className="h-3.5 w-3.5" aria-hidden />
          Sync from Wix
        </button>
      ) : null}
      {isWix ? (
        <>
          <button
            type="button"
            onClick={() => loadProducts()}
            disabled={loading}
            className={btnSecondary}
            aria-label="Refresh products"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden />
            Refresh
          </button>
          <button type="button" onClick={openCreate} className={btnPrimary}>
            <FiPlus className="h-3.5 w-3.5" aria-hidden />
            Add product
          </button>
        </>
      ) : null}
    </div>
  )

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {toolbarHost ? createPortal(catalogToolbar, toolbarHost) : catalogToolbar}
      <PageHeader
        eyebrow={sourceMeta.eyebrow}
        title="Resources"
        description={sourceMeta.description}
      />

      {banner ? <StatusBanner type={banner.type === 'success' ? 'success' : 'error'}>{banner.text}</StatusBanner> : null}

      {catalogSource === 'zoho' ? (
        <EmptyState
          title="Zoho catalog coming soon"
          description="Zoho product sync is not wired yet. Switch to Wix or Custom API."
          icon={<FiPackage className="h-7 w-7" aria-hidden />}
        />
      ) : null}

      {catalogSource === 'custom' ? <CatalogResourcesPage reloadToken={catalogReload} /> : null}

      {isWix ? (
      <>
      <form onSubmit={onSearch} className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor={searchId} className={labelClass}>
            Search
          </label>
          <div className="relative">
            <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" aria-hidden />
            <input
              id={searchId}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name"
              className={`${fieldClass} pl-8`}
            />
          </div>
        </div>
        <div className="w-full sm:w-52">
          <label htmlFor={categoryFilterId} className={labelClass}>
            Category
          </label>
          <select
            id={categoryFilterId}
            value={filterCategoryId}
            onChange={(e) => setFilterCategoryId(e.target.value)}
            className={fieldClass}
          >
            <option value="">All categories</option>
            {categories
              .filter((c) => !c.isAllProducts)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.path || c.name}
                </option>
              ))}
          </select>
        </div>
        <button type="submit" className={btnSecondary}>
          Search
        </button>
        <div className="relative" ref={chooserRef}>
          <button
            type="button"
            onClick={() => setShowColumnChooser((prev) => !prev)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            aria-expanded={showColumnChooser}
            aria-haspopup="dialog"
          >
            Column Chooser
          </button>
          {showColumnChooser ? (
            <div
              className="absolute right-0 top-full z-50 mt-1 max-h-72 w-56 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg sm:left-0 sm:right-auto"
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
                      <span>{WIX_COLUMN_LABEL[colId] || colId}</span>
                    </label>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={exportPdf}
          disabled={loading || exporting || products.length === 0}
          className="rounded-md border border-indigo-600 bg-indigo-600 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {exporting ? 'Preparing…' : 'Export PDF'}
        </button>
        <button
          type="button"
          onClick={exportExcel}
          disabled={loading || exporting || products.length === 0}
          className="rounded-md border border-emerald-700 bg-emerald-700 px-2.5 py-2 text-[11px] font-semibold text-white hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {exporting ? 'Preparing…' : 'Export Excel'}
        </button>
      </form>

      {exportError ? (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
          {exportError}
        </div>
      ) : null}

      {loading ? (
        <div className={`${tableWrapClass} hidden overflow-x-auto md:block`}>
          <table className="min-w-full text-left text-[11px]">
            <thead className="bg-[#fafaf9] text-[10px] font-semibold uppercase tracking-wide text-stone-500">
              <tr>
                {visibleColumns.map((colId) => (
                  <th
                    key={colId}
                    className={`px-2 py-2 ${colId === 'actions' ? 'text-right' : ''} ${
                      colId === 'expand' ? 'w-8' : ''
                    }`}
                  >
                    {colId === 'expand' ? (
                      <span className="sr-only">Expand</span>
                    ) : (
                      WIX_COLUMN_LABEL[colId] || colId
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {skeletonRows.map((i) => (
                <tr key={i} className="border-t border-stone-100">
                  <td colSpan={Math.max(visibleColumns.length, 1)} className="px-2 py-3">
                    <div className="h-8 animate-pulse rounded-md bg-stone-100" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => loadProducts()} />
      ) : products.length === 0 ? (
        <EmptyState
          title="No products"
          description="Add a Wix catalog product to use it as a resource in booking."
          actionLabel="Add product"
          onAction={openCreate}
          icon={<FiPackage className="h-7 w-7" aria-hidden />}
        />
      ) : (
        <>
          {/* Mobile cards */}
          <div className="flex flex-col gap-2 md:hidden">
            {products.map((product) => {
              const cat = categoryLabel(product, categories, allProductsId)
              return (
                <div key={product.id} className="rounded-xl border border-stone-200 bg-white p-3">
                  <div className="flex gap-3">
                    {product.imageUrl ? (
                      <img src={product.imageUrl} alt="" className="h-12 w-12 rounded-md object-cover" />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-md bg-stone-50 text-stone-400">
                        <FiImage className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-slate-900">{product.name}</p>
                      <p className="text-xs text-slate-500">{product.brand || '—'} · {cat}</p>
                      <div className="mt-1">
                        <PriceCell
                          price={product.price}
                          compareAt={product.compareAtPrice}
                          priceMax={product.priceMax}
                        />
                      </div>
                      <div className="mt-1">
                        <StockPills
                          visible={product.visible}
                          stockQuantity={product.stockQuantity}
                          inStock={product.inStock}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button type="button" className={btnGhost} onClick={() => openEdit(product)}>
                      Edit
                    </button>
                    <button type="button" className={`${btnGhost} text-rose-700`} onClick={() => setDeleteTarget(product)}>
                      Delete
                    </button>
                    <button type="button" className={btnGhost} onClick={() => toggleExpand(product)}>
                      Variants
                    </button>
                  </div>
                  {expandedId === product.id ? (
                    <div className="mt-2 border-t border-stone-100 pt-2 text-xs text-slate-600">
                      {expandLoading ? (
                        'Loading…'
                      ) : expandedDetail?.variants?.length ? (
                        <WixVariantDetails detail={expandedDetail} />
                      ) : (
                        <p>No variant details.</p>
                      )}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>

          {/* Desktop table */}
          <div
            className={`${tableWrapClass} hidden min-w-0 max-w-full overflow-x-auto md:block ${
              showColumnChooser || products.length <= 2 ? 'min-h-[12rem]' : ''
            }`}
          >
            <table className="min-w-full text-left text-[11px] text-slate-700">
              <thead className="bg-[#fafaf9] text-[10px] font-semibold uppercase tracking-wide text-stone-500">
                <tr>
                  {visibleColumns.map((colId) => {
                    const locked = colId === 'expand' || colId === 'actions'
                    return (
                      <th
                        key={colId}
                        scope="col"
                        draggable={!locked}
                        onDragStart={
                          locked
                            ? undefined
                            : (e) => {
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
                                setColumnOrder((prev) => reorderWixColumns(prev, dragColId, colId))
                                setDragColId(null)
                              }
                        }
                        className={`whitespace-nowrap px-1.5 py-1.5 sm:px-2 ${
                          colId === 'expand' ? 'w-8' : ''
                        } ${colId === 'actions' ? 'text-right' : ''} ${
                          locked ? '' : 'cursor-grab active:cursor-grabbing'
                        } ${dragColId === colId ? 'bg-indigo-50' : ''}`}
                      >
                        {colId === 'expand' ? (
                          <span className="sr-only">Expand</span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            {!locked ? (
                              <span className="text-slate-400" aria-hidden>
                                ⋮
                              </span>
                            ) : null}
                            {WIX_COLUMN_LABEL[colId] || colId}
                          </span>
                        )}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>{products.map((p) => renderProductRow(p))}</tbody>
            </table>
            {hasNext && (
              <div className="border-t border-stone-200 px-3 py-2">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => loadProducts({ cursor: nextCursor, append: true })}
                  className={btnSecondary}
                >
                  {loadingMore ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                  Load more
                </button>
              </div>
            )}
          </div>
        </>
      )}
      </>
      ) : null}

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingId ? 'Edit product' : 'Add product'}
        description="Saved to the Wix product catalog."
        size="wide"
        footer={
          <>
            <button type="button" disabled={saving} onClick={() => setModalOpen(false)} className={btnSecondary}>
              Cancel
            </button>
            <button type="submit" form="wix-product-form" disabled={saving || uploading} className={btnPrimary}>
              {saving ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create product'}
            </button>
          </>
        }
      >
        <form id="wix-product-form" onSubmit={onSave} className="space-y-3">
          {formError ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {formError}
            </div>
          ) : null}
          <div>
            <label htmlFor="res-name" className={labelClass}>
              Name *
            </label>
            <input
              id="res-name"
              ref={firstFieldRef}
              value={form.name}
              maxLength={80}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              required
              className={fieldClass}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="res-brand" className={labelClass}>
                Brand
              </label>
              <input
                id="res-brand"
                value={form.brand}
                onChange={(e) => setForm((p) => ({ ...p, brand: e.target.value }))}
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="res-cat" className={labelClass}>
                Category
              </label>
              <div className="flex gap-2">
                <select
                  id="res-cat"
                  value={form.categoryId}
                  onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value }))}
                  className={fieldClass}
                >
                  <option value="">None</option>
                  {categories
                    .filter((c) => !c.isAllProducts)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.path || c.name}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={saving || creatingCategory}
                  onClick={() => {
                    setNewCategoryOpen((open) => !open)
                    setFormError('')
                  }}
                >
                  New
                </button>
              </div>
              {newCategoryOpen ? (
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <input
                    id="res-new-cat"
                    value={newCategoryName}
                    maxLength={80}
                    placeholder="New category name"
                    aria-label="New category name"
                    disabled={creatingCategory}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        onAddCategory()
                      }
                    }}
                    className={fieldClass}
                  />
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={creatingCategory || saving}
                    onClick={onAddCategory}
                  >
                    {creatingCategory ? 'Adding…' : 'Add category'}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          <div>
            <label htmlFor="res-desc" className={labelClass}>
              Description
            </label>
            <textarea
              id="res-desc"
              rows={3}
              maxLength={16000}
              value={form.plainDescription}
              onChange={(e) => setForm((p) => ({ ...p, plainDescription: e.target.value }))}
              className={fieldClass}
            />
          </div>
          <div>
            <p className={labelClass}>Image</p>
            <div className="flex items-center gap-3">
              {form.imageUrl ? (
                <img src={form.imageUrl} alt="" className="h-14 w-14 rounded-md border border-slate-200 object-cover" />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-md border border-dashed border-slate-300 text-slate-400">
                  <FiImage className="h-5 w-5" aria-hidden />
                </div>
              )}
              <div className="flex flex-col gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="sr-only"
                  onChange={onPickImage}
                />
                <button
                  type="button"
                  disabled={uploading || saving}
                  onClick={() => fileInputRef.current?.click()}
                  className={btnSecondary}
                >
                  {uploading ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                  {uploading ? 'Uploading…' : 'Upload image'}
                </button>
                {form.imageUrl ? (
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, imageUrl: '', mediaId: '' }))}
                    className="text-left text-[11px] text-rose-600 hover:underline"
                  >
                    Remove image
                  </button>
                ) : null}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="res-visible"
              type="checkbox"
              checked={form.visible}
              onChange={(e) => setForm((p) => ({ ...p, visible: e.target.checked }))}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <label htmlFor="res-visible" className="text-xs text-slate-700">
              Visible
              <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                Checked shows this product in the Wix store. Unchecked hides it from customers.
              </span>
            </label>
          </div>
          <div className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2">
            <div>
              <p className="text-xs font-semibold text-slate-800">Has options</p>
              <p className="text-[10px] text-slate-500">Size, color, etc. — generates variants</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.hasOptions}
              onClick={() =>
                setForm((p) => ({
                  ...p,
                  hasOptions: !p.hasOptions,
                  variants: !p.hasOptions
                    ? keepVariantState(
                        cartesianVariants(p.options, p.price, p.compareAtPrice, p.stockQuantity),
                        p.variants
                      )
                    : [],
                }))
              }
              className={`relative h-6 w-11 rounded-full transition-colors ${
                form.hasOptions ? 'bg-indigo-600' : 'bg-stone-300'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  form.hasOptions ? 'translate-x-5' : ''
                }`}
              />
            </button>
          </div>

          {!form.hasOptions ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="res-price" className={labelClass}>
                  Price
                </label>
                <input
                  id="res-price"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.price}
                  onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
                  className={fieldClass}
                />
              </div>
              <div>
                <label htmlFor="res-stock" className={labelClass}>
                  Stock
                </label>
                <input
                  id="res-stock"
                  type="number"
                  min="0"
                  step="1"
                  value={form.stockQuantity}
                  onChange={(e) => setForm((p) => ({ ...p, stockQuantity: e.target.value }))}
                  className={fieldClass}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <input
                  value={form.optionDraftName}
                  onChange={(e) => setForm((p) => ({ ...p, optionDraftName: e.target.value }))}
                  placeholder="Option name (e.g. Size)"
                  className={`${fieldClass} min-w-[10rem] flex-1`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addOption()
                    }
                  }}
                />
                <button type="button" className={btnSecondary} onClick={addOption}>
                  Add
                </button>
              </div>
              {form.options.map((opt, optIdx) => (
                <div key={opt.name} className="rounded-lg border border-stone-200 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-800">{opt.name}</p>
                    <button
                      type="button"
                      className="text-[11px] text-rose-600 hover:underline"
                      onClick={() =>
                        setForm((p) => {
                          const options = p.options.filter((_, i) => i !== optIdx)
                          return {
                            ...p,
                            options,
                            variants: keepVariantState(
                              cartesianVariants(options, p.price, p.compareAtPrice, p.stockQuantity),
                              p.variants
                            ),
                          }
                        })
                      }
                    >
                      Remove
                    </button>
                  </div>
                  <div className="mb-2 flex flex-wrap gap-1">
                    {opt.choices.map((ch) => (
                      <span key={ch} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                        {ch}
                        <button
                          type="button"
                          aria-label={`Remove ${ch}`}
                          className="text-slate-400 hover:text-rose-600"
                          onClick={() =>
                            setForm((p) => {
                              const options = p.options.map((o, i) =>
                                i === optIdx ? { ...o, choices: o.choices.filter((c) => c !== ch) } : o
                              )
                              return {
                                ...p,
                                options,
                                variants: keepVariantState(
                                  cartesianVariants(options, p.price, p.compareAtPrice, p.stockQuantity),
                                  p.variants
                                ),
                              }
                            })
                          }
                        >
                          <FiX className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={form.choiceDraft}
                      onChange={(e) => setForm((p) => ({ ...p, choiceDraft: e.target.value }))}
                      placeholder="Choice · Enter / Add"
                      className={fieldClass}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          addChoice(optIdx)
                        }
                      }}
                    />
                    <button type="button" className={btnSecondary} onClick={() => addChoice(optIdx)}>
                      Add
                    </button>
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-800">Variants</p>
                <button type="button" className="text-[11px] font-semibold text-indigo-700 hover:underline" onClick={rebuildVariants}>
                  Rebuild from options
                </button>
              </div>
              <div className="space-y-2">
                {form.variants.map((v, idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-2 rounded-lg border border-stone-200 p-2 sm:grid-cols-5">
                    <p className="col-span-2 text-[11px] font-medium text-slate-800 sm:col-span-5">{variantLabel(v)}</p>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Price"
                      value={v.price ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          variants: p.variants.map((row, i) => (i === idx ? { ...row, price: e.target.value } : row)),
                        }))
                      }
                      className={fieldClass}
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Compare"
                      value={v.compareAtPrice ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          variants: p.variants.map((row, i) =>
                            i === idx ? { ...row, compareAtPrice: e.target.value } : row
                          ),
                        }))
                      }
                      className={fieldClass}
                    />
                    <input
                      type="number"
                      step="1"
                      min="0"
                      placeholder="Stock"
                      value={v.stockQuantity ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          variants: p.variants.map((row, i) =>
                            i === idx ? { ...row, stockQuantity: e.target.value === '' ? '' : Number(e.target.value) } : row
                          ),
                        }))
                      }
                      className={fieldClass}
                    />
                    <input
                      placeholder="SKU"
                      value={v.sku ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          variants: p.variants.map((row, i) => (i === idx ? { ...row, sku: e.target.value } : row)),
                        }))
                      }
                      className={fieldClass}
                    />
                    <button
                      type="button"
                      className={`${btnGhost} text-rose-700`}
                      onClick={() => {
                        if (form.variants.length <= 1) {
                          setFormError('Must keep at least one variant.')
                          return
                        }
                        setRemoveVariantIdx(idx)
                      }}
                    >
                      Remove
                    </button>
                    <label className="col-span-2 flex min-h-11 items-center gap-2 text-[11px] text-slate-700 sm:col-span-5 sm:min-h-0">
                      <input
                        type="checkbox"
                        checked={v.visible !== false}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            variants: p.variants.map((row, i) =>
                              i === idx ? { ...row, visible: e.target.checked } : row
                            ),
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      Visible
                      <span className="font-normal text-slate-500">
                        {v.visible === false ? 'Hidden from the store' : 'Shown in the store'}
                      </span>
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={onConfirmDelete}
        title="Delete product"
        message={`Delete “${deleteTarget?.name || 'this product'}” from the Wix catalog? This cannot be undone.`}
        confirmLabel="Delete"
        loading={deleting}
      />

      <ConfirmDialog
        open={removeVariantIdx != null}
        onClose={() => setRemoveVariantIdx(null)}
        onConfirm={() => {
          setForm((p) => ({
            ...p,
            variants: p.variants.filter((_, i) => i !== removeVariantIdx),
          }))
          setRemoveVariantIdx(null)
        }}
        title="Remove variant"
        message="Remove this variant from the product?"
        confirmLabel="Remove"
      />
      <ResourceExcelImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        labelledBy="resources-import-excel-title"
        onImported={async (summary) => {
          setBanner({ type: 'success', text: summary })
          setCatalogReload((n) => n + 1)
        }}
      />
      {wixSyncOpen ? (
        <WixCatalogSyncModal
          onClose={() => setWixSyncOpen(false)}
          onChanged={() => setCatalogReload((n) => n + 1)}
          onDone={(summary) => {
            setWixSyncOpen(false)
            setBanner({ type: 'success', text: summary })
          }}
        />
      ) : null}
    </div>
  )
}
