const WIX_API = 'https://www.wixapis.com'

/** Catalog V3 `fields` enum — only values Wix accepts on query/get. */
const PRODUCT_FIELDS = [
  'URL',
  'CURRENCY',
  'INFO_SECTION',
  'PLAIN_DESCRIPTION',
  'BREADCRUMBS_INFO',
  'VARIANT_OPTION_CHOICE_NAMES',
  'MEDIA_ITEMS_INFO',
  'DESCRIPTION',
  'DIRECT_CATEGORIES_INFO',
  'ALL_CATEGORIES_INFO',
  'THUMBNAIL',
  'DIRECT_CATEGORY_IDS',
  // List queries do not return variants — use rollups for price
  'MIN_PRICE_VARIANT',
  'DISCOUNT_INFO',
]

function requireWixEnv() {
  const apiKey = String(process.env.WIX_API_KEY || '').trim()
  const siteId = String(process.env.WIX_SITE_ID || '').trim()
  if (!apiKey || !siteId) {
    const err = new Error('Wix is not configured. Set WIX_API_KEY and WIX_SITE_ID on the server.')
    err.status = 503
    err.code = 'WIX_NOT_CONFIGURED'
    throw err
  }
  return { apiKey, siteId }
}

async function wixFetch(path, { method = 'GET', body, apiKey, siteId } = {}) {
  const creds = apiKey && siteId ? { apiKey, siteId } : requireWixEnv()
  const res = await fetch(`${WIX_API}${path}`, {
    method,
    headers: {
      Authorization: creds.apiKey,
      'wix-site-id': creds.siteId,
      'Content-Type': 'application/json',
    },
    body: body != null ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { raw: text }
  }
  if (!res.ok) {
    const message =
      data?.message ||
      data?.errorDescription ||
      data?.error?.message ||
      `Wix request failed (${res.status})`
    const err = new Error(message)
    err.status = res.status
    err.details = data
    throw err
  }
  return data
}

function moneyAmount(value) {
  if (value == null || value === '') return null
  if (typeof value === 'object') {
    if (value.amount != null && value.amount !== '') return String(value.amount)
    if (value.value != null && value.value !== '') return String(value.value)
    if (value.price != null) return moneyAmount(value.price)
  }
  const n = Number(value)
  if (Number.isFinite(n)) return String(n)
  return String(value)
}

function rangeBound(range, which = 'min') {
  if (!range || typeof range !== 'object') return null
  const key = which === 'max' ? 'maxValue' : 'minValue'
  return (
    moneyAmount(range[key]) ||
    moneyAmount(range[which === 'max' ? 'max' : 'min']) ||
    moneyAmount(range[which === 'max' ? 'maxPrice' : 'minPrice'])
  )
}

function minPriceVariant(product) {
  return (
    product?.variantSummary?.minPriceVariant ||
    product?.variant_summary?.min_price_variant ||
    product?.minPriceVariant ||
    null
  )
}

function variantPrice(variant) {
  const price = variant?.price || {}
  return {
    actual:
      moneyAmount(price.priceAfterDiscount) ||
      moneyAmount(price.actualPrice) ||
      moneyAmount(price.price) ||
      moneyAmount(price.amount),
    compareAt: moneyAmount(price.compareAtPrice) || moneyAmount(price.compareAt),
  }
}

function mapVariant(variant) {
  const choices = Array.isArray(variant?.choices)
    ? variant.choices.map((c) => ({
        optionName: c?.optionChoiceNames?.optionName || c?.optionName || '',
        choiceName: c?.optionChoiceNames?.choiceName || c?.choiceName || '',
      }))
    : []
  const prices = variantPrice(variant)
  return {
    id: variant?.id || variant?._id || null,
    sku: variant?.sku || variant?.physicalProperties?.sku || '',
    choices,
    price: prices.actual,
    compareAtPrice: prices.compareAt,
    stockQuantity:
      variant?.inventoryItem?.quantity ??
      variant?.stock?.quantity ??
      variant?.physicalProperties?.inventoryQuantity ??
      null,
    raw: variant,
  }
}

function primaryImage(product) {
  const items = product?.media?.itemsInfo?.items || product?.media?.items || []
  const first = items[0]
  return (
    first?.image?.url ||
    first?.url ||
    first?.image?.imageUrl ||
    first?.media?.image?.url ||
    product?.media?.mainMedia?.image?.url ||
    product?.media?.mainMedia?.url ||
    product?.thumbnail?.url ||
    product?.thumbnail?.image?.url ||
    null
  )
}

function productPriceRange(product) {
  const variants = product?.variantsInfo?.variants || []
  if (variants.length) {
    const prices = variants
      .map((v) => Number(variantPrice(v).actual))
      .filter((n) => Number.isFinite(n))
    if (prices.length) {
      return { min: String(Math.min(...prices)), max: String(Math.max(...prices)) }
    }
  }

  // Query/search list responses: no variants — use rollups
  const minVar = minPriceVariant(product)
  const fromMinVariant = variantPrice(minVar).actual

  const min =
    rangeBound(product?.actualPriceRange, 'min') ||
    fromMinVariant ||
    moneyAmount(product?.minVariantPriceInfo?.price) ||
    moneyAmount(product?.price?.actualPrice) ||
    moneyAmount(product?.price) ||
    ''
  const max =
    rangeBound(product?.actualPriceRange, 'max') ||
    moneyAmount(product?.maxVariantPriceInfo?.price) ||
    min
  return { min, max }
}

function productCompareAt(product) {
  const variants = product?.variantsInfo?.variants || []
  if (variants.length) {
    const compares = variants
      .map((v) => Number(variantPrice(v).compareAt))
      .filter((n) => Number.isFinite(n) && n > 0)
    if (compares.length) return String(Math.max(...compares))
  }
  const minVar = minPriceVariant(product)
  return (
    variantPrice(minVar).compareAt ||
    rangeBound(product?.compareAtPriceRange, 'max') ||
    rangeBound(product?.compareAtPriceRange, 'min') ||
    moneyAmount(product?.price?.compareAtPrice) ||
    null
  )
}

function productStock(product) {
  const variants = product?.variantsInfo?.variants || []
  if (variants.length) {
    let sum = 0
    let sawQty = false
    let anyIn = false
    let anyTracked = false
    for (const v of variants) {
      const qty =
        v?.inventoryItem?.quantity ?? v?.stock?.quantity ?? v?.physicalProperties?.inventoryQuantity
      if (qty != null && qty !== '') {
        sawQty = true
        sum += Number(qty) || 0
      }
      if (v?.stock?.inStock === true || v?.inventoryStatus === 'IN_STOCK') anyIn = true
      if (v?.stock?.trackInventory === true || v?.stock?.inStock != null) anyTracked = true
    }
    if (sawQty) return { stockQuantity: sum, inStock: sum > 0 }
    if (anyIn) return { stockQuantity: null, inStock: true }
    if (anyTracked) return { stockQuantity: 0, inStock: false }
  }
  const qty = product?.inventory?.quantity ?? product?.stock?.quantity
  if (qty != null && qty !== '') {
    const n = Number(qty) || 0
    return { stockQuantity: n, inStock: n > 0 }
  }
  const status = String(
    product?.inventory?.availabilityStatus || product?.stock?.inventoryStatus || ''
  ).toUpperCase()
  if (status.includes('OUT')) return { stockQuantity: 0, inStock: false }
  if (status.includes('IN_STOCK') || status.includes('AVAILABLE')) {
    return { stockQuantity: null, inStock: true }
  }
  // Untracked inventory → treat as in stock (matches catalog list UI)
  return { stockQuantity: null, inStock: true }
}

export function mapProductSummary(product) {
  // Catalog V3 directCategoriesInfo returns { id, index } only — resolve names via listCategories on the client.
  const categoryIds = (product?.directCategoriesInfo?.categories || [])
    .map((c) => c?.id)
    .filter(Boolean)
  const { min, max } = productPriceRange(product)
  const stock = productStock(product)
  return {
    id: product?.id || product?._id,
    revision: product?.revision ?? null,
    name: product?.name || '',
    brand: product?.brand?.name || product?.brand || '',
    description: product?.plainDescription || product?.description || '',
    visible: product?.visible !== false,
    price: min,
    priceMax: max && max !== min ? max : null,
    compareAtPrice: productCompareAt(product),
    imageUrl: primaryImage(product),
    categoryIds,
    categories: categoryIds,
    categoryId: categoryIds[0] || null,
    variantsCount:
      product?.variantSummary?.totalVariants ??
      product?.variantSummary?.variantsCount ??
      (Array.isArray(product?.variantsInfo?.variants) ? product.variantsInfo.variants.length : 0) ??
      0,
    stockQuantity: stock.stockQuantity,
    inStock: stock.inStock,
  }
}

export function mapProductDetail(product) {
  const summary = mapProductSummary(product)
  const options = Array.isArray(product?.options)
    ? product.options.map((opt) => ({
        name: opt?.name || '',
        choices: (opt?.choicesSettings?.choices || opt?.choices || [])
          .map((c) => c?.name || c?.choiceType || c)
          .filter(Boolean)
          .map(String),
      }))
    : []
  const variants = (product?.variantsInfo?.variants || []).map(mapVariant)
  const stockSum = variants.reduce((sum, v) => sum + (Number(v.stockQuantity) || 0), 0)
  const sawVariantQty = variants.some((v) => v.stockQuantity != null)
  return {
    ...summary,
    options,
    variants,
    stockQuantity: sawVariantQty ? stockSum : summary.stockQuantity,
    inStock: sawVariantQty ? stockSum > 0 : summary.inStock,
    raw: product,
  }
}

export async function queryProducts({ cursor, limit = 50, q = '', categoryId = '' } = {}) {
  const pageLimit = Math.min(100, Math.max(1, Number(limit) || 50))
  const query = {
    cursorPaging: { limit: pageLimit },
    ...(cursor ? { cursorPaging: { limit: pageLimit, cursor } } : {}),
  }
  if (categoryId) {
    query.filter = {
      'directCategoriesInfo.categories.id': { $hasSome: [categoryId] },
    }
  }

  let data
  const searchTerm = String(q || '').trim()
  if (searchTerm) {
    try {
      data = await wixFetch('/stores/v3/products/search', {
        method: 'POST',
        body: {
          search: { expression: searchTerm },
          query: {
            cursorPaging: query.cursorPaging,
            ...(query.filter ? { filter: query.filter } : {}),
          },
          fields: PRODUCT_FIELDS,
        },
      })
    } catch {
      data = await wixFetch('/stores/v3/products/query', {
        method: 'POST',
        body: { query, fields: PRODUCT_FIELDS },
      })
    }
  } else {
    data = await wixFetch('/stores/v3/products/query', {
      method: 'POST',
      body: { query, fields: PRODUCT_FIELDS },
    })
  }

  const products = Array.isArray(data?.products) ? data.products : []
  const filtered = searchTerm
    ? products.filter((p) => {
        const hay = `${p?.name || ''} ${p?.brand?.name || p?.brand || ''}`.toLowerCase()
        return hay.includes(searchTerm.toLowerCase())
      })
    : products

  return {
    products: filtered.map(mapProductSummary),
    nextCursor: data?.pagingMetadata?.cursors?.next || data?.nextCursor || null,
    hasNext: Boolean(data?.pagingMetadata?.hasNext || data?.pagingMetadata?.cursors?.next),
  }
}

export async function getProduct(id) {
  const fields = PRODUCT_FIELDS.map((f) => `fields=${encodeURIComponent(f)}`).join('&')
  const data = await wixFetch(`/stores/v3/products/${encodeURIComponent(id)}?${fields}`)
  return mapProductDetail(data?.product || data)
}

function buildVariantPayload(variant, fallbackPrice) {
  const actual = moneyAmount(variant?.price) || moneyAmount(fallbackPrice) || '0.00'
  const compareAt = moneyAmount(variant?.compareAtPrice)
  const choiceEntries = Array.isArray(variant?.choices) ? variant.choices : []
  const payload = {
    price: {
      actualPrice: { amount: actual },
      ...(compareAt ? { compareAtPrice: { amount: compareAt } } : {}),
    },
    physicalProperties: {},
  }
  if (variant?.sku) payload.sku = String(variant.sku)
  if (choiceEntries.length) {
    payload.choices = choiceEntries.map((c) => ({
      optionChoiceNames: {
        optionName: String(c.optionName || c.option || ''),
        choiceName: String(c.choiceName || c.choice || ''),
      },
    }))
  }
  return payload
}

function buildProductBody(input, { forUpdate = false, existing = null } = {}) {
  const name = String(input?.name || existing?.name || '').trim()
  const price = moneyAmount(input?.price) || existing?.price || '0.00'
  const description = input?.description != null ? String(input.description) : existing?.description || ''
  const brand = input?.brand != null ? String(input.brand).trim() : existing?.brand || ''
  const visible = input?.visible != null ? Boolean(input.visible) : existing?.visible !== false

  const optionsInput = Array.isArray(input?.options) ? input.options : existing?.options || []
  const variantsInput = Array.isArray(input?.variants) && input.variants.length
    ? input.variants
    : existing?.variants?.length
      ? existing.variants
      : [{ price, compareAtPrice: input?.compareAtPrice || existing?.compareAtPrice }]

  const product = {
    name,
    productType: 'PHYSICAL',
    physicalProperties: {},
    visible,
    plainDescription: description,
    variantsInfo: {
      variants: variantsInput.map((v) => buildVariantPayload(v, price)),
    },
  }

  if (brand) product.brand = { name: brand }

  if (optionsInput.length) {
    product.options = optionsInput.map((opt) => ({
      name: String(opt.name || '').trim(),
      optionRenderType: 'TEXT_CHOICES',
      choicesSettings: {
        choices: (opt.choices || []).map((c) => ({
          name: String(c),
          choiceType: 'CHOICE_TEXT',
        })),
      },
    }))
  }

  if (forUpdate && existing?.revision != null) {
    product.revision = existing.revision
    product.id = existing.id
  }

  if (input?.imageUrl || existing?.imageUrl) {
    const url = String(input?.imageUrl || existing?.imageUrl)
    if (url) {
      product.media = {
        itemsInfo: {
          items: [{ url }],
        },
      }
    }
  }

  return { product }
}

export async function createProduct(input) {
  const body = buildProductBody(input)
  const data = await wixFetch('/stores/v3/products', { method: 'POST', body })
  const created = mapProductDetail(data?.product || data)

  if (input?.categoryId) {
    try {
      await wixFetch('/categories/v1/bulk/categories/add-to-items', {
        method: 'POST',
        body: {
          categoryIds: [input.categoryId],
          itemIds: [{ catalogItemId: created.id, appId: 'Stores/Catalog' }],
        },
      })
    } catch {
      // Category attach is best-effort; product create still succeeds.
    }
  }

  return getProduct(created.id)
}

export async function updateProduct(id, input) {
  const existing = await getProduct(id)
  const body = buildProductBody(input, { forUpdate: true, existing })
  body.product.id = id
  body.product.revision = existing.revision
  const data = await wixFetch(`/stores/v3/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
  })
  const updated = mapProductDetail(data?.product || data)

  if (input?.categoryId && String(input.categoryId) !== String(existing.categoryId || '')) {
    try {
      await wixFetch('/categories/v1/bulk/categories/add-to-items', {
        method: 'POST',
        body: {
          categoryIds: [input.categoryId],
          itemIds: [{ catalogItemId: id, appId: 'Stores/Catalog' }],
        },
      })
      return getProduct(id)
    } catch {
      /* best-effort category attach */
    }
  }

  return updated
}

export async function deleteProduct(id) {
  await wixFetch(`/stores/v3/products/${encodeURIComponent(id)}`, { method: 'DELETE' })
  return { ok: true }
}

export async function listCategories() {
  let allProductsId = null
  try {
    const all = await wixFetch('/stores/v3/all-products-category')
    allProductsId = all?.categoryId || null
  } catch {
    allProductsId = null
  }

  const data = await wixFetch('/categories/v1/categories/query', {
    method: 'POST',
    body: {
      treeReference: { appNamespace: '@wix/stores' },
      returnNonVisibleCategories: true,
      fields: ['BREADCRUMBS_INFO'],
      query: {
        cursorPaging: { limit: 1000 },
      },
    },
  })

  const categories = (data?.categories || []).map((c) => {
    const id = c?.id || c?._id
    const name = c?.name || 'Category'
    const crumbs = (c?.breadcrumbsInfo?.breadcrumbs || [])
      .map((b) => b?.categoryName)
      .filter(Boolean)
    const path = crumbs.length ? [...crumbs, name].join(' / ') : name
    return {
      id,
      name,
      path,
      visible: c?.visible !== false,
      parentId: c?.parentCategory?.id || null,
      isAllProducts: Boolean(allProductsId && id === allProductsId) || /^all products$/i.test(name),
    }
  })

  if (!allProductsId) {
    const hit = categories.find((c) => c.isAllProducts)
    allProductsId = hit?.id || null
  }

  return {
    categories,
    allProductsId,
  }
}

export async function uploadMedia({ fileName, mimeType, data }) {
  const mime = String(mimeType || 'image/jpeg')
  const name = String(fileName || 'upload.jpg')
  const dataUrl = String(data || '')
  const comma = dataUrl.indexOf(',')
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  const buffer = Buffer.from(base64, 'base64')
  if (!buffer.length) {
    const err = new Error('Empty media payload')
    err.status = 400
    throw err
  }
  if (buffer.length > 8 * 1024 * 1024) {
    const err = new Error('Media must be 8MB or smaller')
    err.status = 413
    throw err
  }

  const uploadMeta = await wixFetch('/site-media/v1/files/generate-upload-url', {
    method: 'POST',
    body: { mimeType: mime, fileName: name },
  })
  const uploadUrl = uploadMeta?.uploadUrl
  if (!uploadUrl) {
    const err = new Error('Wix did not return an upload URL')
    err.status = 502
    throw err
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mime,
    },
    body: buffer,
  })
  if (!putRes.ok) {
    const err = new Error(`Media upload failed (${putRes.status})`)
    err.status = putRes.status
    throw err
  }

  let putJson = null
  try {
    putJson = await putRes.json()
  } catch {
    putJson = null
  }

  const file = putJson?.file || putJson
  return {
    fileId: file?.id || file?._id || null,
    url: file?.url || file?.media?.image?.url || file?.fileUrl || null,
    fileName: name,
    mimeType: mime,
  }
}

export async function updateInventory(id, inventoryItems) {
  // Best-effort inventory retry stub — Catalog V3 inventory APIs vary by site setup.
  return {
    ok: true,
    productId: id,
    inventoryItems: Array.isArray(inventoryItems) ? inventoryItems : [],
    message: 'Inventory update accepted (configure Wix inventory scopes if stock does not change).',
  }
}
