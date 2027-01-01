import axios from 'axios'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

function authHeaders(extra = {}) {
  const accessToken = localStorage.getItem('access_token')
  if (!accessToken) return { ...extra }
  return { Authorization: `Bearer ${accessToken}`, ...extra }
}

function listFrom(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.data?.results)) return payload.data.results
  if (Array.isArray(payload?.resources)) return payload.resources
  return []
}

/** Venue options labelled by locality, or by full name when two venues share one. */
export async function listVenueOptions() {
  const res = await axios.get(`${base()}/api/catalog/venues/dropdown/`, { headers: authHeaders() })
  const venues = listFrom(res.data)
  const localityOf = (venue) => String(venue.locality || '').trim()
  return venues
    .map((venue) => {
      const locality = localityOf(venue)
      const unique = locality && venues.filter((row) => localityOf(row) === locality).length === 1
      return {
        id: String(venue.id),
        name: unique ? locality : venue.name || `Venue ${venue.id}`,
        venueName: venue.name || locality || `Venue ${venue.id}`,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

function money2(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n.toFixed(2) : '0.00'
}

function variantLabel(v) {
  if (!v) return ''
  const direct = String(v.label || '').trim()
  if (direct && direct.toLowerCase() !== 'default') return direct
  if (v.specification && String(v.specification).trim().toLowerCase() !== 'default') {
    return String(v.specification).trim()
  }
  const ov = v.option_values
  if (ov && typeof ov === 'object' && !Array.isArray(ov)) {
    const type = ov.Type || ov.type || ov.Size || ov.size
    const qty = ov.Quantity || ov.quantity
    if (type || qty) {
      const text = [type, qty].filter(Boolean).join(' / ')
      if (text.toLowerCase() !== 'default') return text
    }
    const fromOptions = Object.entries(ov)
      .filter(([k, val]) => val && !/^wix/i.test(k))
      .map(([, val]) => val)
      .join(' / ')
    if (fromOptions && fromOptions.toLowerCase() !== 'default') return fromOptions
  }
  if (Array.isArray(v.choices)) {
    const fromChoices = v.choices
      .map((c) => c.choiceName || c.choice_name || c.name)
      .filter(Boolean)
      .join(' / ')
    if (fromChoices) return fromChoices
  }
  const named = String(v.name || '').trim()
  if (named && named.toLowerCase() !== 'default') return named
  return direct || named || `Variant ${v.id || ''}`
}

function normalizeVariant(v) {
  if (!v) return null
  return {
    ...v,
    id: v.id,
    price: v.price ?? v.unit_price ?? '',
    compareAtPrice: v.compare_at_price ?? v.compareAtPrice ?? '',
    totalQuantity: v.total_quantity ?? v.totalQuantity ?? 0,
    availableQuantity: v.available_quantity ?? v.availableQuantity ?? 0,
    isActive: v.is_active !== false,
    label: variantLabel(v),
    option_values: v.option_values || {},
  }
}

function normalizeResource(r) {
  if (!r) return null
  const variants = Array.isArray(r.variants) ? r.variants.map(normalizeVariant).filter(Boolean) : []
  const hasVariants = variants.length > 0 || Boolean(r.has_variants ?? r.hasVariants)
  const resourceAvailable = Number(r.available_quantity ?? r.availableQuantity) || 0
  const resourceTotal = Number(r.total_quantity ?? r.totalQuantity) || 0
  const holder =
    variants.find((variant) => {
      const type = String(variant.option_values?.Type || '').trim().toLowerCase()
      return !type || type === 'default'
    }) || (variants.length === 1 ? variants[0] : null)
  if (holder) {
    const otherAvailable = variants.reduce((sum, variant) => sum + (variant === holder ? 0 : Number(variant.availableQuantity) || 0), 0)
    const otherTotal = variants.reduce((sum, variant) => sum + (variant === holder ? 0 : Number(variant.totalQuantity) || 0), 0)
    if ((Number(holder.availableQuantity) || 0) === 0 && resourceAvailable > otherAvailable) {
      holder.availableQuantity = resourceAvailable - otherAvailable
      holder.available_quantity = holder.availableQuantity
    }
    if ((Number(holder.totalQuantity) || 0) === 0 && resourceTotal > otherTotal) {
      holder.totalQuantity = resourceTotal - otherTotal
      holder.total_quantity = holder.totalQuantity
    }
  }
  const prices = variants.map((v) => Number(v.price)).filter((n) => Number.isFinite(n))
  const rent = r.rent_price_per_unit_per_day
  const photo = Array.isArray(r.photos) ? r.photos.find((p) => p.is_primary) || r.photos[0] : null
  const price =
    prices.length > 0
      ? Math.min(...prices)
      : rent != null && rent !== ''
        ? rent
        : r.price ?? r.rate ?? ''
  const listed = Array.isArray(r.venues) ? r.venues[0] : null
  const venue = r.venue ?? (listed && typeof listed === 'object' ? listed.id : listed) ?? null
  const venueName = r.venue_name || (listed && typeof listed === 'object' ? listed.name : '') || ''
  const categoryName = typeof r.category === 'string' ? r.category : r.category?.name || ''
  return {
    ...r,
    id: r.id,
    name: r.name || r.title || `Resource ${r.id}`,
    brand: r.brand || '',
    category: categoryName,
    categoryId: r.categoryId ?? r.category_id ?? r.category?.id ?? null,
    reorderLevel: Number(r.reorderLevel ?? r.reorder_level) || 0,
    description: r.description || '',
    address: r.address || '',
    venue,
    venue_name: venueName,
    totalQuantity: r.total_quantity ?? r.totalQuantity ?? 0,
    availableQuantity: r.available_quantity ?? r.availableQuantity ?? 0,
    rentPrice: rent ?? '',
    price,
    priceMax: prices.length > 1 ? Math.max(...prices) : '',
    isActive: r.is_active !== false && r.is_deleted !== true,
    visible: typeof r.visible === 'boolean' ? r.visible : r.is_active !== false && r.is_deleted !== true,
    hasVariants,
    variants,
    tags: Array.isArray(r.tags) ? r.tags : [],
    photos: Array.isArray(r.photos) ? r.photos : [],
    imageUrl: photo?.url || photo?.image_url || photo?.image || r.image_url || r.imageUrl || '',
  }
}

function normalizeMapping(m) {
  if (!m) return null
  const resource = typeof m.resource === 'object' ? m.resource : null
  const patient = typeof m.patient === 'object' ? m.patient : null
  const variant = typeof m.resource_variant === 'object' ? m.resource_variant : null
  const qty = Number(m.quantity ?? m.qty) || 0
  const rate = Number(m.unit_price ?? m.rate) || 0
  const amount = Number(m.amount ?? m.total ?? qty * rate) || 0
  const patientName =
    patient
      ? [patient.first_name, patient.middle_name, patient.last_name].filter(Boolean).join(' ') ||
        patient.name ||
        `Patient #${patient.id}`
      : m.patient_name || `Patient #${m.patient}`
  const resourceName = resource?.name || m.resource_name || m.description || 'Resource'
  const variantLabelText =
    m.resource_variant_label ||
    (variant ? variantLabel(variant) : '') ||
    ''
  return {
    ...m,
    id: m.id,
    date: m.date,
    patientId: patient?.id ?? m.patient,
    patient: patient?.id ?? m.patient,
    patient_name: patientName,
    patientName,
    patientCode: patient?.patient_code || patient?.code || m.patient_code || m.patient,
    resourceId: resource?.id ?? m.resource,
    resource: resource?.id ?? m.resource,
    resource_name: resourceName,
    resourceName,
    variantId: variant?.id ?? m.resource_variant ?? null,
    resource_variant: variant?.id ?? m.resource_variant ?? null,
    resource_variant_label: variantLabelText,
    variantLabel: variantLabelText,
    qty,
    quantity: m.quantity ?? qty,
    rate,
    amount: m.amount ?? amount,
    note: m.description || m.note || '',
    kind: 'catalog',
    itemName: resourceName,
    description: m.description || '',
    specification: m.specification || variantLabelText,
    hsn_sac: m.hsn_sac || '9993',
    lead_time: m.lead_time || '',
    uom: m.uom || 'PCS',
    unit_price: rate,
    discount_percent: Number(m.discount_percent) || 0,
    discount_amount: Number(m.discount_amount) || 0,
    taxable_value: Number(m.taxable_value) || 0,
    gst_rate: Number(m.gst_rate) || 0,
    gstRate: Number(m.gst_rate) || 0,
    cgst_rate: Number(m.cgst_rate ?? m.cgst) || 0,
    sgst_rate: Number(m.sgst_rate ?? m.sgst) || 0,
    igst_rate: Number(m.igst_rate ?? m.igst) || 0,
    cgstRate: Number(m.cgst_rate ?? m.cgst) || 0,
    sgstRate: Number(m.sgst_rate ?? m.sgst) || 0,
    igstRate: Number(m.igst_rate ?? m.igst) || 0,
    cgst_amount: Number(m.cgst_amount) || 0,
    sgst_amount: Number(m.sgst_amount) || 0,
    igst_amount: Number(m.igst_amount) || 0,
    invoice: m.invoice ?? null,
    invoice_number: m.invoice_number || '',
    invoice_status: m.invoice_status || '',
    patientPhone:
      patient?.phone ||
      patient?.mobile_number ||
      patient?.patient_phone ||
      patient?.patient_phone_number ||
      m.patient_phone ||
      m.patient_phone_number ||
      m.phone ||
      '',
    line_type: m.line_type || 'resource',
    position: m.position ?? '',
    createdAt: m.created_at || m.createdAt || '',
  }
}

function friendly(err, fallback) {
  if (err?.response?.status === 413) return 'The invoice PDF is too large to send.'
  const data = err?.response?.data
  const rowErrors = Array.isArray(data?.errors)
    ? data.errors
        .map((item) => (typeof item === 'string' ? item : item?.message || item?.detail || ''))
        .filter(Boolean)
        .join(' ')
    : ''
  const raw =
    (typeof data?.detail === 'string' && data.detail) ||
    (typeof data?.message === 'string' && data.message) ||
    rowErrors ||
    (typeof data === 'string' && data) ||
    err?.message ||
    ''
  return String(raw).trim() || fallback
}

// ── Catalog Resources ───────────────────────────────────────────────

export async function listCatalogResources({
  page = 1,
  pageSize = 20,
  search = '',
  category = '',
  brand = '',
  tags = '',
  ordering = '',
  isActive,
} = {}) {
  const params = {
    page,
    page_size: pageSize,
    search: search || undefined,
    category: category || undefined,
    brand: brand || undefined,
    tags: tags || undefined,
    ordering: ordering || undefined,
  }
  if (isActive === true || isActive === false) params.is_active = isActive
  const { data } = await axios.get(`${base()}/api/catalog/resources/`, {
    headers: authHeaders(),
    params,
  })
  return {
    results: listFrom(data).map(normalizeResource),
    count: data?.count ?? listFrom(data).length,
    next: data?.next || null,
    previous: data?.previous || null,
  }
}

/** Every catalog resource that is not deleted, following `next` until the last page. */
export async function listAllCatalogResources({ category = '', brand = '' } = {}) {
  const rows = []
  let page = 1
  let next = true
  while (next) {
    const data = await listCatalogResources({ page, pageSize: 100, category, brand })
    rows.push(...data.results)
    next = Boolean(data.next) && data.results.length > 0
    page += 1
  }
  return rows.filter((row) => row.is_deleted !== true)
}

export async function getCatalogResource(id) {
  const { data } = await axios.get(`${base()}/api/catalog/resources/${id}/`, {
    headers: authHeaders(),
  })
  return normalizeResource(data)
}

export async function createCatalogResource(payload) {
  const { data } = await axios.post(`${base()}/api/catalog/resources/`, payload, {
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
  return normalizeResource(data)
}

export async function updateCatalogResource(id, payload) {
  const { data } = await axios.patch(`${base()}/api/catalog/resources/${id}/`, payload, {
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
  return normalizeResource(data)
}

/** Full replace including variants sync. */
export async function replaceCatalogResource(id, payload) {
  const { data } = await axios.put(`${base()}/api/catalog/resources/${id}/`, payload, {
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
  return normalizeResource(data)
}

/** Adds stock. Quantities are read-only on resources and variants; the server changes them from a receipt. */
export async function receiveStock({ resourceId, variantId, receipt, invoiceFile }) {
  const form = new FormData()
  form.append('receipt', JSON.stringify(receipt))
  if (invoiceFile) form.append('invoice_file', invoiceFile)
  const path = variantId ? `${resourceId}/variants/${variantId}/` : `${resourceId}/`
  await axios.patch(`${base()}/api/catalog/resources/${path}`, form, { headers: authHeaders() })
}

const toVendor = (row) => ({ id: String(row.id), name: row.name || `Vendor ${row.id}`, phone: row.phone || '', gstin: row.gstin || '' })

export async function listVendors() {
  const rows = []
  let page = 1
  let next = true
  while (next) {
    const { data } = await axios.get(`${base()}/api/catalog/vendors/`, {
      headers: authHeaders(),
      params: { page, page_size: 100 },
    })
    const list = listFrom(data)
    rows.push(...list)
    next = Boolean(data?.next) && list.length > 0
    page += 1
  }
  return rows.map(toVendor).sort((a, b) => a.name.localeCompare(b.name))
}

const toCategory = (row) => ({ id: String(row.id), name: row.name || `Category ${row.id}` })

export async function listResourceCategories() {
  const rows = []
  let page = 1
  let next = true
  while (next) {
    const { data } = await axios.get(`${base()}/api/catalog/resource-categories/`, {
      headers: authHeaders(),
      params: { page, page_size: 100 },
    })
    const list = listFrom(data)
    rows.push(...list)
    next = Boolean(data?.next) && list.length > 0
    page += 1
  }
  return rows.filter((row) => row?.id != null).map(toCategory).sort((a, b) => a.name.localeCompare(b.name))
}

export async function createResourceCategory({ name }) {
  const { data } = await axios.post(
    `${base()}/api/catalog/resource-categories/`,
    { name },
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  const row = data?.data || data
  if (row?.id == null) throw new Error('The server did not return the new category.')
  return toCategory(row)
}

export async function createVendor({ name, phone, gstin = '' }) {
  const { data } = await axios.post(
    `${base()}/api/catalog/vendors/`,
    { name, phone, gstin },
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return toVendor(data?.data || data)
}

export function variantWriteBody(v) {
  return {
    option_values: v.option_values || {
      Type: String(v.type || v.label || 'Default').trim() || 'Default',
      Quantity: String(v.qtyLabel || v.quantityLabel || '1').trim() || '1',
    },
    price: money2(v.price),
    compare_at_price: money2(v.compareAtPrice ?? v.compare_at_price ?? v.compare ?? 0),
    total_quantity: Number(v.totalQuantity ?? v.total_quantity ?? v.stock) || 0,
    available_quantity: Number(v.availableQuantity ?? v.available_quantity ?? v.stock) || 0,
    is_active: v.isActive !== false && v.is_active !== false,
  }
}

export async function deleteCatalogResource(id) {
  await axios.delete(`${base()}/api/catalog/resources/${id}/`, {
    headers: authHeaders(),
  })
}

async function blobErrorText(blob) {
  try {
    const text =
      blob instanceof Blob
        ? await blob.text()
        : blob instanceof ArrayBuffer
          ? new TextDecoder().decode(blob)
          : typeof blob === 'string'
            ? blob
            : ''
    if (!text) return ''
    const json = JSON.parse(text)
    return (
      (typeof json?.detail === 'string' && json.detail) ||
      (typeof json?.message === 'string' && json.message) ||
      ''
    )
  } catch {
    return ''
  }
}

function filenameFromDisposition(header, fallback) {
  const raw = String(header || '')
  const utf = /filename\*=UTF-8''([^;]+)/i.exec(raw)
  if (utf?.[1]) {
    try {
      return decodeURIComponent(utf[1].replace(/"/g, '').trim())
    } catch {
      /* use fallback match */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(raw)
  return (plain?.[1] || fallback).trim()
}

function bytesFrom(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  return null
}

function isExcelBytes(bytes) {
  if (!bytes || bytes.length < 2) return false
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
  const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf
  return zip || ole
}

function saveExcelBytes(bytes, filename) {
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function decodeBase64Excel(value) {
  const raw = String(value || '').replace(/^data:.*base64,/, '').trim()
  if (!raw) return null
  try {
    const binary = atob(raw)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return isExcelBytes(bytes) ? bytes : null
  } catch {
    return null
  }
}

function excelFromJson(payload) {
  if (!payload || typeof payload !== 'object') return null
  const candidates = [payload.file, payload.content, payload.data, payload.template, payload.workbook, payload.base64]
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const bytes = decodeBase64Excel(candidate)
      if (bytes) return bytes
    }
  }
  return null
}

function jsonFileUrl(payload) {
  if (!payload || typeof payload !== 'object') return ''
  const value = payload.url || payload.file_url || payload.download_url || payload.template_url
  return typeof value === 'string' ? value.trim() : ''
}

async function downloadXlsxTemplate(path, fallbackName, accept) {
  try {
    const response = await axios.get(`${base()}${path}`, {
      headers: authHeaders({ Accept: accept }),
      responseType: 'arraybuffer',
    })
    let bytes = bytesFrom(response.data)
    if (!isExcelBytes(bytes)) {
      const text = bytes ? new TextDecoder().decode(bytes) : ''
      let payload = null
      try {
        payload = text ? JSON.parse(text) : null
      } catch {
        payload = null
      }
      bytes = excelFromJson(payload)
      const fileUrl = jsonFileUrl(payload)
      if (!bytes && fileUrl) {
        const fileResponse = await axios.get(fileUrl, {
          headers: authHeaders({ Accept: accept }),
          responseType: 'arraybuffer',
        })
        bytes = bytesFrom(fileResponse.data)
      }
      if (!isExcelBytes(bytes)) {
        const message = await blobErrorText(response.data)
        throw new Error(message || 'Could not download the import template.')
      }
    }
    const filename = filenameFromDisposition(response.headers?.['content-disposition'], fallbackName)
    saveExcelBytes(bytes, filename)
  } catch (err) {
    const blobMessage = await blobErrorText(err?.response?.data)
    if (blobMessage) {
      const wrapped = new Error(blobMessage)
      wrapped.response = err.response
      throw wrapped
    }
    throw err
  }
}

/** GET /api/catalog/resources/bulk-import-template/ — Excel template download. */
export async function downloadCatalogResourcesBulkImportTemplate() {
  await downloadXlsxTemplate(
    '/api/catalog/resources/bulk-import-template/',
    'resource-bulk-import-template.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, */*'
  )
}

/** GET /api/billing/patient-resources/bulk-import-template/ — Daily Detailed Info Excel template. */
export async function downloadPatientResourcesBulkImportTemplate() {
  await downloadXlsxTemplate(
    '/api/billing/patient-resources/bulk-import-template/',
    'daily-patient-resource-import-template.xlsx',
    'application/json'
  )
}

/** POST /api/billing/patient-resources/bulk-import/ — JSON array of daily mapping rows. */
export async function importPatientResourcesJson(rows) {
  if (!Array.isArray(rows) || !rows.length) {
    throw new Error('Add at least one daily mapping row before importing.')
  }
  const { data } = await axios.post(`${base()}/api/billing/patient-resources/bulk-import/`, rows, {
    headers: authHeaders({ Accept: 'application/json', 'Content-Type': 'application/json' }),
  })
  return data
}

/** POST /api/catalog/resources/bulk-import/ — JSON array of products built from the edited preview. */
export async function importCatalogResourcesJson(products) {
  if (!Array.isArray(products) || !products.length) {
    throw new Error('Add at least one product row before importing.')
  }
  const { data } = await axios.post(`${base()}/api/catalog/resources/bulk-import/`, products, {
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
  return data
}

/**
 * POST /api/catalog/resources/bulk-import/
 * multipart: file, import_usage, dry_run; optional venue, service, category
 */
export async function importCatalogResourcesBulk({
  file,
  importUsage = true,
  dryRun = false,
  venue,
  service,
  category,
} = {}) {
  if (!file) throw new Error('Choose an Excel file to import.')
  const form = new FormData()
  form.append('file', file)
  form.append('import_usage', importUsage ? 'true' : 'false')
  form.append('dry_run', dryRun ? 'true' : 'false')
  if (venue != null && venue !== '') form.append('venue', String(venue))
  if (service != null && service !== '') form.append('service', String(service))
  if (category != null && category !== '') form.append('category', String(category))
  const { data } = await axios.post(`${base()}/api/catalog/resources/bulk-import/`, form, {
    headers: authHeaders(),
  })
  return data
}

/**
 * Upload a catalog photo for venue | service | resource.
 * multipart: entity_type, object_id, image, is_primary
 */
export async function uploadCatalogPhoto({
  entityType = 'resource',
  objectId,
  image,
  isPrimary = false,
} = {}) {
  if (!objectId) throw new Error('object_id is required to upload a photo.')
  if (!image) throw new Error('Choose an image file to upload.')
  const form = new FormData()
  form.append('entity_type', String(entityType || 'resource'))
  form.append('object_id', String(objectId))
  form.append('image', image)
  form.append('is_primary', isPrimary ? 'true' : 'false')
  const { data } = await axios.post(`${base()}/api/catalog/photos/upload/`, form, {
    headers: authHeaders(),
  })
  return data
}

export async function setPrimaryCatalogPhoto(photoId) {
  const { data } = await axios.patch(
    `${base()}/api/catalog/photos/${photoId}/set-primary/`,
    {},
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return data
}

export async function deleteCatalogPhoto(photoId) {
  await axios.delete(`${base()}/api/catalog/photos/${photoId}/`, {
    headers: authHeaders(),
  })
}

export async function listCatalogResourcesDropdown() {
  try {
    const { data } = await axios.get(`${base()}/api/catalog/resources/dropdown/`, {
      headers: authHeaders(),
    })
    const rows = listFrom(data).map(normalizeResource).filter(Boolean)
    if (rows.length) return rows
  } catch {
    // Dropdown can fail while the paginated catalog list still works.
  }
  const rows = await listAllCatalogResources()
  return rows.filter((row) => row.isActive !== false)
}

export async function listResourceVariants(resourceId, { page = 1, pageSize = 100 } = {}) {
  const { data } = await axios.get(`${base()}/api/catalog/resources/${resourceId}/variants/`, {
    headers: authHeaders(),
    params: { page, page_size: pageSize, is_active: true },
  })
  return listFrom(data).map(normalizeVariant)
}

export async function createResourceVariant(resourceId, payload) {
  const { data } = await axios.post(
    `${base()}/api/catalog/resources/${resourceId}/variants/`,
    payload,
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return normalizeVariant(data)
}

export async function updateResourceVariant(resourceId, variantId, payload) {
  const { data } = await axios.patch(
    `${base()}/api/catalog/resources/${resourceId}/variants/${variantId}/`,
    payload,
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return normalizeVariant(data)
}

export async function deleteResourceVariant(resourceId, variantId) {
  await axios.delete(`${base()}/api/catalog/resources/${resourceId}/variants/${variantId}/`, {
    headers: authHeaders(),
  })
}

export function buildCatalogResourceBody({
  name,
  brand = '',
  category = '',
  address = '',
  description = '',
  totalQuantity = 0,
  availableQuantity = 0,
  rentPrice = '0.00',
  tags = [],
  venue = null,
  service = null,
  variants = [],
  isActive = true,
  visible = isActive,
}) {
  return {
    name: String(name || '').trim(),
    brand: String(brand || '').trim(),
    category: String(category || '').trim(),
    address: String(address || '').trim(),
    description: String(description || '').trim(),
    total_quantity: Number(totalQuantity) || 0,
    available_quantity: Number(availableQuantity) || 0,
    rent_price_per_unit_per_day: money2(rentPrice),
    tags: Array.isArray(tags) ? tags : [],
    venue,
    service,
    is_active: isActive,
    visible: visible !== false,
    variants: (variants || []).map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      ...(v.sku ? { sku: v.sku } : {}),
      option_values: v.option_values || { Type: v.label || 'Default', Quantity: '1' },
      price: money2(v.price),
      compare_at_price: money2(v.compareAtPrice || v.compare_at_price || 0),
      total_quantity: Number(v.totalQuantity ?? v.total_quantity) || 0,
      available_quantity: Number(v.availableQuantity ?? v.available_quantity) || 0,
      is_active: v.isActive !== false && v.is_active !== false,
    })),
  }
}

// ── Patient resource mappings (Billing) ─────────────────────────────

export async function listPatientResources({
  page = 1,
  pageSize = 50,
  patient,
  resource,
  date,
  dateGte,
  dateLte,
  year,
  month,
  search,
  ordering = '-date',
} = {}) {
  const { data } = await axios.get(`${base()}/api/billing/patient-resources/`, {
    headers: authHeaders(),
    params: {
      page,
      page_size: pageSize,
      patient: patient || undefined,
      resource: resource || undefined,
      date: date || undefined,
      date__gte: dateGte || undefined,
      date__lte: dateLte || undefined,
      year: year || undefined,
      month: month || undefined,
      search: search || undefined,
      ordering: ordering || undefined,
    },
  })
  return {
    results: listFrom(data).map(normalizeMapping),
    count: data?.count ?? listFrom(data).length,
    next: data?.next || null,
  }
}

/** CARE billing FKs expect integer PKs (not Wix UUID strings). */
function toCatalogPk(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) {
    throw new Error('Catalog resource id must be a numeric primary key.')
  }
  return n
}

/**
 * Billing patient-resources only accepts CARE Catalog resource/variant PKs.
 * For Wix (UUID) products, find-or-create a linked catalog resource tagged `wix:{productId}`.
 */
export async function resolveBillingResourcePks({
  source,
  resourceId,
  variantId,
  resourceName = '',
  variantLabel = '',
  unitPrice = 0,
  wixProduct = null,
} = {}) {
  if (source === 'custom' || source === 'catalog') {
    return {
      resource: toCatalogPk(resourceId),
      resource_variant:
        variantId != null && variantId !== '' ? toCatalogPk(variantId) : null,
    }
  }

  if (source !== 'wix') {
    throw new Error('Only Wix and Custom API resources can be mapped right now.')
  }

  const wixTag = `wix:${resourceId}`
  let catalog = null

  try {
    const byTag = await listCatalogResources({ page: 1, pageSize: 40, tags: wixTag })
    catalog = (byTag.results || [])[0] || null
    if (!catalog) {
      const bySearch = await listCatalogResources({
        page: 1,
        pageSize: 40,
        search: String(resourceName || '').trim() || wixTag,
      })
      catalog =
        (bySearch.results || []).find((r) => (r.tags || []).includes(wixTag)) || null
    }
  } catch {
    catalog = null
  }

  if (!catalog) {
    try {
      const dropdown = await listCatalogResourcesDropdown()
      catalog = (dropdown || []).find((r) => (r.tags || []).includes(wixTag)) || null
    } catch {
      catalog = null
    }
  }

  const wixVariants = Array.isArray(wixProduct?.variants) ? wixProduct.variants : []
  const variantRows = (wixVariants.length ? wixVariants : [{ id: variantId, price: unitPrice, choices: [] }]).map(
    (v) => {
      const label =
        (v.choices || []).map((c) => c.choiceName || c.choice_name).filter(Boolean).join(' / ') ||
        v.label ||
        'Default'
      return {
        option_values: {
          Type: label,
          Quantity: '1',
          WixVariantId: String(v.id ?? ''),
        },
        price: v.price ?? unitPrice ?? 0,
        compareAtPrice: v.compareAtPrice ?? v.compare_at_price ?? 0,
        totalQuantity: Number(v.stockQuantity ?? v.available_quantity) || 0,
        availableQuantity: Number(v.stockQuantity ?? v.available_quantity) || 0,
        isActive: true,
      }
    }
  )

  if (!catalog) {
    catalog = await createCatalogResource(
      buildCatalogResourceBody({
        name: wixProduct?.name || resourceName || 'Wix resource',
        brand: wixProduct?.brand || 'Wix',
        category: 'Wix',
        address: '',
        description: `Synced from Wix product ${resourceId}`,
        totalQuantity: variantRows.reduce((s, v) => s + (Number(v.totalQuantity) || 0), 0),
        availableQuantity: variantRows.reduce((s, v) => s + (Number(v.availableQuantity) || 0), 0),
        rentPrice: unitPrice || wixProduct?.price || 0,
        tags: [wixTag, 'wix'],
        variants: variantRows,
      })
    )
  }

  let variants = Array.isArray(catalog.variants) ? catalog.variants : []
  if (!variants.length && catalog.id) {
    variants = await listResourceVariants(catalog.id).catch(() => [])
  }

  let matchedVariant = null
  if (variantId != null && variantId !== '') {
    matchedVariant =
      variants.find((v) => String(v.option_values?.WixVariantId || '') === String(variantId)) ||
      variants.find((v) => String(v.id) === String(variantId)) ||
      null
  }
  if (!matchedVariant && variantLabel) {
    const want = String(variantLabel).toLowerCase()
    matchedVariant =
      variants.find((v) => String(v.label || '').toLowerCase() === want) ||
      variants.find((v) => String(v.option_values?.Type || '').toLowerCase() === want) ||
      null
  }
  if (!matchedVariant && variants.length === 1) matchedVariant = variants[0]

  if (!matchedVariant && (variantId || variantLabel)) {
    matchedVariant = await createResourceVariant(
      catalog.id,
      variantWriteBody({
        option_values: {
          Type: variantLabel || 'Default',
          Quantity: '1',
          WixVariantId: String(variantId || ''),
        },
        price: unitPrice,
        compareAtPrice: 0,
        totalQuantity: 0,
        availableQuantity: 0,
        isActive: true,
      })
    )
  }

  return {
    resource: toCatalogPk(catalog.id),
    resource_variant: matchedVariant?.id != null ? toCatalogPk(matchedVariant.id) : null,
  }
}

export async function createPatientResource(payload) {
  const body = {
    patient: String(payload.patient),
    date: payload.date,
    resource: toCatalogPk(payload.resource),
    quantity: money2(payload.quantity),
    uom: String(payload.uom || 'PCS').toUpperCase(),
    unit_price: money2(payload.unit_price),
    discount_percent: money2(payload.discount_percent ?? 0),
    gst_rate: money2(payload.gst_rate ?? 0),
    hsn_sac: String(payload.hsn_sac || '9993'),
    specification: String(payload.specification || ''),
    description: String(payload.description || ''),
  }
  if (payload.cgst_rate != null && payload.cgst_rate !== '') body.cgst_rate = money2(payload.cgst_rate)
  if (payload.sgst_rate != null && payload.sgst_rate !== '') body.sgst_rate = money2(payload.sgst_rate)
  if (payload.igst_rate != null && payload.igst_rate !== '') body.igst_rate = money2(payload.igst_rate)
  if (payload.resource_variant != null && payload.resource_variant !== '') {
    body.resource_variant = toCatalogPk(payload.resource_variant)
  }
  const { data } = await axios.post(`${base()}/api/billing/patient-resources/`, body, {
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
  return normalizeMapping(data)
}

export async function deletePatientResource(id) {
  await axios.delete(`${base()}/api/billing/patient-resources/${id}/`, {
    headers: authHeaders(),
  })
}

// ── Resource invoices (Billing) ─────────────────────────────────────

export async function getMonthEndResourceInvoice({ patient, year, month, billingMonth, invoiceId } = {}) {
  const { data } = await axios.get(`${base()}/api/billing/resource-invoices/month-end/`, {
    headers: authHeaders(),
    params: {
      patient,
      year: year || undefined,
      month: month || undefined,
      billing_month: billingMonth || undefined,
      invoice_id: invoiceId || undefined,
    },
  })
  return data
}

export async function issueMonthEndResourceInvoice({ patient, billingMonth }) {
  const { data } = await axios.post(
    `${base()}/api/billing/resource-invoices/month-end/`,
    { patient: String(patient), billing_month: billingMonth },
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return data
}

/** POST /api/billing/resource-invoices/{id}/void/ with empty JSON body. */
export async function voidResourceInvoice(invoiceId) {
  if (invoiceId == null || invoiceId === '') {
    throw new Error('Invoice id is required to void.')
  }
  const { data } = await axios.post(
    `${base()}/api/billing/resource-invoices/${invoiceId}/void/`,
    {},
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return data
}

/** GET /api/billing/resource-invoices/{id}/ */
export async function getResourceInvoice(invoiceId) {
  if (invoiceId == null || invoiceId === '') {
    throw new Error('Invoice id is required.')
  }
  const { data } = await axios.get(`${base()}/api/billing/resource-invoices/${invoiceId}/`, {
    headers: authHeaders(),
  })
  return data?.data || data
}

/** GET /api/billing/patients/{id}/ — used to resolve the WhatsApp recipient phone. */
export async function getBillingPatient(patientId) {
  if (patientId == null || patientId === '') {
    throw new Error('Patient id is required.')
  }
  const { data } = await axios.get(`${base()}/api/billing/patients/${patientId}/`, {
    headers: authHeaders(),
  })
  return data?.data || data
}

/** POST /api/billing/resource-invoices/{id}/send-whatsapp/ multipart phone + PDF file. */
export async function sendResourceInvoiceWhatsApp(invoiceId, { phone, file } = {}) {
  if (invoiceId == null || invoiceId === '') {
    throw new Error('Invoice id is required to send WhatsApp.')
  }
  if (!file) {
    throw new Error('Invoice PDF is required to send WhatsApp.')
  }
  const form = new FormData()
  form.append('phone', String(phone || '').trim())
  form.append('file', file, file.name || 'invoice.pdf')
  const { data } = await axios.post(
    `${base()}/api/billing/resource-invoices/${invoiceId}/send-whatsapp/`,
    form,
    { headers: authHeaders() }
  )
  return data
}

/** POST /api/billing/resource-invoices/{id}/add_payment/ */
export async function addResourceInvoicePayment(invoiceId, { amount, method, reference } = {}) {
  if (invoiceId == null || invoiceId === '') {
    throw new Error('Invoice id is required to record payment.')
  }
  const { data } = await axios.post(
    `${base()}/api/billing/resource-invoices/${invoiceId}/add_payment/`,
    {
      amount: money2(amount),
      method: String(method || '').trim(),
      reference: String(reference || '').trim(),
    },
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return data
}

export async function listResourceInvoices({
  page = 1,
  pageSize = 40,
  patient,
  status,
  year,
  month,
  issueDateGte,
  issueDateLte,
  search,
  ordering,
} = {}) {
  const { data } = await axios.get(`${base()}/api/billing/resource-invoices/`, {
    headers: authHeaders(),
    params: {
      page,
      page_size: pageSize,
      patient: patient || undefined,
      status: status || undefined,
      year: year || undefined,
      month: month || undefined,
      issue_date__gte: issueDateGte || undefined,
      issue_date__lte: issueDateLte || undefined,
      search: search || undefined,
      ordering: ordering || undefined,
    },
  })
  return {
    results: listFrom(data),
    count: data?.count ?? listFrom(data).length,
    next: data?.next || null,
  }
}

export { money2, variantLabel, friendly as friendlyCareResourcesError, normalizeResource, normalizeVariant, normalizeMapping }
