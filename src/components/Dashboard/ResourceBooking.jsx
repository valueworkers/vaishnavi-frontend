import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import axios from 'axios'
import * as XLSX from 'xlsx'
import { FiArrowLeft, FiLoader, FiPlus, FiSearch, FiTrash2, FiUpload, FiX } from 'react-icons/fi'
import { FaWhatsapp } from 'react-icons/fa'
import {
  createPatientResource,
  deletePatientResource,
  friendlyCareResourcesError,
  getMonthEndResourceInvoice,
  issueMonthEndResourceInvoice,
  voidResourceInvoice,
  addResourceInvoicePayment,
  sendResourceInvoiceWhatsApp,
  getBillingPatient,
  getResourceInvoice,
  downloadCatalogResourcesBulkImportTemplate,
  importCatalogResourcesBulk,
  listCatalogResourcesDropdown,
  listPatientResources,
  listResourceVariants,
  resolveBillingResourcePks,
} from '../../api/careResourcesApi'
import { getProduct, listProducts } from '../../api/products'
import { SITE_EMAIL, SITE_PHONE_DISPLAY } from '../../constants/siteContact'
import {
  openResourceInvoicePrint,
  RESOURCE_INVOICE_PRINT_COLUMNS,
} from '../../utils/resourceInvoicePrint'
import { buildMonthEndInvoicePdfFile } from '../../utils/resourceWhatsAppPdf'
import { btnGhost, btnPrimary, btnSecondary, fieldClass, labelClass } from '../../utils/ui'
import { CGST_SGST_RATE_OPTIONS, IGST_RATE_OPTIONS } from '../../utils/gst'
import PageHeader from '../wix-ui/PageHeader'
import StatusBanner from '../wix-ui/StatusBanner'
import ConfirmDialog from '../wix-ui/ConfirmDialog'
import Modal from '../wix-ui/Modal'
import SearchPick from '../wix-ui/SearchPick'
import InvoiceDocumentPreview from '../wix-ui/InvoiceDocumentPreview'
import { EmptyState, ErrorState, LoadingState } from '../wix-ui/PageState'

const ORG_NAME = 'Vaishnavi Medicare'

const RESOURCE_PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK', label: 'Bank' },
  { value: 'CHEQUE', label: 'Cheque' },
]

const EMPTY_PAYMENT_FORM = { amount: '', method: 'UPI', reference: '' }

function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

function monthValue(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function monthStartDate(ym) {
  return ym ? `${ym}-01` : ''
}

function plainText(value) {
  if (value == null || value === '') return ''
  if (Array.isArray(value)) return value.map(plainText).filter(Boolean).join(', ')
  if (typeof value === 'object') {
    return plainText(
      value.address || value.locality || value.name || value.label || value.title || value.full_name || ''
    )
  }
  return String(value)
}

function monthEndDate(ym) {
  const [y, m] = String(ym).split('-').map(Number)
  const last = new Date(y, m, 0)
  return last.toISOString().slice(0, 10)
}

function money(n) {
  return `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

function indianMobileDigits(value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length === 10) return digits
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1)
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  return ''
}

function pickPhone(...values) {
  for (const value of values) {
    const digits = indianMobileDigits(value)
    if (digits) return digits
  }
  return ''
}

function resolveInvoiceId(value) {
  if (value == null || value === '') return null
  if (typeof value === 'object') return value.id ?? value.invoice_id ?? value.invoice ?? null
  return value
}

function patientFullName(p) {
  if (!p) return ''
  if (p.name) return String(p.name)
  if (p.patient_name) return String(p.patient_name)
  if (p.label) return String(p.label)
  return [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(' ') || `Patient #${p.id}`
}

function normalizePatient(p) {
  if (!p) return null
  return {
    ...p,
    id: p.id,
    name: patientFullName(p),
    code: p.patient_code || p.code || p.id,
  }
}

async function fetchPatientsPage({ page = 1, pageSize = 40, search = '' } = {}) {
  const base = String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')
  const { data } = await axios.get(`${base}/api/billing/patients/`, {
    params: {
      page,
      page_size: pageSize,
      search: search || undefined,
      ordering: 'first_name',
    },
  })
  const items = (Array.isArray(data) ? data : data?.results || []).map(normalizePatient)
  return {
    items,
    next: data?.next || null,
    page,
  }
}

function monthParts(ym) {
  const [y, m] = String(ym || '').split('-')
  return { year: y, month: m ? String(Number(m)) : '' }
}

const UOM_OPTIONS = ['Pcs', 'Box', 'Pack', 'Unit', 'Day']

const MAP_SOURCES = [
  { key: 'wix', label: 'Wix' },
  { key: 'zoho', label: 'Zoho' },
  { key: 'custom', label: 'Custom API' },
]

const EMPTY_MAP = {
  date: todayISO(),
  patientId: '',
  patientName: '',
  patientCode: '',
  resourceSource: 'custom',
  resourceId: '',
  resourceName: '',
  variantId: '',
  variantLabel: '',
  qty: '1',
  rate: '',
  note: '',
  uom: 'Pcs',
  gstType: 'cgst_sgst', // cgst_sgst | igst
  gstRateValue: '0', // half for cgst_sgst, total for igst
}

const DAILY_LS_ORDER = 'resourceBooking_daily_columnOrder'
const DAILY_LS_VIS = 'resourceBooking_daily_columnVisibility'

const IMPORT_EXCEL_ACCEPT =
  '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel'

function isResourceImportExcelFile(file) {
  if (!file) return false
  const name = String(file.name || '').toLowerCase()
  const type = String(file.type || '')
  if (/\.(xlsx|xls)$/i.test(name)) return true
  return type.includes('sheet') || type.includes('excel') || type === 'application/vnd.ms-excel'
}

/** Patient-resources list columns (API fields + actions). */
const DAILY_COLUMNS = [
  { id: 'select', label: 'Select', locked: true },
  { id: 'patient_name', label: 'Patient' },
  { id: 'patient', label: 'Patient ID' },
  { id: 'date', label: 'Date' },
  { id: 'resource_name', label: 'Resource' },
  { id: 'resource_variant_label', label: 'Variant' },
  { id: 'description', label: 'Description' },
  { id: 'specification', label: 'Specification' },
  { id: 'hsn_sac', label: 'HSN/SAC' },
  { id: 'lead_time', label: 'Lead time' },
  { id: 'quantity', label: 'Qty' },
  { id: 'uom', label: 'UOM' },
  { id: 'unit_price', label: 'Unit price' },
  { id: 'discount_percent', label: 'Disc %' },
  { id: 'discount_amount', label: 'Disc amt' },
  { id: 'gst_rate', label: 'GST %' },
  { id: 'taxable_value', label: 'Taxable' },
  { id: 'cgst_amount', label: 'CGST' },
  { id: 'sgst_amount', label: 'SGST' },
  { id: 'igst_amount', label: 'IGST' },
  { id: 'amount', label: 'Amount' },
  { id: 'invoice_number', label: 'Invoice #' },
  { id: 'invoice_status', label: 'Invoice status' },
  { id: 'invoice', label: 'Invoice ID' },
  { id: 'line_type', label: 'Line type' },
  { id: 'position', label: 'Pos' },
  { id: 'id', label: 'Line ID' },
  { id: 'resource', label: 'Resource ID' },
  { id: 'resource_variant', label: 'Variant ID' },
  { id: 'actions', label: 'Actions', locked: true },
]

const DAILY_COLUMN_IDS = DAILY_COLUMNS.map((c) => c.id)
const DAILY_COLUMN_LABEL = Object.fromEntries(DAILY_COLUMNS.map((c) => [c.id, c.label]))
const DAILY_MONEY_COLS = new Set([
  'unit_price',
  'discount_amount',
  'taxable_value',
  'cgst_amount',
  'sgst_amount',
  'igst_amount',
  'amount',
])
const DAILY_DEFAULT_HIDDEN = new Set([
  'patient',
  'lead_time',
  'discount_percent',
  'discount_amount',
  'invoice',
  'line_type',
  'position',
  'id',
  'resource',
  'resource_variant',
])

function loadDailyColumnOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(DAILY_LS_ORDER) || '[]')
    if (!Array.isArray(raw) || !raw.length) return [...DAILY_COLUMN_IDS]
    const allowed = new Set(DAILY_COLUMN_IDS)
    const next = raw.filter((id) => allowed.has(id))
    for (const id of DAILY_COLUMN_IDS) {
      if (!next.includes(id)) next.push(id)
    }
    const middle = next.filter((id) => id !== 'select' && id !== 'actions')
    return ['select', ...middle, 'actions']
  } catch {
    return [...DAILY_COLUMN_IDS]
  }
}

function loadDailyColumnVisibility() {
  const base = Object.fromEntries(
    DAILY_COLUMN_IDS.map((id) => [
      id,
      id === 'actions' || id === 'select' ? true : !DAILY_DEFAULT_HIDDEN.has(id),
    ])
  )
  try {
    const saved = JSON.parse(localStorage.getItem(DAILY_LS_VIS) || '{}')
    if (!saved || typeof saved !== 'object') return base
    for (const id of DAILY_COLUMN_IDS) {
      if (id === 'actions' || id === 'select') {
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

const SUMMARY_LS_ORDER = 'resourceBooking_summary_columnOrder'
const SUMMARY_LS_VIS = 'resourceBooking_summary_columnVisibility'
const SUMMARY_DETAIL_LS_ORDER = 'resourceBooking_summaryDetail_columnOrder'
const SUMMARY_DETAIL_LS_VIS = 'resourceBooking_summaryDetail_columnVisibility'
const SUMMARY_COLUMNS = [
  { id: 'patientName', label: 'Patient' },
  { id: 'lines', label: 'Mappings' },
  { id: 'qty', label: 'Qty' },
  { id: 'amount', label: 'Amount' },
]
const SUMMARY_COLUMN_IDS = SUMMARY_COLUMNS.map((c) => c.id)
const SUMMARY_COLUMN_LABEL = Object.fromEntries(SUMMARY_COLUMNS.map((c) => [c.id, c.label]))
const SUMMARY_NUMERIC = new Set(['lines', 'qty', 'amount'])
const SUMMARY_DETAIL_COLUMNS = DAILY_COLUMNS.filter(
  (col) => col.id !== 'select' && col.id !== 'actions' && col.id !== 'patient_name' && col.id !== 'patient'
)
const SUMMARY_DETAIL_IDS = SUMMARY_DETAIL_COLUMNS.map((c) => c.id)
const SUMMARY_DETAIL_LABEL = Object.fromEntries(SUMMARY_DETAIL_COLUMNS.map((c) => [c.id, c.label]))
const SUMMARY_DETAIL_NUMERIC = new Set([
  'quantity',
  'unit_price',
  'discount_percent',
  'discount_amount',
  'gst_rate',
  'taxable_value',
  'cgst_amount',
  'sgst_amount',
  'igst_amount',
  'amount',
])

function loadStoredColumnOrder(key, ids) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(raw) || !raw.length) return [...ids]
    const allowed = new Set(ids)
    const next = raw.filter((id) => allowed.has(id))
    for (const id of ids) {
      if (!next.includes(id)) next.push(id)
    }
    return next
  } catch {
    return [...ids]
  }
}

function loadStoredColumnVisibility(key, ids, hidden = new Set()) {
  const base = Object.fromEntries(ids.map((id) => [id, !hidden.has(id)]))
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}')
    if (!saved || typeof saved !== 'object') return base
    for (const id of ids) {
      if (typeof saved[id] === 'boolean') base[id] = saved[id]
    }
    if (!ids.some((id) => base[id] !== false)) base[ids[0]] = true
    return base
  } catch {
    return base
  }
}

function reorderPlainColumns(order, fromId, toId) {
  if (!fromId || !toId || fromId === toId) return order
  const next = order.filter((id) => id !== fromId)
  const toIdx = next.indexOf(toId)
  if (toIdx < 0) return order
  next.splice(toIdx, 0, fromId)
  return next
}

function summaryListValue(row, colId) {
  if (colId === 'patientName') return row.patientName || ''
  return row[colId]
}

function summaryDetailValue(row, colId) {
  const text = dailyCellText(row, colId)
  return text === '—' ? '' : text
}

function applySummaryView(rows, { filters, sort, valueOf, numeric }) {
  const next = rows.filter((row) =>
    Object.entries(filters).every(([colId, query]) => {
      const q = String(query || '').trim().toLowerCase()
      if (!q) return true
      return String(valueOf(row, colId) ?? '')
        .toLowerCase()
        .includes(q)
    })
  )
  if (!sort.col || !sort.dir) return next
  return [...next].sort((a, b) => {
    const av = valueOf(a, sort.col)
    const bv = valueOf(b, sort.col)
    const cmp = numeric.has(sort.col)
      ? (Number(av) || 0) - (Number(bv) || 0)
      : String(av ?? '').localeCompare(String(bv ?? ''), undefined, { sensitivity: 'base' })
    return sort.dir === 'desc' ? -cmp : cmp
  })
}

function reorderDailyColumns(order, fromId, toId) {
  if (!fromId || !toId || fromId === toId) return order
  if (
    fromId === 'actions' ||
    toId === 'actions' ||
    fromId === 'select' ||
    toId === 'select'
  ) {
    return order
  }
  const data = order.filter((id) => id !== 'select' && id !== 'actions' && id !== fromId)
  const toIdx = data.indexOf(toId)
  if (toIdx < 0) return order
  data.splice(toIdx, 0, fromId)
  return ['select', ...data, 'actions']
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function dailyCellText(row, colId) {
  if (!row || colId === 'actions' || colId === 'select') return ''
  const raw = row[colId]
  if (raw == null || raw === '') return '—'
  if (DAILY_MONEY_COLS.has(colId)) {
    const n = Number(raw)
    return Number.isFinite(n) ? n.toFixed(2) : String(raw)
  }
  if (colId === 'quantity' || colId === 'discount_percent' || colId === 'gst_rate') {
    const n = Number(raw)
    return Number.isFinite(n) ? String(n) : String(raw)
  }
  return String(raw)
}

function dailyCellDisplay(row, colId) {
  if (!row || colId === 'actions' || colId === 'select') return null
  const text = dailyCellText(row, colId)
  if (DAILY_MONEY_COLS.has(colId) && text !== '—') return moneyFixed(text)
  return text
}

const INV_LS_ORDER = 'resourceBooking_invoice_columnOrder'
const INV_LS_VIS = 'resourceBooking_invoice_columnVisibility'

/** Month-end invoice line columns (from resource-invoices/month-end items). */
const INV_LINE_COLUMNS = [
  { id: 'position', label: 'Pos' },
  { id: 'date', label: 'Date' },
  { id: 'line_type', label: 'Line type' },
  { id: 'resource_name', label: 'Resource' },
  { id: 'resource_variant_label', label: 'Variant' },
  { id: 'description', label: 'Description' },
  { id: 'specification', label: 'Specification' },
  { id: 'hsn_sac', label: 'HSN/SAC' },
  { id: 'lead_time', label: 'Lead time' },
  { id: 'quantity', label: 'Qty' },
  { id: 'uom', label: 'UOM' },
  { id: 'unit_price', label: 'Unit price' },
  { id: 'discount_percent', label: 'Disc %' },
  { id: 'discount_amount', label: 'Disc amt' },
  { id: 'gst_rate', label: 'GST %' },
  { id: 'taxable_value', label: 'Taxable' },
  { id: 'cgst_amount', label: 'CGST' },
  { id: 'sgst_amount', label: 'SGST' },
  { id: 'igst_amount', label: 'IGST' },
  { id: 'amount', label: 'Amount' },
  { id: 'resource', label: 'Resource ID' },
  { id: 'resource_variant', label: 'Variant ID' },
  { id: 'id', label: 'Line ID' },
]

const INV_COLUMN_IDS = INV_LINE_COLUMNS.map((c) => c.id)
const INV_COLUMN_LABEL = Object.fromEntries(INV_LINE_COLUMNS.map((c) => [c.id, c.label]))
const INV_MONEY_COLS = new Set([
  'unit_price',
  'discount_amount',
  'taxable_value',
  'cgst_amount',
  'sgst_amount',
  'igst_amount',
  'amount',
])
const INV_DEFAULT_HIDDEN = new Set([
  'line_type',
  'lead_time',
  'discount_percent',
  'discount_amount',
  'resource',
  'resource_variant',
  'id',
])

function loadInvColumnOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(INV_LS_ORDER) || '[]')
    if (!Array.isArray(raw) || !raw.length) return [...INV_COLUMN_IDS]
    const allowed = new Set(INV_COLUMN_IDS)
    const next = raw.filter((id) => allowed.has(id))
    for (const id of INV_COLUMN_IDS) {
      if (!next.includes(id)) next.push(id)
    }
    return next
  } catch {
    return [...INV_COLUMN_IDS]
  }
}

function loadInvColumnVisibility() {
  const base = Object.fromEntries(INV_COLUMN_IDS.map((id) => [id, !INV_DEFAULT_HIDDEN.has(id)]))
  try {
    const saved = JSON.parse(localStorage.getItem(INV_LS_VIS) || '{}')
    if (!saved || typeof saved !== 'object') return base
    for (const id of INV_COLUMN_IDS) {
      if (typeof saved[id] === 'boolean') base[id] = saved[id]
    }
    return base
  } catch {
    return base
  }
}

function reorderInvColumns(order, fromId, toId) {
  if (!fromId || !toId || fromId === toId) return order
  const next = order.filter((id) => id !== fromId)
  const toIdx = next.indexOf(toId)
  if (toIdx < 0) return order
  next.splice(toIdx, 0, fromId)
  return next
}

/** Strip leaked Wix UUIDs from variant labels like "Large / 1 / a006d96c-…". */
function cleanVariantLabel(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  const parts = s
    .split(/\s*\/\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
    .filter((p) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p))
    .filter((p) => p !== '1')
  return parts.length ? parts.join(' / ') : s
}

function invCellText(row, colId) {
  if (!row) return ''
  const raw = row[colId]
  if (raw == null || raw === '') return '—'
  if (INV_MONEY_COLS.has(colId)) {
    const n = Number(raw)
    return Number.isFinite(n) ? n.toFixed(2) : String(raw)
  }
  if (colId === 'quantity' || colId === 'discount_percent' || colId === 'gst_rate') {
    const n = Number(raw)
    return Number.isFinite(n) ? String(n) : String(raw)
  }
  if (colId === 'resource_variant_label') return cleanVariantLabel(raw) || '—'
  return String(raw)
}

function invCellDisplay(row, colId) {
  const text = invCellText(row, colId)
  if (INV_MONEY_COLS.has(colId) && text !== '—') return moneyFixed(text)
  return text
}

function resourceSelectValue(r) {
  if (!r) return ''
  return `${r.source}:${r.id}`
}

function parseResourceSelectValue(value) {
  const raw = String(value || '')
  const idx = raw.indexOf(':')
  if (idx < 0) return { source: 'custom', id: raw }
  return { source: raw.slice(0, idx), id: raw.slice(idx + 1) }
}

function moneyFixed(n) {
  return `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function resourceOptionLabel(r) {
  if (!r) return ''
  const bits = [r.name]
  if (r.price !== '' && r.price != null) bits.push(money(r.price))
  if (r.variantsCount > 0 || (r.variants && r.variants.length)) bits.push('has sizes')
  return bits.join(' · ')
}

function variantChoiceLabel(v) {
  const choiceText = (v?.choices || [])
    .map((c) => (c.optionName && c.choiceName ? `${c.optionName}: ${c.choiceName}` : c.choiceName || c.optionName))
    .filter(Boolean)
    .join(' · ')
  if (choiceText) return choiceText
  const ov = v?.option_values && typeof v.option_values === 'object' && !Array.isArray(v.option_values) ? v.option_values : null
  const fromOptions = ov
    ? Object.entries(ov)
        .filter(([key, val]) => val && !/^wix/i.test(key))
        .map(([, val]) => String(val).trim())
        .filter(Boolean)
        .join(' / ')
    : ''
  if (fromOptions && fromOptions.toLowerCase() !== 'default') return fromOptions
  const named = String(v?.label || v?.name || v?.specification || '').trim()
  if (named && named.toLowerCase() !== 'default') return named
  return fromOptions || named || 'Default'
}

const tabBtn = (active) =>
  `inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
    active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
  }`

const toolbarAction =
  'inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50'

export default function ResourceBooking({ toolbarHost = null }) {
  const [tab, setTab] = useState('daily')
  const [monthEndCustom, setMonthEndCustom] = useState(false)
  const [monthEndDetailed, setMonthEndDetailed] = useState(false)
  const [customFrom, setCustomFrom] = useState(() => monthStartDate(monthValue()))
  const [customTo, setCustomTo] = useState(() => todayISO())
  const [customInvoices, setCustomInvoices] = useState([])
  const [customInvoiceCount, setCustomInvoiceCount] = useState(0)
  const [customInvoicePage, setCustomInvoicePage] = useState(1)
  const [customInvoicesLoading, setCustomInvoicesLoading] = useState(false)
  const [customInvoicesError, setCustomInvoicesError] = useState('')
  const [customSelectedId, setCustomSelectedId] = useState(null)
  const [maps, setMaps] = useState([])
  const [mapsLoading, setMapsLoading] = useState(false)
  const [resources, setResources] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [banner, setBanner] = useState(null)
  const [filterDate, setFilterDate] = useState(todayISO())
  const [dailySearch, setDailySearch] = useState('')
  const [dailySearchParam, setDailySearchParam] = useState('')
  const dailySearchRef = useRef('')
  const mapsRequestRef = useRef(0)
  const [modalOpen, setModalOpen] = useState(false)
  const [savingMap, setSavingMap] = useState(false)
  const [form, setForm] = useState(EMPTY_MAP)
  const [formError, setFormError] = useState('')
  const [variants, setVariants] = useState([])
  const [wixDetail, setWixDetail] = useState(null)
  const [variantsLoading, setVariantsLoading] = useState(false)
  const [dailyColumnOrder, setDailyColumnOrder] = useState(loadDailyColumnOrder)
  const [dailyColumnVisibility, setDailyColumnVisibility] = useState(loadDailyColumnVisibility)
  const [showDailyColumnChooser, setShowDailyColumnChooser] = useState(false)
  const [dragDailyColId, setDragDailyColId] = useState(null)
  const [summaryListOrder, setSummaryListOrder] = useState(() => loadStoredColumnOrder(SUMMARY_LS_ORDER, SUMMARY_COLUMN_IDS))
  const [summaryListVisibility, setSummaryListVisibility] = useState(() =>
    loadStoredColumnVisibility(SUMMARY_LS_VIS, SUMMARY_COLUMN_IDS)
  )
  const [summaryDetailOrder, setSummaryDetailOrder] = useState(() =>
    loadStoredColumnOrder(SUMMARY_DETAIL_LS_ORDER, SUMMARY_DETAIL_IDS)
  )
  const [summaryDetailVisibility, setSummaryDetailVisibility] = useState(() =>
    loadStoredColumnVisibility(SUMMARY_DETAIL_LS_VIS, SUMMARY_DETAIL_IDS, DAILY_DEFAULT_HIDDEN)
  )
  const [showSummaryColumnChooser, setShowSummaryColumnChooser] = useState(false)
  const [dragSummaryColId, setDragSummaryColId] = useState(null)
  const [summaryListSort, setSummaryListSort] = useState({ col: '', dir: '' })
  const [summaryDetailSort, setSummaryDetailSort] = useState({ col: '', dir: '' })
  const [summaryListFilters, setSummaryListFilters] = useState({})
  const [summaryDetailFilters, setSummaryDetailFilters] = useState({})
  const [summaryMenuCol, setSummaryMenuCol] = useState('')
  const [dailyExportError, setDailyExportError] = useState('')
  const [selectedDailyId, setSelectedDailyId] = useState(null)
  const [summaryPatientKey, setSummaryPatientKey] = useState(null)
  const [whatsAppOpen, setWhatsAppOpen] = useState(false)
  const [whatsAppSuccess, setWhatsAppSuccess] = useState('')
  const [whatsAppPhone, setWhatsAppPhone] = useState('')
  const [whatsAppInvoiceId, setWhatsAppInvoiceId] = useState(null)
  const [whatsAppError, setWhatsAppError] = useState('')
  const [whatsAppSending, setWhatsAppSending] = useState(false)
  const [whatsAppSource, setWhatsAppSource] = useState('daily')
  const [whatsAppFile, setWhatsAppFile] = useState(null)
  const [preparingInvoiceWhatsApp, setPreparingInvoiceWhatsApp] = useState(false)
  const selectedDailyIdRef = useRef(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importFile, setImportFile] = useState(null)
  const [importError, setImportError] = useState('')
  const [importInfo, setImportInfo] = useState('')
  const [importing, setImporting] = useState(false)
  const [downloadingTemplate, setDownloadingTemplate] = useState(false)
  const importFileRef = useRef(null)
  const dailyChooserRef = useRef(null)
  const summaryChooserRef = useRef(null)
  const summaryMenuRef = useRef(null)
  const [invoiceLoading, setInvoiceLoading] = useState(false)
  const [invoiceData, setInvoiceData] = useState(null)
  const [issuing, setIssuing] = useState(false)
  const [voiding, setVoiding] = useState(false)
  const [voidConfirmOpen, setVoidConfirmOpen] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [paying, setPaying] = useState(false)
  const [paymentForm, setPaymentForm] = useState(EMPTY_PAYMENT_FORM)
  const [paymentError, setPaymentError] = useState('')
  const [invColumnOrder, setInvColumnOrder] = useState(loadInvColumnOrder)
  const [invColumnVisibility, setInvColumnVisibility] = useState(loadInvColumnVisibility)
  const [showInvColumnChooser, setShowInvColumnChooser] = useState(false)
  const [dragInvColId, setDragInvColId] = useState(null)
  const [invExportError, setInvExportError] = useState('')
  const invChooserRef = useRef(null)

  const [patients, setPatients] = useState([])
  const [patientSearch, setPatientSearch] = useState('')
  const [patientNext, setPatientNext] = useState(null)
  const [patientPage, setPatientPage] = useState(1)
  const [patientsLoading, setPatientsLoading] = useState(false)

  const [invoiceMonth, setInvoiceMonth] = useState(monthValue())
  const [invoicePatient, setInvoicePatient] = useState(null)
  const [pdfOpen, setPdfOpen] = useState(false)
  const [pdfDraft, setPdfDraft] = useState({
    logoUrl: '/logoVaishnavi.png',
    logoFileName: '',
    orgName: ORG_NAME,
    email: SITE_EMAIL,
    phone: SITE_PHONE_DISPLAY,
    gstin: '',
    invoiceNumber: '',
    ref: '',
    due: '',
    notes: '',
    terms: 'Payment due on receipt.',
  })
  const logoFileInputRef = useRef(null)

  const onPdfLogoUpload = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!String(file.type || '').startsWith('image/')) {
      setInvExportError('Choose an image file (PNG, JPG, or WebP).')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setInvExportError('Logo must be under 2 MB.')
      return
    }
    setInvExportError('')
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      if (!dataUrl) {
        setInvExportError('Could not read the logo file.')
        return
      }
      setPdfDraft((d) => ({
        ...d,
        logoUrl: dataUrl,
        logoFileName: file.name || 'logo',
      }))
    }
    reader.onerror = () => setInvExportError('Could not read the logo file.')
    reader.readAsDataURL(file)
  }

  const resetPdfLogo = () => {
    setPdfDraft((d) => ({
      ...d,
      logoUrl: '/logoVaishnavi.png',
      logoFileName: '',
    }))
    if (logoFileInputRef.current) logoFileInputRef.current.value = ''
  }

  const loadMapsForDate = useCallback(async (date, search = dailySearchRef.current) => {
    if (!date) {
      setMaps([])
      return
    }
    const request = ++mapsRequestRef.current
    setMapsLoading(true)
    try {
      const data = await listPatientResources({ page: 1, pageSize: 100, date, search, ordering: '-date' })
      if (request !== mapsRequestRef.current) return
      setMaps(data.results || [])
      setSelectedDailyId(null)
      selectedDailyIdRef.current = null
      setWhatsAppFile(null)
    } catch (err) {
      if (request !== mapsRequestRef.current) return
      setMaps([])
      setSelectedDailyId(null)
      selectedDailyIdRef.current = null
      setWhatsAppFile(null)
      setBanner({ type: 'error', text: friendlyCareResourcesError(err, 'Could not load mappings.') })
    } finally {
      if (request === mapsRequestRef.current) setMapsLoading(false)
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [wix, catalog, patientPage1] = await Promise.all([
        listProducts({ limit: 250 }).catch(() => ({ products: [] })),
        listCatalogResourcesDropdown().catch(() => []),
        fetchPatientsPage({ page: 1, pageSize: 40 }).catch(() => ({ items: [], next: null, page: 1 })),
      ])
      const wixRows = (wix?.products || []).map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price || '',
        source: 'wix',
        variants: [],
        variantsCount: p.variantsCount || 0,
        hasVariants: (p.variantsCount || 0) > 0,
      }))
      const customRows = (catalog || []).map((r) => ({
        id: r.id,
        name: r.name,
        price: r.price || r.rentPrice || '',
        source: 'custom',
        variants: r.variants || [],
        variantsCount: r.variants?.length || (r.hasVariants ? 1 : 0),
        hasVariants: r.hasVariants,
      }))
      // Zoho list empty until Zoho catalog is wired
      setResources([...wixRows, ...customRows])
      setPatients(patientPage1.items || [])
      setPatientNext(patientPage1.next)
      setPatientPage(1)
    } catch (err) {
      setError(friendlyCareResourcesError(err, 'Could not load resource booking data.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    dailySearchRef.current = dailySearch.trim()
    const timer = setTimeout(() => setDailySearchParam(dailySearch.trim()), 400)
    return () => clearTimeout(timer)
  }, [dailySearch])

  useEffect(() => {
    if (tab === 'daily' || tab === 'summary') loadMapsForDate(filterDate, dailySearchParam)
  }, [tab, filterDate, dailySearchParam, loadMapsForDate])

  useEffect(() => {
    if (!banner) return undefined
    const t = setTimeout(() => setBanner(null), 4000)
    return () => clearTimeout(t)
  }, [banner])

  useEffect(() => {
    try {
      localStorage.setItem(DAILY_LS_ORDER, JSON.stringify(dailyColumnOrder))
    } catch {
      /* ignore */
    }
  }, [dailyColumnOrder])

  useEffect(() => {
    try {
      localStorage.setItem(DAILY_LS_VIS, JSON.stringify(dailyColumnVisibility))
    } catch {
      /* ignore */
    }
  }, [dailyColumnVisibility])

  useEffect(() => {
    try {
      localStorage.setItem(SUMMARY_LS_ORDER, JSON.stringify(summaryListOrder))
    } catch {
      /* ignore */
    }
  }, [summaryListOrder])

  useEffect(() => {
    try {
      localStorage.setItem(SUMMARY_LS_VIS, JSON.stringify(summaryListVisibility))
    } catch {
      /* ignore */
    }
  }, [summaryListVisibility])

  useEffect(() => {
    try {
      localStorage.setItem(SUMMARY_DETAIL_LS_ORDER, JSON.stringify(summaryDetailOrder))
    } catch {
      /* ignore */
    }
  }, [summaryDetailOrder])

  useEffect(() => {
    try {
      localStorage.setItem(SUMMARY_DETAIL_LS_VIS, JSON.stringify(summaryDetailVisibility))
    } catch {
      /* ignore */
    }
  }, [summaryDetailVisibility])

  useEffect(() => {
    if (!showDailyColumnChooser) return undefined
    const onDoc = (e) => {
      if (dailyChooserRef.current && !dailyChooserRef.current.contains(e.target)) {
        setShowDailyColumnChooser(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setShowDailyColumnChooser(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [showDailyColumnChooser])

  useEffect(() => {
    if (!showSummaryColumnChooser) return undefined
    const onDoc = (e) => {
      if (summaryChooserRef.current && !summaryChooserRef.current.contains(e.target)) {
        setShowSummaryColumnChooser(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setShowSummaryColumnChooser(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [showSummaryColumnChooser])

  useEffect(() => {
    if (!summaryMenuCol) return undefined
    const onDoc = (e) => {
      if (summaryMenuRef.current && !summaryMenuRef.current.contains(e.target)) setSummaryMenuCol('')
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setSummaryMenuCol('')
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [summaryMenuCol])

  useEffect(() => {
    try {
      localStorage.setItem(INV_LS_ORDER, JSON.stringify(invColumnOrder))
    } catch {
      /* ignore */
    }
  }, [invColumnOrder])

  useEffect(() => {
    try {
      localStorage.setItem(INV_LS_VIS, JSON.stringify(invColumnVisibility))
    } catch {
      /* ignore */
    }
  }, [invColumnVisibility])

  useEffect(() => {
    if (!showInvColumnChooser) return undefined
    const onDoc = (e) => {
      if (invChooserRef.current && !invChooserRef.current.contains(e.target)) {
        setShowInvColumnChooser(false)
      }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') setShowInvColumnChooser(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [showInvColumnChooser])

  const dailyVisibleColumns = useMemo(
    () =>
      dailyColumnOrder.filter(
        (id) => id === 'actions' || id === 'select' || dailyColumnVisibility[id] !== false
      ),
    [dailyColumnOrder, dailyColumnVisibility]
  )

  const invVisibleColumns = useMemo(
    () => invColumnOrder.filter((id) => invColumnVisibility[id] !== false),
    [invColumnOrder, invColumnVisibility]
  )

  const dailyExportColumnIds = useMemo(
    () => dailyVisibleColumns.filter((id) => id !== 'actions' && id !== 'select'),
    [dailyVisibleColumns]
  )

  const dailyRows = useMemo(
    () =>
      [...maps].sort((a, b) => {
        const byDate = String(b.date || '').localeCompare(String(a.date || ''))
        if (byDate) return byDate
        return String(b.id ?? '').localeCompare(String(a.id ?? ''))
      }),
    [maps]
  )

  const selectedDailyRow =
    selectedDailyId == null
      ? null
      : dailyRows.find((row) => String(row.id) === String(selectedDailyId)) || null

  const mappingPatientKey = (row) => String(row.patientId || row.patient || row.patientName || row.id)

  const dailySummaryRows = useMemo(() => {
    const groups = new Map()
    for (const row of dailyRows) {
      const key = mappingPatientKey(row)
      const current = groups.get(key) || {
        key,
        patientName: row.patientName || row.patient_name || 'Patient',
        lines: 0,
        qty: 0,
        amount: 0,
      }
      current.lines += 1
      current.qty += Number(row.quantity ?? row.qty) || 0
      current.amount += Number(row.amount) || 0
      groups.set(key, current)
    }
    return [...groups.values()].sort((a, b) => a.patientName.localeCompare(b.patientName))
  }, [dailyRows])

  const summaryPatientRows = useMemo(() => {
    if (!summaryPatientKey) return []
    return dailyRows.filter((row) => mappingPatientKey(row) === summaryPatientKey)
  }, [dailyRows, summaryPatientKey])

  const summaryPatient = dailySummaryRows.find((row) => row.key === summaryPatientKey) || null

  const summaryListVisible = useMemo(
    () => summaryListOrder.filter((id) => summaryListVisibility[id] !== false),
    [summaryListOrder, summaryListVisibility]
  )
  const summaryDetailVisible = useMemo(
    () => summaryDetailOrder.filter((id) => summaryDetailVisibility[id] !== false),
    [summaryDetailOrder, summaryDetailVisibility]
  )
  const visibleSummaryRows = useMemo(
    () =>
      applySummaryView(dailySummaryRows, {
        filters: summaryListFilters,
        sort: summaryListSort,
        valueOf: summaryListValue,
        numeric: SUMMARY_NUMERIC,
      }),
    [dailySummaryRows, summaryListFilters, summaryListSort]
  )
  const visibleSummaryPatientRows = useMemo(
    () =>
      applySummaryView(summaryPatientRows, {
        filters: summaryDetailFilters,
        sort: summaryDetailSort,
        valueOf: summaryDetailValue,
        numeric: SUMMARY_DETAIL_NUMERIC,
      }),
    [summaryPatientRows, summaryDetailFilters, summaryDetailSort]
  )
  const summaryListFiltersActive =
    Boolean(summaryListSort.col) ||
    Object.values(summaryListFilters).some((value) => String(value || '').trim())
  const summaryDetailFiltersActive =
    Boolean(summaryDetailSort.col) ||
    Object.values(summaryDetailFilters).some((value) => String(value || '').trim())

  useEffect(() => {
    if (!summaryPatientKey || mapsLoading) return
    if (!dailySummaryRows.some((row) => row.key === summaryPatientKey)) setSummaryPatientKey(null)
  }, [dailySummaryRows, mapsLoading, summaryPatientKey])

  const openDailyView = (nextTab) => {
    setTab(nextTab)
    setMonthEndCustom(false)
    setMonthEndDetailed(false)
    setSelectedDailyId(null)
    selectedDailyIdRef.current = null
    setSummaryPatientKey(null)
    setShowSummaryColumnChooser(false)
    setSummaryMenuCol('')
    setWhatsAppFile(null)
  }

  const openSummaryPatient = (key) => {
    setSummaryPatientKey(key)
    setSummaryMenuCol('')
    setShowSummaryColumnChooser(false)
    setDailyExportError('')
    setWhatsAppFile(null)
  }

  const closeSummaryPatient = () => {
    setSummaryPatientKey(null)
    setSummaryMenuCol('')
    setShowSummaryColumnChooser(false)
    setDailyExportError('')
    setWhatsAppFile(null)
  }

  const clearSummaryFilters = () => {
    setSummaryListFilters({})
    setSummaryDetailFilters({})
    setSummaryListSort({ col: '', dir: '' })
    setSummaryDetailSort({ col: '', dir: '' })
    setSummaryMenuCol('')
  }

  const toggleSummaryColumn = (colId, detail) => {
    const ids = detail ? SUMMARY_DETAIL_IDS : SUMMARY_COLUMN_IDS
    const setVis = detail ? setSummaryDetailVisibility : setSummaryListVisibility
    setVis((prev) => {
      const nextOn = prev[colId] === false
      if (!nextOn && ids.filter((id) => prev[id] !== false).length <= 1) return prev
      return { ...prev, [colId]: nextOn }
    })
  }

  const exportDailyPdf = useCallback(() => {
    if (!dailyExportColumnIds.length) {
      setDailyExportError('Keep at least one data column visible before exporting.')
      return
    }
    if (!dailyRows.length) {
      setDailyExportError('No mappings to export for this date.')
      return
    }
    setDailyExportError('')
    const printWindow = window.open('', '_blank', 'width=1100,height=800')
    if (!printWindow) {
      setDailyExportError('Unable to open print window. Please allow popups.')
      return
    }
    const headers = dailyExportColumnIds
      .map((id) => `<th>${escapeHtml(DAILY_COLUMN_LABEL[id] || id)}</th>`)
      .join('')
    const rowsHtml = dailyRows
      .map((row) => {
        const cells = dailyExportColumnIds
          .map((id) => `<td>${escapeHtml(dailyCellText(row, id))}</td>`)
          .join('')
        return `<tr>${cells}</tr>`
      })
      .join('')
    printWindow.document.write(`
      <html>
        <head>
          <title>Daily resource mappings</title>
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
          <h2>Daily resource mappings — ${escapeHtml(filterDate)}</h2>
          <p>${dailyRows.length} row(s) · ${dailyExportColumnIds.length} column(s)</p>
          <table>
            <thead><tr>${headers}</tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </body>
      </html>
    `)
    printWindow.document.close()
    printWindow.focus()
    printWindow.print()
  }, [dailyExportColumnIds, dailyRows, filterDate])

  const exportDailyExcel = useCallback(() => {
    if (!dailyExportColumnIds.length) {
      setDailyExportError('Keep at least one data column visible before exporting.')
      return
    }
    if (!dailyRows.length) {
      setDailyExportError('No mappings to export for this date.')
      return
    }
    setDailyExportError('')
    try {
      const headerRow = dailyExportColumnIds.map((id) => DAILY_COLUMN_LABEL[id] || id)
      const dataRows = dailyRows.map((row) =>
        dailyExportColumnIds.map((id) => {
          const text = dailyCellText(row, id)
          if (text === '—') return ''
          if (DAILY_MONEY_COLS.has(id) || id === 'quantity' || id === 'discount_percent' || id === 'gst_rate') {
            const n = Number(text)
            return Number.isFinite(n) ? n : text
          }
          return text
        })
      )
      const sheet = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows])
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, 'Daily Detailed Info')
      XLSX.writeFile(workbook, `resource-mappings-${filterDate}.xlsx`)
    } catch (e) {
      setDailyExportError(e?.message || 'Unable to export Excel file.')
    }
  }, [dailyExportColumnIds, dailyRows, filterDate])

  const openImportModal = useCallback(() => {
    setImportFile(null)
    setImportError('')
    setImportInfo('')
    if (importFileRef.current) importFileRef.current.value = ''
    setImportOpen(true)
  }, [])

  const closeImportModal = useCallback(() => {
    if (importing) return
    setImportOpen(false)
    setImportFile(null)
    setImportError('')
    setImportInfo('')
    if (importFileRef.current) importFileRef.current.value = ''
  }, [importing])

  const onImportFilePick = useCallback((e) => {
    const next = e.target.files?.[0] || null
    setImportError('')
    setImportInfo('')
    if (!next) {
      setImportFile(null)
      return
    }
    if (!isResourceImportExcelFile(next)) {
      setImportFile(null)
      setImportError('Please choose an Excel file (.xlsx or .xls).')
      e.target.value = ''
      return
    }
    setImportFile(next)
  }, [])

  const onDownloadImportTemplate = useCallback(async () => {
    setDownloadingTemplate(true)
    setImportError('')
    try {
      await downloadCatalogResourcesBulkImportTemplate()
    } catch (err) {
      setImportError(friendlyCareResourcesError(err, 'Unable to download the template. Please try again.'))
    } finally {
      setDownloadingTemplate(false)
    }
  }, [])

  const onImportExcel = useCallback(async () => {
    if (!importFile) {
      setImportError('Choose an Excel file to import.')
      return
    }
    setImporting(true)
    setImportError('')
    setImportInfo('')
    try {
      const data = await importCatalogResourcesBulk({
        file: importFile,
        importUsage: true,
        dryRun: false,
      })
      const created = data?.created ?? data?.imported ?? data?.success_count
      const failed = data?.failed ?? data?.error_count
      const summary =
        created != null || failed != null
          ? `Imported ${created ?? 0} row(s)${failed ? `, ${failed} failed` : ''}.`
          : 'Excel import completed.'
      setBanner({ type: 'success', text: summary })
      setImportOpen(false)
      setImportFile(null)
      if (importFileRef.current) importFileRef.current.value = ''
      await loadMapsForDate(filterDate)
    } catch (err) {
      setImportError(friendlyCareResourcesError(err, 'Could not import the Excel file.'))
    } finally {
      setImporting(false)
    }
  }, [importFile, filterDate, loadMapsForDate])

  const searchPatients = useCallback(async (q) => {
    setPatientSearch(q)
    setPatientsLoading(true)
    try {
      const data = await fetchPatientsPage({ page: 1, pageSize: 40, search: q })
      setPatients(data.items)
      setPatientNext(data.next)
      setPatientPage(1)
    } catch {
      /* keep */
    } finally {
      setPatientsLoading(false)
    }
  }, [])

  const loadMorePatients = useCallback(async () => {
    if (!patientNext || patientsLoading) return
    setPatientsLoading(true)
    try {
      const nextPage = patientPage + 1
      const data = await fetchPatientsPage({ page: nextPage, pageSize: 40, search: patientSearch })
      setPatients((prev) => [...prev, ...data.items])
      setPatientNext(data.next)
      setPatientPage(nextPage)
    } catch {
      /* ignore */
    } finally {
      setPatientsLoading(false)
    }
  }, [patientNext, patientsLoading, patientPage, patientSearch])

  const invoiceLines = useMemo(() => {
    if (Array.isArray(invoiceData?.items) && invoiceData.items.length) {
      return invoiceData.items.map((it, idx) => {
        const variantLabel = cleanVariantLabel(
          it.resource_variant_label || it.specification || ''
        )
        const qty = Number(it.quantity ?? it.qty) || 0
        const rate = Number(it.unit_price ?? it.rate) || 0
        const amount = Number(it.amount ?? it.total) || 0
        return {
          ...it,
          id: it.id || `line-${idx}`,
          position: it.position ?? idx + 1,
          line_type: it.line_type || 'resource',
          kind: it.line_type || 'resource',
          resource: it.resource ?? '',
          resource_name: it.resource_name || '',
          resource_variant: it.resource_variant ?? '',
          resource_variant_label: variantLabel,
          date: it.date || '',
          description: it.description || '',
          itemName: it.description || it.resource_name || it.name || 'Item',
          specification: it.specification || '',
          hsn_sac: it.hsn_sac || '9993',
          lead_time: it.lead_time || '',
          quantity: it.quantity ?? qty,
          qty,
          uom: it.uom || 'PCS',
          unit_price: rate,
          rate,
          discount_percent: Number(it.discount_percent) || 0,
          discount_amount: Number(it.discount_amount) || 0,
          gst_rate: Number(it.gst_rate) || 0,
          gstRate: Number(it.gst_rate) || 0,
          taxable_value: Number(it.taxable_value) || 0,
          cgst_amount: Number(it.cgst_amount) || 0,
          sgst_amount: Number(it.sgst_amount) || 0,
          igst_amount: Number(it.igst_amount) || 0,
          amount,
          resourceName: it.resource_name || it.description || '',
          variantLabel,
        }
      })
    }
    return []
  }, [invoiceData])

  const invoiceTotal = useMemo(() => {
    if (invoiceData?.total_amount != null) return Number(invoiceData.total_amount) || 0
    if (invoiceData?.total != null) return Number(invoiceData.total) || 0
    return invoiceLines.reduce((s, l) => s + (Number(l.amount) || 0), 0)
  }, [invoiceData, invoiceLines])

  const loadMonthEndInvoice = useCallback(async () => {
    if (!invoicePatient?.id || !invoiceMonth) {
      setInvoiceData(null)
      return
    }
    setInvoiceLoading(true)
    try {
      const { year, month } = monthParts(invoiceMonth)
      const data = await getMonthEndResourceInvoice({
        patient: invoicePatient.id,
        year,
        month,
        billingMonth: invoiceMonth,
      })
      setInvoiceData(data)
    } catch (err) {
      setInvoiceData(null)
      setBanner({
        type: 'error',
        text: friendlyCareResourcesError(err, 'No month-end resource invoice for this patient.'),
      })
    } finally {
      setInvoiceLoading(false)
    }
  }, [invoicePatient, invoiceMonth])

  const loadCustomInvoices = useCallback(async () => {
    if (!invoicePatient?.id || !customFrom || !customTo || customTo < customFrom) {
      setCustomInvoices([])
      setCustomInvoiceCount(0)
      setCustomInvoicesError('')
      return
    }
    setCustomInvoicesLoading(true)
    setCustomInvoicesError('')
    try {
      const data = await listPatientResources({
        page: customInvoicePage,
        pageSize: 20,
        patient: invoicePatient.id,
        dateGte: customFrom,
        dateLte: customTo,
      })
      setCustomInvoices(Array.isArray(data.results) ? data.results : [])
      setCustomInvoiceCount(Number(data.count) || 0)
    } catch (err) {
      setCustomInvoices([])
      setCustomInvoiceCount(0)
      setCustomInvoicesError(
        friendlyCareResourcesError(err, 'Could not load mappings for this date range.')
      )
    } finally {
      setCustomInvoicesLoading(false)
    }
  }, [invoicePatient, customFrom, customTo, customInvoicePage])

  const openCustomInvoice = useCallback(async (row) => {
    const invoiceId = typeof row?.invoice === 'object' ? row.invoice?.id : row?.invoice ?? row?.invoice_id
    if (invoiceId == null || invoiceId === '') return
    setCustomSelectedId(invoiceId)
    setInvoiceLoading(true)
    try {
      const data = await getResourceInvoice(invoiceId)
      setInvoiceData(data)
    } catch (err) {
      setInvoiceData(null)
      setBanner({
        type: 'error',
        text: friendlyCareResourcesError(err, 'Could not load this invoice.'),
      })
    } finally {
      setInvoiceLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab !== 'invoice') return
    if (monthEndCustom) {
      setInvoiceData(null)
      setCustomSelectedId(null)
      setInvoiceLoading(false)
      loadCustomInvoices()
      return
    }
    if (invoicePatient?.id) loadMonthEndInvoice()
  }, [tab, invoicePatient, invoiceMonth, monthEndCustom, loadMonthEndInvoice, loadCustomInvoices])

  useEffect(() => {
    setCustomInvoicePage(1)
    setCustomSelectedId(null)
  }, [invoicePatient, customFrom, customTo, monthEndCustom])

  const openMapModal = () => {
    setForm({ ...EMPTY_MAP, date: filterDate || todayISO(), resourceSource: 'custom' })
    setFormError('')
    setVariants([])
    setWixDetail(null)
    setModalOpen(true)
  }

  const resourcesForSource = useMemo(
    () => resources.filter((r) => r.source === form.resourceSource),
    [resources, form.resourceSource]
  )

  const selectedResource = useMemo(
    () =>
      resources.find(
        (r) => r.source === form.resourceSource && String(r.id) === String(form.resourceId)
      ),
    [resources, form.resourceSource, form.resourceId]
  )

  const setMapSource = (source) => {
    setForm((prev) => ({
      ...prev,
      resourceSource: source,
      resourceId: '',
      resourceName: '',
      variantId: '',
      variantLabel: '',
      rate: '',
    }))
    setVariants([])
    setWixDetail(null)
    setFormError('')
  }

  const unitRate = Number(form.rate) || Number(selectedResource?.price) || 0
  const qtyNum = Number(form.qty) || 0
  const subtotal = qtyNum * unitRate
  const totals = useMemo(() => {
    const isIgst = form.gstType === 'igst'
    const rateVal = Number(form.gstRateValue) || 0
    const cgstRate = isIgst ? 0 : rateVal
    const sgstRate = isIgst ? 0 : rateVal
    const igstRate = isIgst ? rateVal : 0
    const cgstAmt = (subtotal * cgstRate) / 100
    const sgstAmt = (subtotal * sgstRate) / 100
    const igstAmt = (subtotal * igstRate) / 100
    const tax = cgstAmt + sgstAmt + igstAmt
    return {
      subtotal,
      cgstRate,
      sgstRate,
      igstRate,
      cgstAmt,
      sgstAmt,
      igstAmt,
      tax,
      gstRate: isIgst ? igstRate : cgstRate + sgstRate,
      total: subtotal + tax,
    }
  }, [subtotal, form.gstType, form.gstRateValue])

  const onResourcePick = async (r) => {
    if (!r) return
    setForm((prev) => ({
      ...prev,
      resourceSource: r.source || prev.resourceSource,
      resourceId: r.id,
      resourceName: r.name || '',
      rate: '',
      variantId: '',
      variantLabel: '',
    }))
    setVariants([])
    setWixDetail(null)
    setVariantsLoading(true)
    try {
      let list = []
      if (r.source === 'wix') {
        const detail = await getProduct(r.id)
        setWixDetail(detail)
        list = Array.isArray(detail?.variants) ? detail.variants : []
        if (list.length === 0 && detail?.price != null) {
          setForm((prev) => ({ ...prev, rate: String(detail.price) }))
        }
      } else if (r.source === 'custom') {
        list =
          Array.isArray(r.variants) && r.variants.length
            ? r.variants
            : await listResourceVariants(r.id).catch(() => [])
      } else {
        // Zoho — not wired yet
        list = []
      }

      setVariants(list)
      if (list.length === 0) {
        setForm((prev) => ({
          ...prev,
          rate: r.price != null && r.price !== '' ? String(r.price) : prev.rate,
        }))
      } else if (list.length === 1) {
        const v = list[0]
        setForm((prev) => ({
          ...prev,
          variantId: v.id || '0',
          variantLabel: variantChoiceLabel(v),
          rate: v.price != null ? String(v.price) : String(r.price || ''),
        }))
      } else {
        setForm((prev) => ({ ...prev, rate: '' }))
      }
    } catch {
      setVariants([])
      setForm((prev) => ({
        ...prev,
        rate: r.price != null && r.price !== '' ? String(r.price) : '',
      }))
    } finally {
      setVariantsLoading(false)
    }
  }

  const onPickVariant = (v, idx) => {
    const id = v.id != null ? String(v.id) : String(idx)
    setForm((prev) => ({
      ...prev,
      variantId: id,
      variantLabel: variantChoiceLabel(v),
      rate: v.price != null ? String(v.price) : prev.rate,
    }))
  }

  const onSaveMap = async (e) => {
    e?.preventDefault?.()
    if (!form.patientId) {
      setFormError('Select a patient.')
      return
    }
    if (!form.resourceId) {
      setFormError('Select a resource.')
      return
    }
    if (variants.length > 0 && !form.variantId) {
      setFormError('Select a size / variant.')
      return
    }
    const qty = Number(form.qty) || 0
    const rate = unitRate
    if (qty <= 0) {
      setFormError('Quantity must be greater than zero.')
      return
    }
    if (!rate) {
      setFormError('Rate is required.')
      return
    }
    if (form.resourceSource === 'zoho') {
      setFormError('Zoho catalog is not wired yet. Pick a Wix or Custom API resource.')
      return
    }

    setSavingMap(true)
    setFormError('')
    try {
      const sourceLabel =
        form.resourceSource === 'wix' ? 'Wix' : form.resourceSource === 'zoho' ? 'Zoho' : 'Custom API'
      const itemName = selectedResource?.name || form.resourceName || 'Resource'

      let productDetail = wixDetail
      if (form.resourceSource === 'wix' && !productDetail) {
        productDetail = await getProduct(form.resourceId).catch(() => null)
      }

      const pks = await resolveBillingResourcePks({
        source: form.resourceSource,
        resourceId: form.resourceId,
        variantId: form.variantId || null,
        resourceName: itemName,
        variantLabel: form.variantLabel || '',
        unitPrice: rate,
        wixProduct: productDetail,
      })

      await createPatientResource({
        patient: form.patientId,
        date: form.date || todayISO(),
        resource: pks.resource,
        resource_variant: pks.resource_variant,
        quantity: qty,
        uom: String(form.uom || 'Pcs').toUpperCase() === 'PCS' ? 'PCS' : form.uom || 'PCS',
        unit_price: rate,
        discount_percent: 0,
        gst_rate: totals.gstRate,
        cgst_rate: totals.cgstRate,
        sgst_rate: totals.sgstRate,
        igst_rate: totals.igstRate,
        hsn_sac: '9993',
        specification: [sourceLabel, form.variantLabel].filter(Boolean).join(' · '),
        description: form.note?.trim() ? `${itemName} — ${form.note.trim()}` : `[${sourceLabel}] ${itemName}`,
      })
      setModalOpen(false)
      setBanner({ type: 'success', text: `Mapped ${sourceLabel} resource to patient.` })
      await loadMapsForDate(form.date || filterDate)
    } catch (err) {
      setFormError(
        friendlyCareResourcesError(
          err,
          form.resourceSource === 'wix'
            ? 'Could not save Wix mapping (sync to catalog / billing failed).'
            : 'Could not save mapping.'
        )
      )
    } finally {
      setSavingMap(false)
    }
  }

  const removeMap = async (id) => {
    try {
      await deletePatientResource(id)
      setBanner({ type: 'success', text: 'Mapping removed.' })
      await loadMapsForDate(filterDate)
    } catch (err) {
      setBanner({ type: 'error', text: friendlyCareResourcesError(err, 'Could not delete mapping.') })
    }
  }

  const openPdfEditor = () => {
    if (!invoicePatient) return
    const code = invoicePatient.code || invoicePatient.id
    const periodStart =
      invoiceData?.billing_period?.period_start ||
      String(invoiceData?.period_start || '').slice(0, 10)
    const periodEnd =
      invoiceData?.billing_period?.period_end ||
      String(invoiceData?.period_end || '').slice(0, 10)
    setPdfDraft((d) => ({
      ...d,
      invoiceNumber: invoiceData?.invoice_number || `RESINV-${invoiceMonth}-${code}`,
      due: invoiceData?.due_date || monthEndDate(invoiceMonth),
      gstin: invoiceData?.gstin || d.gstin,
      notes: invoiceData?.notes != null && invoiceData.notes !== '' ? invoiceData.notes : d.notes,
      terms: invoiceData?.terms != null && invoiceData.terms !== '' ? invoiceData.terms : d.terms,
      ref: periodStart && periodEnd ? `${periodStart} → ${periodEnd}` : d.ref,
    }))
    setPdfOpen(true)
  }

  const monthEndPrintOptions = useCallback(() => {
    const code = invoicePatient?.code || invoicePatient?.id
    const periodStart =
      invoiceData?.billing_period?.period_start ||
      String(invoiceData?.period_start || '').slice(0, 10)
    const periodEnd =
      invoiceData?.billing_period?.period_end ||
      String(invoiceData?.period_end || '').slice(0, 10)
    const draft = pdfOpen
      ? pdfDraft
      : {
          ...pdfDraft,
          invoiceNumber: invoiceData?.invoice_number || `RESINV-${invoiceMonth}-${code}`,
          due: invoiceData?.due_date || monthEndDate(invoiceMonth),
          gstin: invoiceData?.gstin || pdfDraft.gstin,
          notes:
            invoiceData?.notes != null && invoiceData.notes !== '' ? invoiceData.notes : pdfDraft.notes,
          terms:
            invoiceData?.terms != null && invoiceData.terms !== '' ? invoiceData.terms : pdfDraft.terms,
          ref: periodStart && periodEnd ? `${periodStart} → ${periodEnd}` : pdfDraft.ref,
        }
    return {
      org: {
        name: draft.orgName,
        logoUrl: draft.logoUrl,
        email: draft.email,
        phone: draft.phone,
        gstin: draft.gstin || invoiceData?.gstin,
      },
      invoice: {
        number: draft.invoiceNumber,
        date: invoiceData?.issue_date || monthEndDate(invoiceMonth),
        due: draft.due,
        status: invoiceData?.status || '',
        period: draft.ref,
      },
      billTo: {
        name: invoiceData?.patient_name || invoiceData?.customer_name || invoicePatient?.name,
        code: invoicePatient?.code || invoiceData?.patient,
        email: invoiceData?.buyer_email || '',
        address: invoiceData?.address || '',
        state: invoiceData?.state || '',
        state_code: invoiceData?.state_code || '',
        gstin: invoiceData?.gstin || '',
      },
      lines: invoiceLines,
      columns: RESOURCE_INVOICE_PRINT_COLUMNS,
      totals: {
        subtotal: invoiceData?.subtotal,
        taxable_amount: invoiceData?.taxable_amount,
        cgst_amount: invoiceData?.cgst_amount,
        sgst_amount: invoiceData?.sgst_amount,
        igst_amount: invoiceData?.igst_amount,
        tax_amount: invoiceData?.tax_amount,
        paid_amount: invoiceData?.paid_amount,
        remaining_amount: invoiceData?.remaining_amount,
        total_amount: invoiceTotal,
      },
      notes: draft.notes,
      terms: draft.terms,
      statusLabel: 'Resource booking invoice',
    }
  }, [invoicePatient, invoiceLines, pdfDraft, pdfOpen, invoiceData, invoiceMonth, invoiceTotal])

  const printMonthEndInvoice = useCallback(() => {
    if (!invoicePatient || !invoiceLines.length) return
    const opened = openResourceInvoicePrint(monthEndPrintOptions())
    if (!opened) {
      setInvExportError('Unable to open print window. Please allow popups for this site.')
    }
  }, [invoicePatient, invoiceLines, monthEndPrintOptions])

  const onIssueMonthEnd = async () => {
    if (!invoicePatient?.id || !invoiceMonth) return
    setIssuing(true)
    try {
      await issueMonthEndResourceInvoice({
        patient: invoicePatient.id,
        billingMonth: invoiceMonth,
      })
      setBanner({ type: 'success', text: 'Month-end resource invoice issued.' })
      await loadMonthEndInvoice()
    } catch (err) {
      setBanner({ type: 'error', text: friendlyCareResourcesError(err, 'Could not issue invoice.') })
    } finally {
      setIssuing(false)
    }
  }

  const invoiceRecordId = invoiceData?.id ?? invoiceData?.invoice_id ?? invoiceData?.invoice ?? null
  const invoiceStatus = String(invoiceData?.status || '').toUpperCase()
  const invoiceAlreadyVoided =
    invoiceStatus === 'VOID' || invoiceStatus === 'VOIDED' || invoiceStatus === 'CANCELLED'
  const invoiceRemaining = Number(
    invoiceData?.remaining_amount ??
      (Number(invoiceTotal) || 0) - (Number(invoiceData?.paid_amount) || 0)
  )
  const canRecordPayment =
    invoiceRecordId != null &&
    invoiceRecordId !== '' &&
    !invoiceAlreadyVoided &&
    Number.isFinite(invoiceRemaining) &&
    invoiceRemaining > 0

  const closeWhatsAppModal = () => {
    if (whatsAppSending) return
    setWhatsAppOpen(false)
    setWhatsAppError('')
    setWhatsAppFile(null)
  }

  const resolveRecipientPhone = async (phoneHint, patientId) => {
    const known = pickPhone(phoneHint)
    if (known) return known
    if (patientId == null || patientId === '') return ''
    try {
      const patient = await getBillingPatient(patientId)
      return pickPhone(
        patient?.phone,
        patient?.mobile_number,
        patient?.patient_phone,
        patient?.patient_phone_number
      )
    } catch {
      return ''
    }
  }

  const openWhatsAppSend = async ({ invoiceId, phoneHint, patientId, source, voided }) => {
    if (invoiceId == null || invoiceId === '') {
      const message = 'Issue the month-end invoice first, then send it on WhatsApp.'
      if (source === 'daily' || source === 'summary') setDailyExportError(message)
      else setBanner({ type: 'error', text: message })
      return
    }
    if (voided) {
      const message = 'This invoice is voided and cannot be sent on WhatsApp.'
      if (source === 'daily' || source === 'summary') setDailyExportError(message)
      else setBanner({ type: 'error', text: message })
      return
    }
    if (source === 'daily' || source === 'summary') {
      setDailyExportError('')
    }
    setWhatsAppSource(source)
    setWhatsAppInvoiceId(invoiceId)
    setWhatsAppError('')
    setWhatsAppPhone('')
    setWhatsAppOpen(true)
    const phone = await resolveRecipientPhone(phoneHint, patientId)
    setWhatsAppPhone(phone)
  }

  const openDailyWhatsApp = async () => {
    if (selectedDailyId == null) {
      setDailyExportError('Select one mapping row, then share on WhatsApp.')
      return
    }
    const row = dailyRows.find((item) => String(item.id) === String(selectedDailyId))
    if (!row) {
      setDailyExportError('Select one mapping row, then share on WhatsApp.')
      return
    }
    const status = String(row.invoice_status || '').toUpperCase()
    const invoiceId = resolveInvoiceId(row.invoice)
    if (invoiceId == null || invoiceId === '') {
      setDailyExportError('Issue the month-end invoice first, then send it on WhatsApp.')
      return
    }
    if (status === 'VOID' || status === 'VOIDED' || status === 'CANCELLED') {
      setDailyExportError('This invoice is voided and cannot be sent on WhatsApp.')
      return
    }
    setWhatsAppFile(null)
    try {
      const file = await prepareDailyWhatsAppFile(row)
      if (!file) {
        setDailyExportError('Could not prepare the selected mapping PDF.')
        return
      }
    } catch {
      setWhatsAppFile(null)
      setDailyExportError('Could not prepare the selected mapping PDF.')
      return
    }
    await openWhatsAppSend({
      invoiceId,
      phoneHint: row.patientPhone,
      patientId: row.patientId || row.patient,
      source: 'daily',
      voided: false,
    })
  }

  const summaryPatientInvoice = (rows) => {
    if (!rows.length) return { error: 'Open a patient, then share on WhatsApp.' }
    const ids = rows.map((row) => resolveInvoiceId(row.invoice))
    if (ids.some((id) => id == null || id === '')) {
      return { error: 'Issue the month-end invoice first, then send it on WhatsApp.' }
    }
    const unique = [...new Set(ids.map(String))]
    if (unique.length > 1) {
      return { error: 'These mappings are on different invoices. Send each mapping from Daily Detailed Info.' }
    }
    const voided = rows.some((row) => {
      const status = String(row.invoice_status || '').toUpperCase()
      return status === 'VOID' || status === 'VOIDED' || status === 'CANCELLED'
    })
    if (voided) return { error: 'This invoice is voided and cannot be sent on WhatsApp.' }
    return { invoiceId: unique[0] }
  }

  const openSummaryWhatsApp = async () => {
    const rows = summaryPatientRows
    const resolved = summaryPatientInvoice(rows)
    if (resolved.error) {
      setDailyExportError(resolved.error)
      return
    }
    setWhatsAppFile(null)
    try {
      const file = await prepareSummaryWhatsAppFile(rows)
      if (!file) {
        setDailyExportError('Could not prepare the patient mapping PDF.')
        return
      }
    } catch {
      setWhatsAppFile(null)
      setDailyExportError('Could not prepare the patient mapping PDF.')
      return
    }
    const row = rows[0]
    await openWhatsAppSend({
      invoiceId: resolved.invoiceId,
      phoneHint: row?.patientPhone,
      patientId: row?.patientId || row?.patient,
      source: 'summary',
      voided: false,
    })
  }

  const openInvoiceWhatsApp = async () => {
    const invoiceId = resolveInvoiceId(invoiceRecordId)
    if (invoiceId == null || invoiceId === '' || invoiceAlreadyVoided) {
      await openWhatsAppSend({
        invoiceId,
        phoneHint: '',
        patientId: invoicePatient?.id || invoiceData?.patient,
        source: 'invoice',
        voided: invoiceAlreadyVoided,
      })
      return
    }
    setPreparingInvoiceWhatsApp(true)
    try {
      const file = await buildMonthEndInvoicePdfFile(monthEndPrintOptions())
      setWhatsAppFile(file)
    } catch {
      setWhatsAppFile(null)
    } finally {
      setPreparingInvoiceWhatsApp(false)
    }
    await openWhatsAppSend({
      invoiceId: resolveInvoiceId(invoiceRecordId),
      phoneHint: pickPhone(
        invoiceData?.patient_phone_number,
        invoiceData?.patient_phone,
        invoiceData?.buyer_phone,
        invoicePatient?.phone,
        invoicePatient?.mobile_number,
        invoicePatient?.patient_phone
      ),
      patientId: invoicePatient?.id || invoiceData?.patient,
      source: 'invoice',
      voided: invoiceAlreadyVoided,
    })
  }

  const dailyMonthEndPrintOptions = (invoice, rowOrRows) => {
    const data = invoice && typeof invoice === 'object' ? invoice : {}
    const sourceLines = Array.isArray(rowOrRows) ? rowOrRows.filter(Boolean) : rowOrRows ? [rowOrRows] : []
    const row = sourceLines[0] || null
    const lines = sourceLines.map((it, idx) => {
      const qty = Number(it.quantity ?? it.qty) || 0
      const rate = Number(it.unit_price ?? it.rate) || 0
      const amount = Number(it.amount ?? it.total ?? qty * rate) || 0
      const variantLabel = plainText(it.resource_variant_label || it.specification || '')
      return {
        ...it,
        id: it.id || `line-${idx}`,
        date: plainText(it.date || row?.date || '').slice(0, 10),
        resource_name: plainText(it.resource_name || it.resourceName || it.itemName || it.description || 'Item'),
        itemName: plainText(it.description || it.resource_name || it.itemName || it.name || 'Item'),
        resource_variant_label: variantLabel,
        variantLabel,
        specification: plainText(it.specification || variantLabel),
        description: plainText(it.description || ''),
        hsn_sac: plainText(it.hsn_sac || '9993'),
        quantity: it.quantity ?? qty,
        qty,
        uom: plainText(it.uom || 'PCS'),
        unit_price: rate,
        rate,
        gst_rate: Number(it.gst_rate ?? it.gstRate) || 0,
        taxable_value: Number(it.taxable_value) || amount,
        amount,
      }
    })
    const sum = (key) => lines.reduce((total, line) => total + (Number(line[key]) || 0), 0)
    const totalAmount = sum('amount')
    const lineDate = plainText(row?.date || '').slice(0, 10)
    const billingMonth = (lineDate || plainText(data.issue_date || '')).slice(0, 7)
    const code = plainText(row?.patientCode || data.patient_code || data.patient || '')
    const fallbackNumber = billingMonth
      ? `RESINV-${billingMonth}-${code || 'invoice'}`
      : 'Resource invoice'
    return {
      org: {
        name: pdfDraft.orgName || ORG_NAME,
        logoUrl: pdfDraft.logoUrl || '/logoVaishnavi.png',
        email: pdfDraft.email || SITE_EMAIL,
        phone: pdfDraft.phone || SITE_PHONE_DISPLAY,
        gstin: pdfDraft.gstin || plainText(data.gstin),
      },
      invoice: {
        number: plainText(data.invoice_number || row?.invoice_number || fallbackNumber),
        date: plainText(data.issue_date || lineDate || (billingMonth ? monthEndDate(billingMonth) : '')).slice(0, 10),
        due: plainText(data.due_date || lineDate || (billingMonth ? monthEndDate(billingMonth) : '')).slice(0, 10),
        status: plainText(data.status || row?.invoice_status || ''),
        period: lineDate || billingMonth,
      },
      billTo: {
        name: plainText(data.patient_name || data.customer_name || row?.patient_name || row?.patientName || ''),
        code,
        email: plainText(data.buyer_email || ''),
        address: plainText(data.address || row?.address || ''),
        state: plainText(data.state || ''),
        state_code: plainText(data.state_code || ''),
        gstin: plainText(data.gstin || ''),
      },
      lines,
      columns: RESOURCE_INVOICE_PRINT_COLUMNS,
      totals: {
        subtotal: sum('taxable_value'),
        taxable_amount: sum('taxable_value'),
        cgst_amount: sum('cgst_amount'),
        sgst_amount: sum('sgst_amount'),
        igst_amount: sum('igst_amount'),
        tax_amount: sum('cgst_amount') + sum('sgst_amount') + sum('igst_amount'),
        paid_amount: 0,
        remaining_amount: totalAmount,
        total_amount: totalAmount,
      },
      notes: data.notes != null && data.notes !== '' ? plainText(data.notes) : pdfDraft.notes,
      terms:
        data.terms != null && data.terms !== ''
          ? plainText(data.terms)
          : pdfDraft.terms || 'Payment due on receipt.',
      statusLabel: sourceLines.length === 1 ? 'Selected mapping' : 'Patient mappings',
      fileName:
        sourceLines.length === 1
          ? plainText(row?.resource_name || row?.itemName || 'selected-mapping')
          : plainText(row?.patientName || row?.patient_name || 'patient-mappings'),
    }
  }

  const prepareDailyWhatsAppFile = async (row) => {
    if (!row?.id) return null
    const invoiceId = resolveInvoiceId(row.invoice)
    let invoice = null
    if (invoiceId != null && invoiceId !== '') {
      try {
        invoice = await getResourceInvoice(invoiceId)
      } catch {
        invoice = null
      }
    }
    const options = dailyMonthEndPrintOptions(invoice, [row])
    if (options.lines.length !== 1) return null
    const file = await buildMonthEndInvoicePdfFile(options)
    if (String(selectedDailyIdRef.current) === String(row.id)) setWhatsAppFile(file)
    return file
  }

  const prepareSummaryWhatsAppFile = async (rows) => {
    if (!rows?.length) return null
    const invoiceId = resolveInvoiceId(rows[0]?.invoice)
    let invoice = null
    if (invoiceId != null && invoiceId !== '') {
      try {
        invoice = await getResourceInvoice(invoiceId)
      } catch {
        invoice = null
      }
    }
    const options = dailyMonthEndPrintOptions(invoice, rows)
    if (options.lines.length !== rows.length) return null
    const file = await buildMonthEndInvoicePdfFile(options)
    setWhatsAppFile(file)
    return file
  }

  const buildWhatsAppPdf = async () => {
    if (whatsAppSource === 'invoice') {
      return buildMonthEndInvoicePdfFile(monthEndPrintOptions())
    }
    let invoice = null
    if (whatsAppInvoiceId != null && whatsAppInvoiceId !== '') {
      try {
        invoice = await getResourceInvoice(whatsAppInvoiceId)
      } catch {
        invoice = null
      }
    }
    if (whatsAppSource === 'summary') {
      const rows = summaryPatientRows
      const options = dailyMonthEndPrintOptions(invoice, rows)
      if (!rows.length || options.lines.length !== rows.length) {
        throw new Error('Open a patient, then share on WhatsApp.')
      }
      return buildMonthEndInvoicePdfFile(options)
    }
    const row = dailyRows.find((item) => String(item.id) === String(selectedDailyId))
    const options = dailyMonthEndPrintOptions(invoice, row ? [row] : [])
    if (!row || options.lines.length !== 1) {
      throw new Error('Select one mapping row, then share on WhatsApp.')
    }
    return buildMonthEndInvoicePdfFile(options)
  }

  const submitWhatsApp = async () => {
    const phone = indianMobileDigits(whatsAppPhone)
    if (!phone) {
      setWhatsAppError('Enter a valid 10-digit Indian mobile number.')
      return
    }
    if (whatsAppInvoiceId == null || whatsAppInvoiceId === '') {
      setWhatsAppError('Issue the month-end invoice first, then send it on WhatsApp.')
      return
    }
    setWhatsAppSending(true)
    setWhatsAppError('')
    try {
      const file = await buildWhatsAppPdf()
      setWhatsAppFile(file)
      const result = await sendResourceInvoiceWhatsApp(whatsAppInvoiceId, { phone, file })
      const sentTo = result?.phone || phone
      const invoiceLabel = result?.invoice_number ? ` ${result.invoice_number}` : ''
      const message = `Invoice${invoiceLabel} sent on WhatsApp to ${sentTo}.`
      setWhatsAppOpen(false)
      setWhatsAppSuccess(message)
      if (whatsAppSource === 'daily') {
        selectedDailyIdRef.current = null
        setSelectedDailyId(null)
        setWhatsAppFile(null)
      }
      if (whatsAppSource === 'summary') setWhatsAppFile(null)
    } catch (err) {
      setWhatsAppError(friendlyCareResourcesError(err, 'Could not send the invoice on WhatsApp.'))
    } finally {
      setWhatsAppSending(false)
    }
  }

  const onVoidMonthEnd = async () => {
    if (invoiceRecordId == null || invoiceRecordId === '') {
      setBanner({ type: 'error', text: 'No invoice id to void. Issue the invoice first.' })
      return
    }
    setVoiding(true)
    try {
      await voidResourceInvoice(invoiceRecordId)
      setVoidConfirmOpen(false)
      setBanner({ type: 'success', text: 'Resource invoice voided.' })
      setPdfOpen(false)
      setInvoiceData(null)
      setInvoicePatient(null)
    } catch (err) {
      setBanner({ type: 'error', text: friendlyCareResourcesError(err, 'Could not void invoice.') })
    } finally {
      setVoiding(false)
    }
  }

  const clearMonthEndPatient = () => {
    setInvoicePatient(null)
    setInvoiceData(null)
    setCustomInvoices([])
    setCustomInvoiceCount(0)
    setCustomInvoicesError('')
    setCustomSelectedId(null)
    setPdfOpen(false)
    setPaymentOpen(false)
    setShowInvColumnChooser(false)
    setInvExportError('')
  }

  const openRecordPayment = () => {
    if (!canRecordPayment) {
      setBanner({
        type: 'error',
        text: invoiceAlreadyVoided
          ? 'This invoice is voided and cannot take a payment.'
          : 'Issue the invoice first, then record a payment against the remaining amount.',
      })
      return
    }
    setPaymentForm({
      amount: invoiceRemaining.toFixed(2),
      method: 'UPI',
      reference: '',
    })
    setPaymentError('')
    setPaymentOpen(true)
  }

  const closeRecordPayment = () => {
    if (paying) return
    setPaymentOpen(false)
    setPaymentError('')
  }

  const onRecordPayment = async () => {
    if (!canRecordPayment) return
    const amount = Number(paymentForm.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setPaymentError('Enter a payment amount greater than zero.')
      return
    }
    if (amount - invoiceRemaining > 0.009) {
      setPaymentError(`Amount cannot exceed the remaining ${money(invoiceRemaining)}.`)
      return
    }
    if (!String(paymentForm.method || '').trim()) {
      setPaymentError('Select a payment method.')
      return
    }
    setPaying(true)
    setPaymentError('')
    try {
      await addResourceInvoicePayment(invoiceRecordId, {
        amount,
        method: paymentForm.method,
        reference: paymentForm.reference,
      })
      setPaymentOpen(false)
      setBanner({ type: 'success', text: 'Payment recorded.' })
      await loadMonthEndInvoice()
    } catch (err) {
      setPaymentError(friendlyCareResourcesError(err, 'Could not record payment.'))
    } finally {
      setPaying(false)
    }
  }

  const exportInvoiceExcel = () => {
    if (!invoicePatient) return
    if (!invVisibleColumns.length) {
      setInvExportError('Keep at least one column visible before exporting.')
      return
    }
    if (!invoiceLines.length) {
      setInvExportError('No invoice lines to export.')
      return
    }
    setInvExportError('')
    try {
      const headerRow = invVisibleColumns.map((id) => INV_COLUMN_LABEL[id] || id)
      const dataRows = invoiceLines.map((l) =>
        invVisibleColumns.map((id) => {
          const text = invCellText(l, id)
          if (text === '—') return ''
          if (INV_MONEY_COLS.has(id) || id === 'quantity' || id === 'discount_percent' || id === 'gst_rate') {
            const n = Number(text)
            return Number.isFinite(n) ? n : text
          }
          return text
        })
      )
      const sheet = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows])
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, 'Month End Summary')
      const code = invoicePatient.code || invoicePatient.id
      XLSX.writeFile(workbook, `resource-invoice-${code}-${invoiceMonth}.xlsx`)
    } catch (e) {
      setInvExportError(e?.message || 'Unable to export Excel file.')
    }
  }

  const renderSummaryHeader = (colId, detail) => {
    const label = detail ? SUMMARY_DETAIL_LABEL[colId] || colId : SUMMARY_COLUMN_LABEL[colId] || colId
    const numeric = detail ? SUMMARY_DETAIL_NUMERIC.has(colId) : SUMMARY_NUMERIC.has(colId)
    const sort = detail ? summaryDetailSort : summaryListSort
    const filters = detail ? summaryDetailFilters : summaryListFilters
    const menuKey = `${detail ? 'detail' : 'list'}:${colId}`
    const filterValue = filters[colId] || ''
    const active = (sort.col === colId && Boolean(sort.dir)) || Boolean(String(filterValue).trim())
    const setSort = detail ? setSummaryDetailSort : setSummaryListSort
    const setFilters = detail ? setSummaryDetailFilters : setSummaryListFilters
    return (
      <th
        key={colId}
        draggable
        onDragStart={(e) => {
          setDragSummaryColId(colId)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => setDragSummaryColId(null)}
        onDragOver={(e) => {
          if (!dragSummaryColId || dragSummaryColId === colId) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }}
        onDrop={(e) => {
          e.preventDefault()
          if (detail) setSummaryDetailOrder((prev) => reorderPlainColumns(prev, dragSummaryColId, colId))
          else setSummaryListOrder((prev) => reorderPlainColumns(prev, dragSummaryColId, colId))
          setDragSummaryColId(null)
        }}
        className={`whitespace-nowrap px-2 py-1.5 font-semibold text-slate-800 cursor-grab active:cursor-grabbing ${
          numeric ? 'text-right' : 'text-left'
        } ${dragSummaryColId === colId ? 'bg-indigo-50' : ''}`}
      >
        <span className={`inline-flex items-center gap-1 ${numeric ? 'w-full justify-end' : ''}`}>
          <span className="text-slate-400" aria-hidden>
            ⋮
          </span>
          {label}
          {sort.col === colId && sort.dir ? (
            <span className="text-[10px] text-indigo-700" aria-hidden>
              {sort.dir === 'asc' ? '↑' : '↓'}
            </span>
          ) : null}
          <span className="relative" ref={summaryMenuCol === menuKey ? summaryMenuRef : undefined}>
            <button
              type="button"
              draggable={false}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                setSummaryMenuCol((prev) => (prev === menuKey ? '' : menuKey))
              }}
              className={`inline-flex h-4 w-4 items-center justify-center rounded text-[9px] leading-none hover:bg-indigo-100 ${
                active ? 'text-indigo-600' : 'text-slate-400'
              }`}
              aria-label={`Sort and filter ${label}`}
              aria-expanded={summaryMenuCol === menuKey}
            >
              ▼
            </button>
            {summaryMenuCol === menuKey ? (
              <div
                className="absolute right-0 top-full z-50 mt-1 w-44 rounded-md border border-slate-200 bg-white p-2 shadow-lg"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className={`block w-full rounded px-1.5 py-1 text-left text-[11px] hover:bg-slate-50 ${
                    sort.col === colId && sort.dir === 'asc' ? 'font-semibold text-indigo-700' : 'text-slate-700'
                  }`}
                  onClick={() => setSort({ col: colId, dir: 'asc' })}
                >
                  {numeric ? 'Low to high' : 'A to Z'}
                </button>
                <button
                  type="button"
                  className={`block w-full rounded px-1.5 py-1 text-left text-[11px] hover:bg-slate-50 ${
                    sort.col === colId && sort.dir === 'desc' ? 'font-semibold text-indigo-700' : 'text-slate-700'
                  }`}
                  onClick={() => setSort({ col: colId, dir: 'desc' })}
                >
                  {numeric ? 'High to low' : 'Z to A'}
                </button>
                <button
                  type="button"
                  className="block w-full rounded px-1.5 py-1 text-left text-[11px] text-slate-700 hover:bg-slate-50"
                  onClick={() => setSort({ col: '', dir: '' })}
                >
                  Clear sort
                </button>
                <label className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Filter
                  <input
                    type="search"
                    value={filterValue}
                    onChange={(e) => setFilters((prev) => ({ ...prev, [colId]: e.target.value }))}
                    placeholder="Contains"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-base text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 sm:text-xs"
                  />
                </label>
                <button
                  type="button"
                  className="mt-1 block w-full rounded px-1.5 py-1 text-left text-[11px] text-slate-700 hover:bg-slate-50"
                  onClick={() => setFilters((prev) => ({ ...prev, [colId]: '' }))}
                >
                  Clear filter
                </button>
              </div>
            ) : null}
          </span>
        </span>
      </th>
    )
  }

  if (loading) return <LoadingState label="Loading resource booking…" />
  if (error) return <ErrorState message={error} onRetry={load} />

  const bookingToolbar = (
      <div className="flex w-full min-w-0 flex-col gap-1.5 @min-[54rem]:flex-row @min-[54rem]:flex-nowrap @min-[54rem]:items-center @min-[54rem]:gap-1">
        <div className="flex min-w-0 flex-nowrap items-center gap-1">
        <div className="inline-flex max-w-full shrink-0 flex-nowrap gap-1 overflow-x-auto" role="tablist" aria-label="Resource booking views">
          <button type="button" role="tab" aria-selected={tab === 'summary'} className={tabBtn(tab === 'summary')} onClick={() => openDailyView('summary')}>
            Daily Summary
          </button>
          <button type="button" role="tab" aria-selected={tab === 'daily'} className={tabBtn(tab === 'daily')} onClick={() => openDailyView('daily')}>
            Daily Detailed Info
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'invoice'}
            className={tabBtn(tab === 'invoice')}
            onClick={() => {
              if (tab !== 'invoice') {
                setMonthEndCustom(false)
                setMonthEndDetailed(true)
              }
              setTab('invoice')
              setWhatsAppFile(null)
            }}
          >
            Month End Summary
          </button>
        </div>
        <label
          className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-0.5 text-xs font-semibold ${
            tab === 'invoice' ? 'cursor-pointer text-slate-700' : 'cursor-not-allowed text-slate-400'
          }`}
        >
          <input
            type="checkbox"
            checked={monthEndCustom}
            disabled={tab !== 'invoice'}
            onChange={(e) => {
              const on = e.target.checked
              setMonthEndCustom(on)
              setMonthEndDetailed(!on)
              if (on) {
                setCustomFrom((prev) => prev || monthStartDate(invoiceMonth))
                setCustomTo((prev) => prev || todayISO())
              }
            }}
            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          />
          Custom
        </label>
        <label
          className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-0.5 text-xs font-semibold ${
            tab === 'invoice' ? 'cursor-pointer text-slate-700' : 'cursor-not-allowed text-slate-400'
          }`}
        >
          <input
            type="checkbox"
            checked={monthEndDetailed}
            disabled={tab !== 'invoice'}
            onChange={(e) => {
              const on = e.target.checked
              setMonthEndDetailed(on)
              setMonthEndCustom(!on)
            }}
            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          />
          Detailed
        </label>
        </div>
        <div className="flex shrink-0 flex-nowrap items-center justify-end gap-1 @min-[54rem]:ml-auto">
          {tab === 'daily' ? (
            <>
              <button
                type="button"
                onClick={openDailyWhatsApp}
                disabled={mapsLoading || dailyRows.length === 0 || selectedDailyId == null || whatsAppSending}
                className={`${toolbarAction} border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}
                aria-label="Share selected mapping on WhatsApp"
              >
                {whatsAppSending && whatsAppSource === 'daily' ? (
                  <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <FaWhatsapp className="h-3.5 w-3.5" aria-hidden />
                )}
                WhatsApp
              </button>
              <button
                type="button"
                onClick={openImportModal}
                className={`${toolbarAction} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
              >
                <FiUpload className="h-3.5 w-3.5" aria-hidden />
                Import Excel
              </button>
              <button
                type="button"
                onClick={exportDailyPdf}
                disabled={mapsLoading || dailyRows.length === 0}
                className={`${toolbarAction} border border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700`}
                aria-label="Export PDF"
              >
                PDF
              </button>
              <button
                type="button"
                onClick={exportDailyExcel}
                disabled={mapsLoading || dailyRows.length === 0}
                className={`${toolbarAction} border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800`}
                aria-label="Export Excel"
              >
                Excel
              </button>
            </>
          ) : tab === 'summary' ? (
            <button
              type="button"
              onClick={openSummaryWhatsApp}
              disabled={
                mapsLoading ||
                !summaryPatientKey ||
                summaryPatientRows.length === 0 ||
                whatsAppSending
              }
              className={`${toolbarAction} border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}
              aria-label="Share this patient's mappings on WhatsApp"
            >
              {whatsAppSending && whatsAppSource === 'summary' ? (
                <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <FaWhatsapp className="h-3.5 w-3.5" aria-hidden />
              )}
              WhatsApp
            </button>
          ) : tab === 'invoice' ? (
            <>
              <button
                type="button"
                onClick={openInvoiceWhatsApp}
                disabled={
                  !invoicePatient ||
                  !invoiceLines.length ||
                  issuing ||
                  voiding ||
                  whatsAppSending ||
                  preparingInvoiceWhatsApp
                }
                className={`${toolbarAction} border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}
                aria-label="Send month-end invoice on WhatsApp"
                title={
                  invoiceRecordId == null || invoiceRecordId === ''
                    ? 'Issue the month-end invoice first, then send it on WhatsApp.'
                    : invoiceAlreadyVoided
                      ? 'This invoice is voided and cannot be sent on WhatsApp.'
                      : 'Send the cumulative month-end invoice on WhatsApp'
                }
              >
                {(whatsAppSending && whatsAppSource === 'invoice') || preparingInvoiceWhatsApp ? (
                  <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <FaWhatsapp className="h-3.5 w-3.5" aria-hidden />
                )}
                WhatsApp
              </button>
              <button
                type="button"
                className={`${toolbarAction} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
                disabled={!invoicePatient || !invoiceLines.length}
                onClick={openPdfEditor}
              >
                PDF
              </button>
              <button
                type="button"
                className={`${toolbarAction} border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800`}
                disabled={!invoicePatient || !invoiceLines.length}
                onClick={exportInvoiceExcel}
              >
                Excel
              </button>
            </>
          ) : null}
        </div>
      </div>
  )

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {toolbarHost ? createPortal(bookingToolbar, toolbarHost) : bookingToolbar}
      {tab === 'daily' || tab === 'summary' ? (
        <div className="flex flex-col gap-3 @min-[40rem]:flex-row @min-[40rem]:items-end @min-[40rem]:justify-between @min-[40rem]:gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-teal-700">Billing · Patient resources</p>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">Resource Booking</h2>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">
              Map Wix, Zoho, or Custom API resources to patients · month-end via resource invoices
            </p>
          </div>
            <div className="flex shrink-0 flex-wrap items-end justify-end gap-2">
              <div className="w-[12rem]">
                <label htmlFor="rb-daily-search" className={labelClass}>
                  Search patient
                </label>
                <div className="relative">
                  <FiSearch className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    id="rb-daily-search"
                    type="search"
                    value={dailySearch}
                    onChange={(e) => setDailySearch(e.target.value)}
                    placeholder="Patient name"
                    className={`${fieldClass} pl-7`}
                  />
                </div>
              </div>
              <div className="w-[11rem]">
                <label htmlFor="rb-date" className={labelClass}>
                  Date
                </label>
                <input
                  id="rb-date"
                  type="date"
                  value={filterDate}
                  onChange={(e) => {
                    setFilterDate(e.target.value)
                    setDailyExportError('')
                    setSelectedDailyId(null)
                    selectedDailyIdRef.current = null
                    setSummaryPatientKey(null)
                    setWhatsAppFile(null)
                  }}
                  className={fieldClass}
                />
              </div>
              <button
                type="button"
                onClick={openMapModal}
                className="inline-flex h-10 items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-sm font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <FiPlus className="h-4 w-4" aria-hidden />
                Map resource
              </button>
              {tab === 'summary' ? (
              <div className="relative" ref={summaryChooserRef}>
                <button
                  type="button"
                  onClick={() => setShowSummaryColumnChooser((prev) => !prev)}
                  className="inline-flex h-10 items-center rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  aria-expanded={showSummaryColumnChooser}
                  aria-haspopup="dialog"
                >
                  Column Chooser
                </button>
                {showSummaryColumnChooser ? (
                  <div
                    className="absolute right-0 top-full z-50 mt-1 max-h-72 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
                    role="dialog"
                    aria-label="Column chooser"
                  >
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Columns
                    </p>
                    <div className="space-y-0.5">
                      {(summaryPatientKey ? summaryDetailOrder : summaryListOrder).map((colId) => (
                        <label
                          key={colId}
                          className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-700 hover:bg-slate-50"
                        >
                          <input
                            type="checkbox"
                            checked={
                              summaryPatientKey
                                ? summaryDetailVisibility[colId] !== false
                                : summaryListVisibility[colId] !== false
                            }
                            onChange={() => toggleSummaryColumn(colId, Boolean(summaryPatientKey))}
                          />
                          <span>
                            {summaryPatientKey
                              ? SUMMARY_DETAIL_LABEL[colId] || colId
                              : SUMMARY_COLUMN_LABEL[colId] || colId}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
              ) : null}
              {tab === 'daily' ? (
              <div className="relative" ref={dailyChooserRef}>
                <button
                  type="button"
                  onClick={() => setShowDailyColumnChooser((prev) => !prev)}
                  className="inline-flex h-10 items-center rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  aria-expanded={showDailyColumnChooser}
                  aria-haspopup="dialog"
                >
                  Column Chooser
                </button>
                {showDailyColumnChooser ? (
                  <div
                    className="absolute right-0 top-full z-50 mt-1 max-h-72 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
                    role="dialog"
                    aria-label="Column chooser"
                  >
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Columns
                    </p>
                    <div className="space-y-0.5">
                      {dailyColumnOrder
                        .filter((id) => id !== 'actions' && id !== 'select')
                        .map((colId) => (
                          <label
                            key={colId}
                            className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-700 hover:bg-slate-50"
                          >
                            <input
                              type="checkbox"
                              checked={dailyColumnVisibility[colId] !== false}
                              onChange={() =>
                                setDailyColumnVisibility((prev) => ({
                                  ...prev,
                                  [colId]: !(prev[colId] !== false),
                                }))
                              }
                            />
                            <span>{DAILY_COLUMN_LABEL[colId] || colId}</span>
                          </label>
                        ))}
                    </div>
                  </div>
                ) : null}
              </div>
              ) : null}
            </div>
        </div>
      ) : (
        <PageHeader
          eyebrow="Billing · Patient resources"
          title="Resource Booking"
          description="Map Wix, Zoho, or Custom API resources to patients · month-end via resource invoices"
        />
      )}

      {banner ? (
        <StatusBanner type={banner.type === 'success' ? 'success' : 'error'}>{banner.text}</StatusBanner>
      ) : null}

      {tab === 'summary' ? (
        <div className="flex min-w-0 flex-col gap-3">
          {dailyExportError ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {dailyExportError}
            </div>
          ) : null}
          {mapsLoading ? (
            <div className="rounded-xl border border-slate-200 py-10 text-center text-sm text-slate-500">
              <span className="inline-flex items-center gap-2">
                <FiLoader className="h-4 w-4 animate-spin" aria-hidden />
                Loading summary…
              </span>
            </div>
          ) : summaryPatientKey && summaryPatientRows.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={closeSummaryPatient}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <FiArrowLeft className="h-3.5 w-3.5" aria-hidden />
                  Back to patients
                </button>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {summaryPatient?.patientName || summaryPatientRows[0]?.patientName || 'Patient'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {summaryPatientRows.length} mapping{summaryPatientRows.length === 1 ? '' : 's'} ·{' '}
                    {moneyFixed(summaryPatient?.amount ?? summaryPatientRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0))}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openSummaryWhatsApp}
                  disabled={whatsAppSending}
                  className={`${toolbarAction} ml-auto border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}
                  aria-label="Share this patient's mappings on WhatsApp"
                >
                  {whatsAppSending && whatsAppSource === 'summary' ? (
                    <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <FaWhatsapp className="h-3.5 w-3.5" aria-hidden />
                  )}
                  WhatsApp
                </button>
              </div>
              {summaryDetailFiltersActive ? (
                <button
                  type="button"
                  onClick={clearSummaryFilters}
                  className="self-start rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  Clear filters
                </button>
              ) : null}
              {visibleSummaryPatientRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-14 text-center text-sm text-slate-500">
                  No mappings match these filters.
                </div>
              ) : (
              <div
                className={`min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white ${
                  summaryMenuCol || showSummaryColumnChooser || visibleSummaryPatientRows.length <= 3 ? 'min-h-[12rem]' : ''
                }`}
              >
                <table className="w-full min-w-max border-collapse text-[11px] text-slate-700">
                  <thead className="bg-slate-100">
                    <tr>{summaryDetailVisible.map((colId) => renderSummaryHeader(colId, true))}</tr>
                  </thead>
                  <tbody>
                    {visibleSummaryPatientRows.map((row) => (
                      <tr key={row.id} className="border-t border-slate-100">
                        {summaryDetailVisible.map((colId) => (
                          <td
                            key={colId}
                            className={`max-w-[14rem] truncate px-1.5 py-1.5 align-middle ${
                              DAILY_MONEY_COLS.has(colId) || colId === 'quantity' ? 'text-right tabular-nums' : ''
                            }`}
                            title={dailyCellText(row, colId)}
                          >
                            {colId === 'invoice_status' && row.invoice_status ? (
                              <span
                                className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  String(row.invoice_status).toUpperCase() === 'DRAFT'
                                    ? 'bg-amber-50 text-amber-800'
                                    : String(row.invoice_status).toUpperCase() === 'ISSUED'
                                      ? 'bg-emerald-50 text-emerald-800'
                                      : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {row.invoice_status}
                              </span>
                            ) : (
                              dailyCellDisplay(row, colId)
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
              <p className="text-[10px] text-slate-500">
                WhatsApp attaches a PDF of this patient’s line items for the date. Drag headers to reorder. Column Chooser toggles visibility.
              </p>
            </>
          ) : dailySummaryRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-14 text-center text-sm text-slate-500">
              {dailySearchParam ? 'No mappings match this search.' : 'No mappings for this date.'}
            </div>
          ) : (
            <>
              {summaryListFiltersActive ? (
                <button
                  type="button"
                  onClick={clearSummaryFilters}
                  className="self-start rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  Clear filters
                </button>
              ) : null}
              {visibleSummaryRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-14 text-center text-sm text-slate-500">
                  No patients match these filters.
                </div>
              ) : (
            <div
              className={`min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white ${
                summaryMenuCol || showSummaryColumnChooser || visibleSummaryRows.length <= 3 ? 'min-h-[12rem]' : ''
              }`}
            >
              <table className="w-full min-w-max border-collapse text-[11px] text-slate-700">
                <thead className="bg-slate-100">
                  <tr>{summaryListVisible.map((colId) => renderSummaryHeader(colId, false))}</tr>
                </thead>
                <tbody>
                  {visibleSummaryRows.map((row) => (
                    <tr
                      key={row.key}
                      className="cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                      onClick={() => openSummaryPatient(row.key)}
                    >
                      {summaryListVisible.map((colId) => (
                        <td
                          key={colId}
                          className={`px-2 py-1.5 ${SUMMARY_NUMERIC.has(colId) ? 'text-right tabular-nums' : ''}`}
                        >
                          {colId === 'patientName' ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                openSummaryPatient(row.key)
                              }}
                              className="max-w-[18rem] truncate text-left font-semibold text-indigo-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                            >
                              {row.patientName}
                            </button>
                          ) : colId === 'amount' ? (
                            moneyFixed(row.amount)
                          ) : (
                            row[colId]
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    {summaryListVisible.map((colId, index) => (
                      <td
                        key={colId}
                        className={`px-2 py-1.5 ${SUMMARY_NUMERIC.has(colId) ? 'text-right tabular-nums' : ''}`}
                      >
                        {colId === 'patientName' || (index === 0 && !summaryListVisible.includes('patientName'))
                          ? 'Total'
                          : colId === 'lines'
                            ? visibleSummaryRows.reduce((sum, row) => sum + row.lines, 0)
                            : colId === 'qty'
                              ? visibleSummaryRows.reduce((sum, row) => sum + row.qty, 0)
                              : colId === 'amount'
                                ? moneyFixed(visibleSummaryRows.reduce((sum, row) => sum + row.amount, 0))
                                : ''}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
              )}
            </>
          )}
          {!mapsLoading && !summaryPatientKey && visibleSummaryRows.length > 0 ? (
            <p className="text-[10px] text-slate-500">
              {visibleSummaryRows.length} patient{visibleSummaryRows.length === 1 ? '' : 's'} · click a patient to see that day’s line items · drag headers to reorder
            </p>
          ) : null}
        </div>
      ) : tab === 'daily' ? (
        <div className={`flex min-w-0 flex-col gap-3 ${selectedDailyRow ? 'pb-20' : ''}`}>
          {dailyExportError ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {dailyExportError}
            </div>
          ) : null}
          {mapsLoading ? (
            <div className="rounded-xl border border-slate-200 py-10 text-center text-sm text-slate-500">
              <span className="inline-flex items-center gap-2">
                <FiLoader className="h-4 w-4 animate-spin" aria-hidden />
                Loading mappings…
              </span>
            </div>
          ) : dailyRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-14 text-center text-sm text-slate-500">
              {dailySearchParam ? 'No mappings match this search.' : 'No mappings for this date.'}
            </div>
          ) : (
            <div
              className={`min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white ${
                showDailyColumnChooser || dailyRows.length <= 3 ? 'min-h-[12rem]' : ''
              }`}
            >
              <table className="w-full min-w-max border-collapse text-[11px] text-slate-700">
                <thead className="bg-slate-100">
                  <tr>
                    {dailyVisibleColumns.map((colId) => {
                      const locked = colId === 'actions' || colId === 'select'
                      return (
                        <th
                          key={colId}
                          draggable={!locked}
                          onDragStart={
                            locked
                              ? undefined
                              : (e) => {
                                  setDragDailyColId(colId)
                                  e.dataTransfer.effectAllowed = 'move'
                                }
                          }
                          onDragEnd={() => setDragDailyColId(null)}
                          onDragOver={
                            locked
                              ? undefined
                              : (e) => {
                                  if (!dragDailyColId || dragDailyColId === colId) return
                                  e.preventDefault()
                                  e.dataTransfer.dropEffect = 'move'
                                }
                          }
                          onDrop={
                            locked
                              ? undefined
                              : (e) => {
                                  e.preventDefault()
                                  setDailyColumnOrder((prev) =>
                                    reorderDailyColumns(prev, dragDailyColId, colId)
                                  )
                                  setDragDailyColId(null)
                                }
                          }
                          className={`whitespace-nowrap px-1.5 py-1.5 text-left font-semibold text-slate-800 ${
                            locked ? '' : 'cursor-grab active:cursor-grabbing'
                          } ${dragDailyColId === colId ? 'bg-indigo-50' : ''}`}
                        >
                          {colId === 'select' ? (
                            <span className="sr-only">Select row</span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              {!locked ? (
                                <span className="text-slate-400" aria-hidden>
                                  ⋮
                                </span>
                              ) : null}
                              {DAILY_COLUMN_LABEL[colId] || colId}
                            </span>
                          )}
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {dailyRows.map((row) => {
                    const selected = selectedDailyId != null && String(selectedDailyId) === String(row.id)
                    return (
                    <tr
                      key={row.id}
                      className={`border-t border-slate-100 hover:bg-slate-50/80 ${
                        selected ? 'bg-indigo-50/70' : ''
                      }`}
                    >
                      {dailyVisibleColumns.map((colId) => (
                        <td
                          key={colId}
                          className={`max-w-[14rem] truncate px-1.5 py-1.5 align-middle ${
                            DAILY_MONEY_COLS.has(colId) ? 'tabular-nums' : ''
                          }`}
                          title={
                            colId === 'actions' || colId === 'select'
                              ? undefined
                              : dailyCellText(row, colId)
                          }
                        >
                          {colId === 'select' ? (
                            <input
                              type="radio"
                              name="rb-daily-share"
                              checked={selected}
                              onClick={() => {
                                if (selected) {
                                  selectedDailyIdRef.current = null
                                  setSelectedDailyId(null)
                                  setWhatsAppFile(null)
                                }
                              }}
                              onChange={() => {
                                selectedDailyIdRef.current = row.id
                                setSelectedDailyId(row.id)
                                setDailyExportError('')
                                setWhatsAppFile(null)
                                prepareDailyWhatsAppFile(row).catch(() => setWhatsAppFile(null))
                              }}
                              className="h-3.5 w-3.5 accent-indigo-600"
                              aria-label={
                                selected
                                  ? `Unselect mapping for ${row.patientName || row.patient_name || row.id}`
                                  : `Select mapping for ${row.patientName || row.patient_name || row.id}`
                              }
                            />
                          ) : colId === 'actions' ? (
                            <button
                              type="button"
                              onClick={() => removeMap(row.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                              aria-label={`Remove mapping for ${row.patientName || row.patient_name || row.id}`}
                            >
                              <FiTrash2 className="h-3.5 w-3.5" />
                            </button>
                          ) : colId === 'invoice_status' && row.invoice_status ? (
                            <span
                              className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                String(row.invoice_status).toUpperCase() === 'DRAFT'
                                  ? 'bg-amber-50 text-amber-800'
                                  : String(row.invoice_status).toUpperCase() === 'ISSUED'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {row.invoice_status}
                            </span>
                          ) : (
                            dailyCellDisplay(row, colId)
                          )}
                        </td>
                      ))}
                    </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!mapsLoading && dailyRows.length > 0 ? (
            <p className="text-[10px] text-slate-500">
              {dailyRows.length} mapping{dailyRows.length === 1 ? '' : 's'} · select one row for WhatsApp · drag
              column headers to reorder · Column Chooser toggles visibility
            </p>
          ) : null}
          {selectedDailyRow ? (
            <div
              className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white px-3 py-2 shadow-md"
              role="region"
              aria-label="Selected mapping actions"
            >
              <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2">
                <p className="mr-auto min-w-0 truncate text-xs text-slate-600">
                  Selected{' '}
                  <span className="font-semibold text-slate-900">
                    {selectedDailyRow.patientName || selectedDailyRow.patient_name || 'mapping'}
                  </span>
                </p>
                {dailyExportError ? (
                  <p className="w-full text-xs text-rose-700 sm:w-auto" role="alert">
                    {dailyExportError}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={openDailyWhatsApp}
                  disabled={whatsAppSending}
                  className={`${toolbarAction} border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}
                  aria-label="Share selected mapping on WhatsApp"
                >
                  {whatsAppSending && whatsAppSource === 'daily' ? (
                    <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <FaWhatsapp className="h-3.5 w-3.5" aria-hidden />
                  )}
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={exportDailyPdf}
                  className={`${toolbarAction} border border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700`}
                  aria-label="Export PDF"
                >
                  PDF
                </button>
                <button
                  type="button"
                  onClick={exportDailyExcel}
                  className={`${toolbarAction} border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800`}
                  aria-label="Export Excel"
                >
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectedDailyIdRef.current = null
                    setSelectedDailyId(null)
                    setWhatsAppFile(null)
                  }}
                  className={`${toolbarAction} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
                >
                  Clear
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            {monthEndCustom ? (
              <>
                <div className="w-full max-w-[11rem]">
                  <label htmlFor="rb-custom-from" className={labelClass}>
                    From
                  </label>
                  <input
                    id="rb-custom-from"
                    type="date"
                    value={customFrom}
                    max={customTo || undefined}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className={fieldClass}
                  />
                </div>
                <div className="w-full max-w-[11rem]">
                  <label htmlFor="rb-custom-to" className={labelClass}>
                    To
                  </label>
                  <input
                    id="rb-custom-to"
                    type="date"
                    value={customTo}
                    min={customFrom || undefined}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className={fieldClass}
                  />
                </div>
              </>
            ) : (
              <div className="w-full max-w-[12rem]">
                <label htmlFor="rb-inv-month" className={labelClass}>
                  Month
                </label>
                <input
                  id="rb-inv-month"
                  type="month"
                  value={invoiceMonth}
                  onChange={(e) => setInvoiceMonth(e.target.value)}
                  className={fieldClass}
                />
              </div>
            )}
            <div className="min-w-[14rem] flex-1">
              <SearchPick
                label="Patient"
                required
                value={invoicePatient?.id}
                displayValue={invoicePatient?.name || ''}
                options={patients}
                loading={patientsLoading}
                hasMore={Boolean(patientNext)}
                onSearch={searchPatients}
                onLoadMore={loadMorePatients}
                onChange={(p) => setInvoicePatient(p)}
                placeholder="Search patient"
                getOptionLabel={(p) => p.name}
                getOptionHint={(p) => String(p.code || '')}
              />
            </div>
            <button
              type="button"
              className={btnSecondary}
              disabled={
                !invoicePatient ||
                invoiceLoading ||
                customInvoicesLoading ||
                (monthEndCustom && (!customFrom || !customTo || customTo < customFrom))
              }
              onClick={() => (monthEndCustom ? loadCustomInvoices() : loadMonthEndInvoice())}
            >
              {invoiceLoading ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              Refresh
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={!invoicePatient}
              onClick={clearMonthEndPatient}
            >
              Clear
            </button>
            <div className="relative" ref={invChooserRef}>
              <button
                type="button"
                onClick={() => setShowInvColumnChooser((prev) => !prev)}
                disabled={!invoiceLines.length}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-expanded={showInvColumnChooser}
              >
                Column Chooser
              </button>
              {showInvColumnChooser ? (
                <div
                  className="absolute left-0 top-full z-50 mt-1 max-h-72 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
                  role="dialog"
                  aria-label="Column chooser"
                >
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Columns
                  </p>
                  <div className="space-y-0.5">
                    {invColumnOrder.map((colId) => (
                      <label
                        key={colId}
                        className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={invColumnVisibility[colId] !== false}
                          onChange={() =>
                            setInvColumnVisibility((prev) => ({
                              ...prev,
                              [colId]: !(prev[colId] !== false),
                            }))
                          }
                        />
                        <span>{INV_COLUMN_LABEL[colId] || colId}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className={btnSecondary}
              disabled={!invoicePatient || !invoiceLines.length || issuing || voiding || monthEndCustom}
              onClick={onIssueMonthEnd}
            >
              {issuing ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              Issue
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              disabled={
                !invoicePatient ||
                invoiceRecordId == null ||
                invoiceRecordId === '' ||
                invoiceAlreadyVoided ||
                issuing ||
                voiding
              }
              onClick={() => setVoidConfirmOpen(true)}
            >
              {voiding ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              Void
            </button>
            <button
              type="button"
              className={btnSecondary}
              disabled={!canRecordPayment || issuing || voiding || paying}
              onClick={openRecordPayment}
            >
              Record payment
            </button>
          </div>

          {invExportError ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
              {invExportError}
            </div>
          ) : null}

          {monthEndCustom ? (
            !customFrom || !customTo ? (
              <EmptyState title="Select a date range" description="Choose From and To dates for the custom summary." />
            ) : customTo < customFrom ? (
              <EmptyState title="Check the date range" description="To date must be on or after the From date." />
            ) : !invoicePatient ? (
              <EmptyState title="Select a patient…" description="Custom summary requires a patient and a date range." />
            ) : customInvoicesLoading ? (
              <LoadingState label="Loading mappings for this date range…" />
            ) : customInvoicesError ? (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
                <p>{customInvoicesError}</p>
                <button
                  type="button"
                  className="mt-2 rounded-md border border-rose-300 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  onClick={loadCustomInvoices}
                >
                  Retry
                </button>
              </div>
            ) : customInvoices.length === 0 ? (
              <EmptyState
                title="No mappings in this date range"
                description={`No resource mappings for this patient from ${customFrom} to ${customTo}.`}
              />
            ) : (
              <div className="flex min-w-0 flex-col gap-2">
                <div className="min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full min-w-max border-collapse text-left text-[11px] text-slate-700">
                    <thead className="bg-slate-100">
                      <tr>
                        <th className="px-1.5 py-1.5 font-semibold text-slate-800">Date</th>
                        <th className="px-1.5 py-1.5 font-semibold text-slate-800">Resource</th>
                        <th className="px-1.5 py-1.5 font-semibold text-slate-800">Variant</th>
                        <th className="px-1.5 py-1.5 text-right font-semibold text-slate-800">Qty</th>
                        <th className="px-1.5 py-1.5 text-right font-semibold text-slate-800">Amount</th>
                        <th className="px-1.5 py-1.5 font-semibold text-slate-800">Invoice #</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customInvoices.map((row) => {
                        const invoiceId = typeof row.invoice === 'object' ? row.invoice?.id : row.invoice ?? row.invoice_id
                        const selected = customSelectedId != null && invoiceId != null && String(customSelectedId) === String(invoiceId)
                        return (
                          <tr
                            key={String(row.id)}
                            className={`border-t border-slate-100 hover:bg-slate-50/80 ${selected ? 'bg-indigo-50' : ''}`}
                          >
                            <td className="px-1.5 py-1.5">{String(row.date || '').slice(0, 10) || '—'}</td>
                            <td className="px-1.5 py-1.5">{row.resource_name || row.description || '—'}</td>
                            <td className="px-1.5 py-1.5">{row.resource_variant_label || row.specification || '—'}</td>
                            <td className="px-1.5 py-1.5 text-right tabular-nums">{row.quantity ?? '—'}</td>
                            <td className="px-1.5 py-1.5 text-right tabular-nums">{moneyFixed(row.amount)}</td>
                            <td className="px-1.5 py-1.5">
                              {invoiceId != null && invoiceId !== '' ? (
                                <button
                                  type="button"
                                  className="font-semibold text-indigo-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                                  onClick={() => openCustomInvoice(row)}
                                >
                                  {row.invoice_number || invoiceId}
                                </button>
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
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <p>
                    {customInvoiceCount} mapping{customInvoiceCount === 1 ? '' : 's'} · page {customInvoicePage}
                  </p>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className={btnSecondary}
                      disabled={customInvoicePage <= 1 || customInvoicesLoading}
                      onClick={() => setCustomInvoicePage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className={btnSecondary}
                      disabled={customInvoicePage * 20 >= customInvoiceCount || customInvoicesLoading}
                      onClick={() => setCustomInvoicePage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
                {!customSelectedId ? (
                  <p className="text-[11px] text-slate-500">Select an invoice number to see its lines.</p>
                ) : null}
              </div>
            )
          ) : null}

          {monthEndCustom && customSelectedId ? (
            invoiceLoading ? (
              <LoadingState label="Loading invoice…" />
            ) : invoiceLines.length === 0 ? (
              <EmptyState title="No lines on this invoice" description="This invoice has no resource lines to show." />
            ) : null
          ) : null}

          {monthEndCustom && !(customSelectedId && !invoiceLoading && invoiceLines.length > 0) ? null : !invoicePatient ? (
            <EmptyState title="Select a patient…" description="Month End Summary requires a patient first." />
          ) : invoiceLoading ? (
            <LoadingState label="Loading Month End Summary…" />
          ) : invoiceLines.length === 0 ? (
            <EmptyState
              title={`No usage for this patient in ${invoiceMonth}.`}
              description="Map resources on daily dates within this month to build the invoice."
            />
          ) : (
            <div className="flex min-w-0 flex-col gap-3">
              {invoiceData ? (
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 text-[11px] text-slate-700 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Invoice #</p>
                    <p className="font-semibold text-slate-900">{invoiceData.invoice_number || '—'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Status</p>
                    <span
                      className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        invoiceStatus === 'DRAFT'
                          ? 'bg-amber-50 text-amber-800'
                          : invoiceStatus === 'ISSUED'
                            ? 'bg-emerald-50 text-emerald-800'
                            : invoiceAlreadyVoided
                              ? 'bg-rose-50 text-rose-800'
                              : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {invoiceData.status || '—'}
                    </span>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Patient</p>
                    <p className="font-medium text-slate-900">{invoiceData.patient_name || invoicePatient?.name || '—'}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Period</p>
                    <p>
                      {(invoiceData.billing_period?.period_start || invoiceData.period_start || '').toString().slice(0, 10) || '—'}
                      {' → '}
                      {(invoiceData.billing_period?.period_end || invoiceData.period_end || '').toString().slice(0, 10) || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Issue / Due</p>
                    <p>
                      {invoiceData.issue_date || '—'} / {invoiceData.due_date || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">State</p>
                    <p>
                      {invoiceData.state || '—'}
                      {invoiceData.state_code ? ` (${invoiceData.state_code})` : ''}
                      {invoiceData.is_interstate ? ' · Interstate' : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Subtotal</p>
                    <p className="tabular-nums">{moneyFixed(invoiceData.subtotal)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Taxable</p>
                    <p className="tabular-nums">{moneyFixed(invoiceData.taxable_amount)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">CGST / SGST / IGST</p>
                    <p className="tabular-nums">
                      {moneyFixed(invoiceData.cgst_amount)} / {moneyFixed(invoiceData.sgst_amount)} /{' '}
                      {moneyFixed(invoiceData.igst_amount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Tax</p>
                    <p className="tabular-nums">{moneyFixed(invoiceData.tax_amount)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Paid / Remaining</p>
                    <p className="tabular-nums">
                      {moneyFixed(invoiceData.paid_amount)} / {moneyFixed(invoiceData.remaining_amount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Total</p>
                    <p className="text-sm font-bold tabular-nums text-slate-900">{moneyFixed(invoiceTotal)}</p>
                  </div>
                </div>
              ) : null}

              <div
                className={`min-w-0 max-w-full overflow-x-auto rounded-xl border border-slate-200 bg-white ${
                  showInvColumnChooser || invoiceLines.length <= 2 ? 'min-h-[12rem]' : ''
                }`}
              >
                <table className="w-full min-w-max border-collapse text-left text-[11px] text-slate-700">
                  <thead className="bg-slate-100">
                    <tr>
                      {invVisibleColumns.map((colId) => (
                        <th
                          key={colId}
                          draggable
                          onDragStart={(e) => {
                            setDragInvColId(colId)
                            e.dataTransfer.effectAllowed = 'move'
                          }}
                          onDragEnd={() => setDragInvColId(null)}
                          onDragOver={(e) => {
                            if (!dragInvColId || dragInvColId === colId) return
                            e.preventDefault()
                            e.dataTransfer.dropEffect = 'move'
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            setInvColumnOrder((prev) => reorderInvColumns(prev, dragInvColId, colId))
                            setDragInvColId(null)
                          }}
                          className={`cursor-grab whitespace-nowrap px-1.5 py-1.5 text-left font-semibold text-slate-800 active:cursor-grabbing ${
                            dragInvColId === colId ? 'bg-indigo-50' : ''
                          }`}
                        >
                          <span className="inline-flex items-center gap-1">
                            <span className="text-slate-400" aria-hidden>
                              ⋮
                            </span>
                            {INV_COLUMN_LABEL[colId] || colId}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceLines.map((l) => (
                      <tr key={l.id} className="border-t border-slate-100 hover:bg-slate-50/80">
                        {invVisibleColumns.map((colId) => (
                          <td
                            key={colId}
                            className={`max-w-[14rem] truncate px-1.5 py-1.5 align-middle ${
                              INV_MONEY_COLS.has(colId) ? 'tabular-nums' : ''
                            }`}
                            title={invCellText(l, colId)}
                          >
                            {invCellDisplay(l, colId)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50">
                      <td
                        colSpan={Math.max(invVisibleColumns.length, 1)}
                        className="px-1.5 py-2 text-right text-xs text-slate-700"
                      >
                        <span className="mr-3 font-semibold">Invoice total</span>
                        <span className="text-sm font-bold tabular-nums text-slate-900">
                          {moneyFixed(invoiceTotal)}
                        </span>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="text-[10px] text-slate-500">
                {invoiceLines.length} line{invoiceLines.length === 1 ? '' : 's'} · drag headers to reorder · Column
                Chooser toggles visibility
              </p>
            </div>
          )}
        </div>
      )}

      {/* Map resource modal — exact overlay */}
      {modalOpen
        ? (
          <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-slate-900/40 p-3 sm:items-center" role="presentation">
            <button
              type="button"
              className="absolute inset-0 cursor-default"
              aria-label="Close"
              onClick={() => setModalOpen(false)}
              onMouseDown={(e) => e.preventDefault()}
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="rb-map-title"
              className="relative z-10 flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="border-b border-slate-100 px-4 py-3">
                <h3 id="rb-map-title" className="text-base font-semibold text-slate-900">
                  Map resource
                </h3>
              </div>
              <form id="rb-map-form" onSubmit={onSaveMap} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {formError ? <StatusBanner type="error">{formError}</StatusBanner> : null}
                <div>
                  <label htmlFor="rb-map-date" className={labelClass}>
                    Date *
                  </label>
                  <input
                    id="rb-map-date"
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))}
                    className={fieldClass}
                    required
                  />
                </div>
                <SearchPick
                  label="Patient"
                  required
                  value={form.patientId}
                  displayValue={form.patientName}
                  options={patients}
                  loading={patientsLoading}
                  hasMore={Boolean(patientNext)}
                  onSearch={searchPatients}
                  onLoadMore={loadMorePatients}
                  onChange={(p) =>
                    setForm((prev) => ({
                      ...prev,
                      patientId: p.id,
                      patientName: p.name,
                      patientCode: p.code || p.id,
                    }))
                  }
                  placeholder="Search name / ID"
                  getOptionLabel={(p) => p.name}
                  getOptionHint={(p) => String(p.code || '')}
                />
                <div>
                  <p className={labelClass}>Catalog source *</p>
                  <div
                    role="tablist"
                    aria-label="Resource catalog source"
                    className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1"
                  >
                    {MAP_SOURCES.map((src) => {
                      const active = form.resourceSource === src.key
                      return (
                        <button
                          key={src.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setMapSource(src.key)}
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
                </div>
                <div>
                  <label htmlFor="rb-map-resource" className={labelClass}>
                    Resource *
                  </label>
                  {form.resourceSource === 'zoho' ? (
                    <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
                      Zoho catalog is not wired yet. Switch to Wix or Custom API to map a resource.
                    </p>
                  ) : (
                    <select
                      id="rb-map-resource"
                      value={
                        form.resourceId
                          ? resourceSelectValue({
                              source: form.resourceSource,
                              id: form.resourceId,
                            })
                          : ''
                      }
                      onChange={(e) => {
                        const { source, id } = parseResourceSelectValue(e.target.value)
                        const r = resources.find(
                          (x) => x.source === source && String(x.id) === String(id)
                        )
                        if (r) onResourcePick(r)
                      }}
                      className={fieldClass}
                      required
                    >
                      <option value="">Select resource</option>
                      {resourcesForSource.map((r) => (
                        <option key={resourceSelectValue(r)} value={resourceSelectValue(r)}>
                          {resourceOptionLabel(r)}
                        </option>
                      ))}
                    </select>
                  )}
                  {form.resourceSource !== 'zoho' && resourcesForSource.length === 0 ? (
                    <p className="mt-1 text-[11px] text-slate-500">
                      No {form.resourceSource === 'wix' ? 'Wix' : 'Custom API'} resources loaded.
                    </p>
                  ) : null}
                </div>
                {(variants.length > 0 || variantsLoading) && (
                  <div>
                    <label htmlFor="rb-map-variant" className={labelClass}>
                      Variant
                    </label>
                    {variantsLoading ? (
                      <p className="text-xs text-slate-500">
                        <FiLoader className="mr-1 inline h-3 w-3 animate-spin" /> Loading variants…
                      </p>
                    ) : (
                      <select
                        id="rb-map-variant"
                        value={form.variantId}
                        onChange={(e) => {
                          const v =
                            variants.find((x) => String(x.id) === e.target.value) ||
                            variants[Number(e.target.value)]
                          setForm((prev) => ({
                            ...prev,
                            variantId: e.target.value,
                            variantLabel: variantChoiceLabel(v),
                            rate: v?.price != null ? String(v.price) : prev.rate,
                          }))
                        }}
                        className={fieldClass}
                      >
                        <option value="">Select variant</option>
                        {variants.map((v, i) => {
                          const label = variantChoiceLabel(v)
                          return (
                            <option key={v.id || i} value={v.id || String(i)}>
                              {label}
                              {v.price != null ? ` · ${money(v.price)}` : ''}
                            </option>
                          )
                        })}
                      </select>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="rb-map-qty" className={labelClass}>
                      Qty *
                    </label>
                    <input
                      id="rb-map-qty"
                      type="number"
                      min="1"
                      step="1"
                      value={form.qty}
                      onChange={(e) => setForm((p) => ({ ...p, qty: e.target.value }))}
                      className={fieldClass}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="rb-map-rate" className={labelClass}>
                      Unit rate *
                    </label>
                    <input
                      id="rb-map-rate"
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.rate}
                      onChange={(e) => setForm((p) => ({ ...p, rate: e.target.value }))}
                      className={fieldClass}
                      required
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="rb-map-uom" className={labelClass}>
                    UOM
                  </label>
                  <select
                    id="rb-map-uom"
                    value={form.uom}
                    onChange={(e) => setForm((p) => ({ ...p, uom: e.target.value }))}
                    className={fieldClass}
                  >
                    {UOM_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <p className={labelClass}>GST</p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="rb-map-gst-type" className="sr-only">
                        GST type
                      </label>
                      <select
                        id="rb-map-gst-type"
                        value={form.gstType}
                        onChange={(e) => {
                          const nextType = e.target.value
                          setForm((p) => ({
                            ...p,
                            gstType: nextType,
                            // Keep 0 selected when switching type
                            gstRateValue: '0',
                          }))
                        }}
                        className={fieldClass}
                      >
                        <option value="cgst_sgst">CGST + SGST</option>
                        <option value="igst">IGST</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="rb-map-gst-rate" className="sr-only">
                        GST rate
                      </label>
                      <select
                        id="rb-map-gst-rate"
                        value={form.gstRateValue}
                        onChange={(e) => setForm((p) => ({ ...p, gstRateValue: e.target.value }))}
                        className={fieldClass}
                      >
                        {(form.gstType === 'igst' ? IGST_RATE_OPTIONS : CGST_SGST_RATE_OPTIONS).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
                <div>
                  <label htmlFor="rb-map-note" className={labelClass}>
                    Note
                  </label>
                  <input
                    id="rb-map-note"
                    value={form.note}
                    onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                  <p>
                    Taxable: <span className="font-semibold">{money(totals.subtotal)}</span>
                  </p>
                  <p>
                    CGST ({totals.cgstRate}%): {money(totals.cgstAmt)} · SGST ({totals.sgstRate}%):{' '}
                    {money(totals.sgstAmt)} · IGST ({totals.igstRate}%): {money(totals.igstAmt)}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    Line total: <span className="text-indigo-700">{money(totals.total)}</span>
                  </p>
                </div>
              </form>
              <div className="flex justify-end gap-2 border-t border-slate-100 px-4 py-3">
                <button type="button" className={btnSecondary} disabled={savingMap} onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  form="rb-map-form"
                  disabled={savingMap}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingMap ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                  Save mapping
                </button>
              </div>
            </div>
          </div>
        )
        : null}

      <Modal
        open={importOpen}
        onClose={closeImportModal}
        title="Import from Excel"
        description="Download the catalog template, fill daily resource usage, then upload the Excel file."
        labelledBy="rb-import-excel-title"
        footer={
          <>
            <button type="button" className={btnSecondary} onClick={closeImportModal} disabled={importing}>
              Close
            </button>
            <button
              type="button"
              className={`${btnPrimary} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50`}
              onClick={onImportExcel}
              disabled={!importFile || importing}
            >
              {importing ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FiUpload className="h-3.5 w-3.5" aria-hidden />}
              {importing ? 'Importing…' : 'Import'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-2">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              Required columns
            </p>
            <ul className="space-y-0.5 text-[11px] leading-snug text-slate-600">
              <li>• Download the template first and keep its column headers</li>
              <li>• Resource / Variant IDs must be integer catalog PKs (not Wix UUIDs)</li>
              <li>• Imported rows appear in Daily Detailed Info after a successful upload</li>
            </ul>
          </div>
          <button
            type="button"
            onClick={onDownloadImportTemplate}
            disabled={downloadingTemplate || importing}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {downloadingTemplate ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {downloadingTemplate ? 'Downloading…' : 'Download Excel template'}
          </button>
          <div>
            <label htmlFor="rb-import-excel-file" className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-600">
              Upload file
            </label>
            <input
              ref={importFileRef}
              id="rb-import-excel-file"
              type="file"
              accept={IMPORT_EXCEL_ACCEPT}
              onChange={onImportFilePick}
              disabled={importing}
              className="block w-full cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 file:mr-2 file:rounded file:border-0 file:bg-indigo-600 file:px-2 file:py-1 file:text-[11px] file:font-semibold file:text-white hover:file:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            />
            {importFile ? (
              <p className="mt-1 truncate text-[11px] text-slate-600" title={importFile.name}>
                Selected: {importFile.name}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-slate-500">Accepts .xlsx or .xls.</p>
            )}
          </div>
          {importError ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2" role="alert">
              <p className="text-xs font-medium text-rose-700">{importError}</p>
            </div>
          ) : null}
          {importInfo ? (
            <div className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-2" role="status">
              <p className="text-xs font-medium text-blue-800">{importInfo}</p>
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={pdfOpen}
        onClose={() => !paymentOpen && !whatsAppOpen && setPdfOpen(false)}
        title="Invoice PDF editor"
        size="full"
        footer={
          <>
            <button type="button" className={btnSecondary} onClick={() => setPdfOpen(false)}>
              Close
            </button>
            <button type="button" className={btnPrimary} onClick={printMonthEndInvoice}>
              Print
            </button>
          </>
        }
      >
        <div className="grid max-h-[75vh] gap-4 lg:grid-cols-2">
          <div className="min-h-0 overflow-y-auto">
            <InvoiceDocumentPreview
              org={{
                name: pdfDraft.orgName,
                logoUrl: pdfDraft.logoUrl,
                email: pdfDraft.email,
                phone: pdfDraft.phone,
                gstin: pdfDraft.gstin || invoiceData?.gstin,
              }}
              invoice={{
                number: pdfDraft.invoiceNumber,
                date: invoiceData?.issue_date || monthEndDate(invoiceMonth),
                ref: pdfDraft.ref,
                due: pdfDraft.due,
                status: invoiceData?.status || '',
                period: pdfDraft.ref,
              }}
              billTo={{
                name: invoiceData?.patient_name || invoiceData?.customer_name || invoicePatient?.name,
                code: invoicePatient?.code || invoiceData?.patient,
                email: invoiceData?.buyer_email || '',
                address: invoiceData?.address || '',
                state: invoiceData?.state || '',
                state_code: invoiceData?.state_code || '',
                gstin: invoiceData?.gstin || '',
              }}
              lines={invoiceLines}
              columns={RESOURCE_INVOICE_PRINT_COLUMNS}
              totals={{
                subtotal: invoiceData?.subtotal,
                taxable_amount: invoiceData?.taxable_amount,
                cgst_amount: invoiceData?.cgst_amount,
                sgst_amount: invoiceData?.sgst_amount,
                igst_amount: invoiceData?.igst_amount,
                tax_amount: invoiceData?.tax_amount,
                paid_amount: invoiceData?.paid_amount,
                remaining_amount: invoiceData?.remaining_amount,
                total_amount: invoiceTotal,
              }}
              notes={pdfDraft.notes}
              terms={pdfDraft.terms}
              showLead={false}
              showComplianceBadges
              statusLabel="Resource booking invoice"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={btnGhost}
              disabled={!invoiceRecordId || invoiceAlreadyVoided || whatsAppSending || preparingInvoiceWhatsApp}
              onClick={openInvoiceWhatsApp}
            >
              {(whatsAppSending && whatsAppSource === 'invoice') || preparingInvoiceWhatsApp ? (
                  <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <FaWhatsapp className="h-3.5 w-3.5" aria-hidden />
                )}
                WhatsApp
              </button>
              <a className={btnGhost} href={`mailto:${SITE_EMAIL}?subject=${encodeURIComponent(pdfDraft.invoiceNumber || 'Invoice')}`}>
                Email
              </a>
              <button
                type="button"
                className={btnGhost}
                disabled={!canRecordPayment || paying}
                onClick={openRecordPayment}
              >
                Record payment
              </button>
            </div>
          </div>
          <div className="min-h-0 space-y-3 overflow-y-auto pr-1">
            <div>
              <p className={labelClass}>Logo</p>
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5">
                {pdfDraft.logoUrl ? (
                  <img
                    src={pdfDraft.logoUrl}
                    alt="Invoice logo preview"
                    className="h-14 w-14 rounded-md border border-slate-200 bg-white object-contain"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-[10px] text-slate-400">
                    No logo
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <input
                    ref={logoFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    id="rb-pdf-logo-upload"
                    onChange={onPdfLogoUpload}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <label
                      htmlFor="rb-pdf-logo-upload"
                      className={`${btnSecondary} cursor-pointer`}
                    >
                      Upload logo
                    </label>
                    <button type="button" className={btnGhost} onClick={resetPdfLogo}>
                      Reset default
                    </button>
                  </div>
                  <p className="truncate text-[10px] text-slate-500">
                    {pdfDraft.logoFileName
                      ? `Uploaded: ${pdfDraft.logoFileName}`
                      : 'PNG, JPG, or WebP · max 2 MB · shows in preview & print'}
                  </p>
                </div>
              </div>
              <label htmlFor="rb-pdf-logo-url" className={`${labelClass} mt-2`}>
                Or logo URL
              </label>
              <input
                id="rb-pdf-logo-url"
                className={fieldClass}
                value={pdfDraft.logoUrl?.startsWith('data:') ? '' : pdfDraft.logoUrl}
                placeholder="/logoVaishnavi.png or https://…"
                onChange={(e) =>
                  setPdfDraft((d) => ({
                    ...d,
                    logoUrl: e.target.value,
                    logoFileName: '',
                  }))
                }
              />
            </div>
            <div>
              <label className={labelClass}>Organization</label>
              <input
                className={fieldClass}
                value={pdfDraft.orgName}
                onChange={(e) => setPdfDraft((d) => ({ ...d, orgName: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelClass}>Email</label>
                <input
                  className={fieldClass}
                  value={pdfDraft.email}
                  onChange={(e) => setPdfDraft((d) => ({ ...d, email: e.target.value }))}
                />
              </div>
              <div>
                <label className={labelClass}>Phone</label>
                <input
                  className={fieldClass}
                  value={pdfDraft.phone}
                  onChange={(e) => setPdfDraft((d) => ({ ...d, phone: e.target.value }))}
                />
              </div>
            </div>
            <div>
              <label className={labelClass}>GSTIN</label>
              <input
                className={fieldClass}
                value={pdfDraft.gstin}
                onChange={(e) => setPdfDraft((d) => ({ ...d, gstin: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelClass}>Invoice #</label>
                <input
                  className={fieldClass}
                  value={pdfDraft.invoiceNumber}
                  onChange={(e) => setPdfDraft((d) => ({ ...d, invoiceNumber: e.target.value }))}
                />
              </div>
              <div>
                <label className={labelClass}>Ref</label>
                <input
                  className={fieldClass}
                  value={pdfDraft.ref}
                  onChange={(e) => setPdfDraft((d) => ({ ...d, ref: e.target.value }))}
                />
              </div>
            </div>
            <div>
              <label className={labelClass}>Due</label>
              <input
                type="date"
                className={fieldClass}
                value={pdfDraft.due}
                onChange={(e) => setPdfDraft((d) => ({ ...d, due: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>Notes</label>
              <textarea
                rows={2}
                className={fieldClass}
                value={pdfDraft.notes}
                onChange={(e) => setPdfDraft((d) => ({ ...d, notes: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>Terms</label>
              <textarea
                rows={2}
                className={fieldClass}
                value={pdfDraft.terms}
                onChange={(e) => setPdfDraft((d) => ({ ...d, terms: e.target.value }))}
              />
            </div>
          </div>
        </div>
      </Modal>
      <Modal
        open={whatsAppOpen}
        onClose={closeWhatsAppModal}
        title="Send invoice on WhatsApp"
        description={
          whatsAppSource === 'invoice'
            ? 'The cumulative month-end invoice PDF is attached and sent to this mobile number.'
            : whatsAppSource === 'summary'
              ? `A PDF of ${summaryPatientRows.length} line item${summaryPatientRows.length === 1 ? '' : 's'}${
                  summaryPatient?.patientName ? ` for ${summaryPatient.patientName}` : ''
                }${
                  summaryPatient ? `, ${moneyFixed(summaryPatient.amount)}` : ''
                } is attached and sent to this mobile number.`
              : `A PDF of the selected mapping${
                  selectedDailyRow
                    ? ` (${selectedDailyRow.resource_name || selectedDailyRow.itemName || 'item'}, ${moneyFixed(selectedDailyRow.amount)})`
                    : ''
                } is attached and sent to this mobile number.`
        }
        labelledBy="rb-whatsapp-title"
        footer={
          <>
            <button type="button" className={btnSecondary} disabled={whatsAppSending} onClick={closeWhatsAppModal}>
              Cancel
            </button>
            <button
              type="button"
              className={`${btnPrimary} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50`}
              disabled={whatsAppSending}
              onClick={submitWhatsApp}
            >
              {whatsAppSending ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {whatsAppSending ? 'Sending…' : 'Send WhatsApp'}
            </button>
          </>
        }
      >
        <div className="space-y-2">
          <label htmlFor="rb-whatsapp-phone" className={labelClass}>
            Mobile number
          </label>
          <input
            id="rb-whatsapp-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            className={fieldClass}
            value={whatsAppPhone}
            onChange={(e) => {
              setWhatsAppPhone(e.target.value)
              setWhatsAppError('')
            }}
            placeholder="10-digit mobile"
            disabled={whatsAppSending}
            aria-invalid={Boolean(whatsAppError)}
            aria-describedby={whatsAppError ? 'rb-whatsapp-error' : 'rb-whatsapp-help'}
          />
          <p id="rb-whatsapp-help" className="text-[11px] text-slate-500">
            10-digit Indian number, with or without +91.
            {whatsAppFile?.name ? ` Attached PDF: ${whatsAppFile.name}` : ' Preparing invoice PDF…'}
          </p>
          {(whatsAppSource === 'daily' || whatsAppSource === 'summary') && whatsAppFile ? (
            <button
              type="button"
              className="text-xs font-semibold text-indigo-700 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              onClick={() => {
                const url = URL.createObjectURL(whatsAppFile)
                window.open(url, '_blank', 'noopener,noreferrer')
              }}
            >
              View PDF
            </button>
          ) : null}
          {whatsAppError ? (
            <div
              id="rb-whatsapp-error"
              className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700"
              role="alert"
            >
              {whatsAppError}
            </div>
          ) : null}
        </div>
      </Modal>
      <Modal
        open={Boolean(whatsAppSuccess)}
        onClose={() => setWhatsAppSuccess('')}
        title="WhatsApp sent"
        labelledBy="rb-whatsapp-success-title"
        footer={
          <button
            type="button"
            className={`${btnPrimary} inline-flex items-center gap-1.5`}
            onClick={() => setWhatsAppSuccess('')}
            autoFocus
          >
            OK
          </button>
        }
      >
        <p className="text-sm text-slate-700">{whatsAppSuccess}</p>
      </Modal>
      <Modal
        open={paymentOpen}
        onClose={closeRecordPayment}
        title="Record payment"
        description={
          invoiceData?.invoice_number
            ? `Invoice ${invoiceData.invoice_number} · remaining ${money(invoiceRemaining)}`
            : `Remaining ${money(invoiceRemaining)}`
        }
        labelledBy="rb-record-payment-title"
        footer={
          <>
            <button type="button" className={btnSecondary} disabled={paying} onClick={closeRecordPayment}>
              Cancel
            </button>
            <button
              type="button"
              className={`${btnPrimary} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50`}
              disabled={paying}
              onClick={onRecordPayment}
            >
              {paying ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {paying ? 'Saving…' : 'Record payment'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className={labelClass} htmlFor="rb-pay-amount">
              Amount
            </label>
            <input
              id="rb-pay-amount"
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              className={fieldClass}
              value={paymentForm.amount}
              onChange={(e) => setPaymentForm((prev) => ({ ...prev, amount: e.target.value }))}
              disabled={paying}
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="rb-pay-method">
              Method
            </label>
            <select
              id="rb-pay-method"
              className={fieldClass}
              value={paymentForm.method}
              onChange={(e) => setPaymentForm((prev) => ({ ...prev, method: e.target.value }))}
              disabled={paying}
            >
              {RESOURCE_PAYMENT_METHODS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="rb-pay-reference">
              Reference
            </label>
            <input
              id="rb-pay-reference"
              type="text"
              className={fieldClass}
              value={paymentForm.reference}
              onChange={(e) => setPaymentForm((prev) => ({ ...prev, reference: e.target.value }))}
              disabled={paying}
              autoComplete="off"
            />
          </div>
          {paymentError ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2" role="alert">
              <p className="text-xs font-medium text-rose-700">{paymentError}</p>
            </div>
          ) : null}
        </div>
      </Modal>
      <ConfirmDialog
        open={voidConfirmOpen}
        onClose={() => !voiding && setVoidConfirmOpen(false)}
        onConfirm={onVoidMonthEnd}
        title="Void invoice"
        message={`Void invoice ${invoiceData?.invoice_number || ''}? This cannot be undone.`}
        confirmLabel="Void invoice"
        loading={voiding}
      />
    </div>
  )
}
