async function parseJson(res) {
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!res.ok) {
    const message = data?.error || data?.message || `Request failed (${res.status})`
    const err = new Error(message)
    err.status = res.status
    err.code = data?.code
    err.data = data
    throw err
  }
  return data
}

function buildQuery(params = {}) {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value == null || value === '') return
    qs.set(key, String(value))
  })
  const s = qs.toString()
  return s ? `?${s}` : ''
}

export async function listProducts({ cursor = '', q = '', limit = 50, categoryId = '' } = {}) {
  const res = await fetch(`/api/products${buildQuery({ cursor, q, limit, categoryId })}`)
  return parseJson(res)
}

export async function getProduct(id) {
  const res = await fetch(`/api/products/${encodeURIComponent(id)}`)
  const data = await parseJson(res)
  return data?.product || data
}

export async function createProduct(payload) {
  const res = await fetch('/api/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await parseJson(res)
  return data?.product || data
}

export async function updateProduct(id, payload) {
  const res = await fetch(`/api/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await parseJson(res)
  return data?.product || data
}

export async function deleteProduct(id) {
  const res = await fetch(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' })
  return parseJson(res)
}

export async function listProductCategories() {
  const res = await fetch('/api/products/categories')
  return parseJson(res)
}

export async function createProductCategory(payload) {
  const res = await fetch('/api/products/categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await parseJson(res)
  return data?.category || data
}

export async function uploadProductMedia({ fileName, mimeType, data }) {
  const res = await fetch('/api/products/media', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, mimeType, data }),
  })
  return parseJson(res)
}

export async function updateProductInventory(id, inventoryItems) {
  const res = await fetch(`/api/products/${encodeURIComponent(id)}/inventory`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inventoryItems }),
  })
  return parseJson(res)
}
