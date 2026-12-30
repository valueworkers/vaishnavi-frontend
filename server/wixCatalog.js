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

function richTextToPlain(value) {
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
    averageBuyingPrice:
      moneyAmount(variant?.averageBuyingPrice) ||
      moneyAmount(variant?.costAndProfitData?.itemCost) ||
      moneyAmount(variant?.costAndProfitData?.cost) ||
      moneyAmount(variant?.cost) ||
      '',
    stockQuantity:
      variant?.inventoryItem?.quantity ??
      variant?.stock?.quantity ??
      variant?.physicalProperties?.inventoryQuantity ??
      null,
    inStock:
      typeof variant?.inventoryStatus?.inStock === 'boolean'
        ? variant.inventoryStatus.inStock
        : variant?.stock?.inStock === true
          ? true
          : null,
    visible: variant?.visible !== false,
    barcode: variant?.barcode || '',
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
    description: richTextToPlain(product?.plainDescription || product?.description || ''),
    visible: product?.visible !== false,
    price: min,
    priceMax: max && max !== min ? max : null,
    compareAtPrice: productCompareAt(product),
    imageUrl: primaryImage(product),
    categoryIds,
    categories: categoryIds,
    categoryId: categoryIds[0] || null,
    variantsCount:
      product?.variantSummary?.variantCount ??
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
    products: await attachListInventory(filtered.map(mapProductSummary)),
    nextCursor: data?.pagingMetadata?.cursors?.next || data?.nextCursor || null,
    hasNext: Boolean(data?.pagingMetadata?.hasNext || data?.pagingMetadata?.cursors?.next),
  }
}

async function queryInventoryItems(productIds) {
  const ids = [...new Set((productIds || []).filter(Boolean).map(String))]
  if (!ids.length) return []
  const items = []
  let cursor = null
  for (let page = 0; page < 5; page += 1) {
    const data = await wixFetch('/stores/v3/inventory-items/query', {
      method: 'POST',
      body: {
        query: {
          filter: { productId: { $in: ids } },
          cursorPaging: cursor ? { limit: 1000, cursor } : { limit: 1000 },
        },
      },
    })
    if (Array.isArray(data?.inventoryItems)) items.push(...data.inventoryItems)
    cursor = data?.pagingMetadata?.cursors?.next || null
    if (!cursor) break
  }
  return items
}

function stockNumber(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.round(n))
}

function inventoryInStock(item) {
  if (item?.inStock === true) return true
  return String(item?.availabilityStatus || '').toUpperCase().includes('IN_STOCK')
}

function stockFromInventory(items) {
  if (!items.length) return null
  const tracked = items.filter((item) => item?.trackQuantity === true || item?.quantity != null)
  if (tracked.length) {
    const sum = tracked.reduce((total, item) => total + (Number(item.quantity) || 0), 0)
    return { stockQuantity: sum, inStock: sum > 0 || items.some(inventoryInStock) }
  }
  return { stockQuantity: null, inStock: items.some(inventoryInStock) }
}

function applyInventoryToDetail(detail, items) {
  if (!items.length) return detail
  const byVariant = new Map()
  for (const item of items) {
    const variantId = String(item?.variantId || '')
    if (!variantId) continue
    const prev = byVariant.get(variantId) || { quantity: 0, sawQty: false, inStock: false }
    if (item.quantity != null && item.quantity !== '') {
      prev.sawQty = true
      prev.quantity += Number(item.quantity) || 0
    }
    if (inventoryInStock(item)) prev.inStock = true
    byVariant.set(variantId, prev)
  }
  const variants = (detail.variants || []).map((variant) => {
    const inv = byVariant.get(String(variant.id || ''))
    if (!inv) return variant
    return {
      ...variant,
      stockQuantity: inv.sawQty ? inv.quantity : variant.stockQuantity,
      inStock: inv.sawQty ? inv.quantity > 0 : inv.inStock,
    }
  })
  const stock = stockFromInventory(items)
  return { ...detail, variants, ...(stock || {}) }
}

async function attachListInventory(products) {
  try {
    const items = await queryInventoryItems(products.map((product) => product.id))
    const byProduct = new Map()
    for (const item of items) {
      const productId = String(item?.productId || '')
      if (!productId) continue
      if (!byProduct.has(productId)) byProduct.set(productId, [])
      byProduct.get(productId).push(item)
    }
    return products.map((product) => {
      const stock = stockFromInventory(byProduct.get(String(product.id)) || [])
      return stock ? { ...product, ...stock } : product
    })
  } catch {
    return products
  }
}

function requestedVariantStock(input, product) {
  const variants = Array.isArray(product?.variants) ? product.variants : []
  const inputVariants = Array.isArray(input?.variants) ? input.variants : []
  return variants
    .map((variant, idx) => {
      const match =
        inputVariants.find((row) => row?.id && String(row.id) === String(variant.id)) ||
        inputVariants.find(
          (row) => variantChoiceKey(row) && variantChoiceKey(row) === variantChoiceKey(variant)
        ) ||
        inputVariants[idx]
      const quantity = stockNumber(
        match?.stockQuantity ?? (variants.length === 1 ? input?.stockQuantity : null)
      )
      return { variantId: variant.id, quantity }
    })
    .filter((row) => row.variantId && row.quantity != null)
}

function inventoryWriteFailed(data) {
  return Number(data?.bulkActionMetadata?.totalFailures) > 0
}

async function applyProductStock(product, input) {
  const wanted = requestedVariantStock(input, product)
  if (!wanted.length) return

  let items = await queryInventoryItems([product.id])
  for (let attempt = 0; attempt < 3 && items.length < wanted.length; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    items = await queryInventoryItems([product.id])
  }

  const updates = []
  const creates = []
  for (const row of wanted) {
    const item = items.find((entry) => String(entry?.variantId) === String(row.variantId))
    if (item?.id && item.revision != null) {
      updates.push({
        inventoryItem: {
          id: item.id,
          revision: String(item.revision),
          quantity: row.quantity,
        },
      })
    } else {
      creates.push({
        productId: product.id,
        variantId: row.variantId,
        quantity: row.quantity,
      })
    }
  }

  if (updates.length) {
    const updated = await wixFetch('/stores/v3/bulk/inventory-items/update', {
      method: 'POST',
      body: { inventoryItems: updates, returnEntity: false, reason: 'MANUAL' },
    })
    if (inventoryWriteFailed(updated)) {
      const err = new Error('Product was saved, but stock could not be updated.')
      err.status = 502
      throw err
    }
  }

  if (creates.length) {
    const created = await wixFetch('/stores/v3/bulk/inventory-items/create', {
      method: 'POST',
      body: { inventoryItems: creates, returnEntity: false },
    })
    if (inventoryWriteFailed(created)) {
      const err = new Error('Product was saved, but stock could not be updated.')
      err.status = 502
      throw err
    }
  }
}

export async function getProduct(id) {
  const fields = PRODUCT_FIELDS.map((f) => `fields=${encodeURIComponent(f)}`).join('&')
  const data = await wixFetch(`/stores/v3/products/${encodeURIComponent(id)}?${fields}`)
  const detail = mapProductDetail(data?.product || data)
  try {
    return applyInventoryToDetail(detail, await queryInventoryItems([id]))
  } catch {
    return detail
  }
}

function choiceLabel(choice) {
  if (choice == null) return ''
  if (typeof choice === 'string' || typeof choice === 'number') return String(choice)
  return String(choice.name || choice.choiceName || choice.key || '')
}

function variantChoiceKey(variant) {
  const choices = Array.isArray(variant?.choices) ? variant.choices : []
  return choices
    .map((c) => {
      const optionName = c?.optionChoiceNames?.optionName || c?.optionName || c?.option || ''
      const choiceName = c?.optionChoiceNames?.choiceName || c?.choiceName || c?.choice || ''
      return `${optionName}=${choiceName}`
    })
    .sort()
    .join('|')
}

function findExistingVariant(variant, existingVariants) {
  if (!Array.isArray(existingVariants) || !existingVariants.length) return null
  if (variant?.id) {
    const byId = existingVariants.find((row) => String(row?.id) === String(variant.id))
    if (byId) return byId
  }
  const key = variantChoiceKey(variant)
  if (key) {
    const byChoices = existingVariants.find((row) => variantChoiceKey(row) === key)
    if (byChoices) return byChoices
  }
  if (!key && existingVariants.length === 1) return existingVariants[0]
  return null
}

function optionRenderType(existingOption) {
  return existingOption?.optionRenderType || 'TEXT_CHOICES'
}

function buildVariantPayload(variant, fallbackPrice, { existingVariant = null, renderTypeByOption = {}, productVisible = true, hasOptions = false } = {}) {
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
  const variantId = variant?.id || existingVariant?.id
  if (variantId) payload.id = variantId
  if (variant?.sku) payload.sku = String(variant.sku)
  if (!hasOptions) payload.visible = productVisible !== false
  else if (variant?.visible != null) payload.visible = Boolean(variant.visible)
  else if (existingVariant) payload.visible = existingVariant.visible !== false
  if (choiceEntries.length) {
    payload.choices = choiceEntries.map((c) => {
      const optionName = String(c.optionName || c.option || '')
      return {
        optionChoiceNames: {
          optionName,
          choiceName: String(c.choiceName || c.choice || ''),
          renderType: renderTypeByOption[optionName] || 'TEXT_CHOICES',
        },
      }
    })
  } else if (!hasOptions) {
    payload.choices = []
  }
  return payload
}

function buildProductBody(input, { forUpdate = false, existing = null } = {}) {
  const name = String(input?.name || existing?.name || '').trim()
  const price = moneyAmount(input?.price) || existing?.price || '0.00'
  const descriptionSource =
    input?.plainDescription != null
      ? input.plainDescription
      : input?.description != null
        ? input.description
        : existing?.description || ''
  const description = richTextToPlain(descriptionSource)
  const brand = input?.brand != null ? String(input.brand).trim() : existing?.brand || ''
  const visible = input?.visible != null ? Boolean(input.visible) : existing?.visible !== false
  const raw = existing?.raw || null
  const existingOptions = Array.isArray(raw?.options) ? raw.options : []
  const existingVariants = Array.isArray(existing?.variants) ? existing.variants : []

  const optionsInput = Array.isArray(input?.options) ? input.options : existing?.options || []
  const variantsInput = Array.isArray(input?.variants) && input.variants.length
    ? input.variants
    : existing?.variants?.length
      ? existing.variants
      : [{ price, compareAtPrice: input?.compareAtPrice || existing?.compareAtPrice }]

  const renderTypeByOption = {}
  optionsInput.forEach((opt) => {
    const nameKey = String(opt?.name || '').trim()
    const prev = existingOptions.find((row) => String(row?.name || '') === nameKey)
    if (nameKey) renderTypeByOption[nameKey] = optionRenderType(prev)
  })

  const product = {
    name,
    productType: 'PHYSICAL',
    physicalProperties: {},
    visible,
    plainDescription: description,
    variantsInfo: {
      variants: variantsInput.map((v) =>
        buildVariantPayload(v, price, {
          existingVariant: findExistingVariant(v, existingVariants),
          renderTypeByOption,
          productVisible: visible,
          hasOptions: optionsInput.length > 0,
        })
      ),
    },
  }

  if (brand) {
    const existingBrand = raw?.brand
    if (existingBrand?.id && String(existingBrand.name || '').trim().toLowerCase() === brand.toLowerCase()) {
      product.brand = { id: existingBrand.id }
    } else {
      product.brand = { name: brand }
    }
  }

  if (optionsInput.length) {
    product.options = optionsInput.map((opt) => {
      const optName = String(opt.name || '').trim()
      const prev = existingOptions.find((row) => String(row?.name || '') === optName)
      return {
        ...(prev?.id ? { id: prev.id } : {}),
        name: optName,
        optionRenderType: optionRenderType(prev),
        choicesSettings: {
          choices: (opt.choices || []).map((choice) => {
            const name = choiceLabel(choice)
            const prevChoice = (prev?.choicesSettings?.choices || []).find(
              (row) => String(row?.name || row?.key || '') === name
            )
            return {
              ...(prevChoice?.choiceId ? { choiceId: prevChoice.choiceId } : {}),
              name,
              choiceType: prevChoice?.choiceType || 'CHOICE_TEXT',
              ...(Array.isArray(prevChoice?.linkedMedia) && prevChoice.linkedMedia.length
                ? { linkedMedia: prevChoice.linkedMedia.map((item) => ({ id: item.id || item.image?.id })).filter((item) => item.id) }
                : {}),
            }
          }),
        },
      }
    })
  } else if (forUpdate) {
    // Wix ignores variantsInfo unless options is sent too. Simple products have none.
    product.options = []
  }

  if (forUpdate && existing?.revision != null) {
    product.revision = existing.revision
    product.id = existing.id
  }

  const nextImage = input?.imageUrl != null ? String(input.imageUrl) : String(existing?.imageUrl || '')
  const imageChanged = !forUpdate || nextImage !== String(existing?.imageUrl || '')
  if (imageChanged && nextImage) {
    product.media = {
      itemsInfo: {
        items: [{ url: nextImage }],
      },
    }
  }

  return { product }
}

const STORES_APP_ID = '215238eb-22a5-4c36-9e7b-e7c08025e04e'
const STORES_TREE = { appNamespace: '@wix/stores' }

function categoryItem(productId) {
  return { catalogItemId: productId, appId: STORES_APP_ID }
}

function categoryBulkFailed(data) {
  const failures = Array.isArray(data?.results)
    ? data.results.filter((row) => row?.itemMetadata?.success === false)
    : []
  if (!failures.length && !(Number(data?.bulkActionMetadata?.totalFailures) > 0)) return false
  return failures.some((row) => {
    const code = String(row?.itemMetadata?.error?.code || '')
    return code !== 'ALREADY_EXISTS' && code !== 'ITEM_NOT_IN_CATEGORY'
  }) || (!failures.length && Number(data?.bulkActionMetadata?.totalFailures) > 0)
}

async function addProductToCategory(productId, categoryId) {
  const data = await wixFetch(`/categories/v1/bulk/categories/${encodeURIComponent(categoryId)}/add-items`, {
    method: 'POST',
    body: {
      items: [categoryItem(productId)],
      treeReference: STORES_TREE,
    },
  })
  if (categoryBulkFailed(data)) {
    const err = new Error('Product was saved, but the category could not be updated.')
    err.status = 502
    throw err
  }
}

async function removeProductFromCategory(productId, categoryId) {
  const data = await wixFetch(`/categories/v1/bulk/categories/${encodeURIComponent(categoryId)}/remove-items`, {
    method: 'POST',
    body: {
      items: [categoryItem(productId)],
      treeReference: STORES_TREE,
    },
  })
  if (categoryBulkFailed(data)) {
    const err = new Error('Product was saved, but the category could not be updated.')
    err.status = 502
    throw err
  }
}

async function allProductsCategoryId() {
  try {
    const all = await wixFetch('/stores/v3/all-products-category')
    return all?.categoryId || null
  } catch {
    return null
  }
}

async function syncProductCategory(productId, nextCategoryId, previousIds = []) {
  const nextId = String(nextCategoryId || '').trim()
  if (!nextId) return
  const allId = await allProductsCategoryId()
  if (allId && nextId === String(allId)) return
  await addProductToCategory(productId, nextId)
  const removeIds = (previousIds || [])
    .map(String)
    .filter((id) => id && id !== nextId && id !== String(allId || ''))
  for (const id of removeIds) {
    await removeProductFromCategory(productId, id)
  }
}

export async function createProduct(input) {
  const body = buildProductBody(input)
  const data = await wixFetch('/stores/v3/products', { method: 'POST', body })
  const created = mapProductDetail(data?.product || data)

  if (input?.categoryId) {
    try {
      await syncProductCategory(created.id, input.categoryId)
    } catch (err) {
      if (err?.status === 502) throw err
      const wrapped = new Error('Product was saved, but the category could not be updated.')
      wrapped.status = 502
      throw wrapped
    }
  }

  const product = await getProduct(created.id)
  try {
    await applyProductStock(product, input)
  } catch (err) {
    if (err?.status === 502) throw err
    const wrapped = new Error('Product was saved, but stock could not be updated.')
    wrapped.status = 502
    throw wrapped
  }
  return getProduct(created.id)
}

export async function updateProduct(id, input) {
  const existing = await getProduct(id)
  const body = buildProductBody(input, { forUpdate: true, existing })
  body.product.id = id
  body.product.revision = existing.revision
  await wixFetch(`/stores/v3/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body,
  })

  if (input?.categoryId) {
    try {
      await syncProductCategory(id, input.categoryId, existing.categoryIds || [])
    } catch (err) {
      if (err?.status === 502) throw err
      const wrapped = new Error('Product was saved, but the category could not be updated.')
      wrapped.status = 502
      throw wrapped
    }
  }

  const product = await getProduct(id)
  try {
    await applyProductStock(product, input)
  } catch (err) {
    if (err?.status === 502) throw err
    const wrapped = new Error('Product was saved, but stock could not be updated.')
    wrapped.status = 502
    throw wrapped
  }
  return getProduct(id)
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

export async function createCategory(input) {
  const name = String(input?.name || '').trim()
  if (!name) {
    const err = new Error('Category name is required.')
    err.status = 400
    throw err
  }
  if (name.length > 80) {
    const err = new Error('Category name must be 80 characters or fewer.')
    err.status = 400
    throw err
  }

  const category = { name, visible: true }
  const parentId = String(input?.parentId || '').trim()
  if (parentId) category.parentCategory = { id: parentId }

  const data = await wixFetch('/categories/v1/categories', {
    method: 'POST',
    body: {
      category,
      treeReference: { appNamespace: '@wix/stores' },
    },
  })
  const created = data?.category || data
  const id = created?.id || created?._id
  if (!id) {
    const err = new Error('Category was created but no id was returned.')
    err.status = 502
    throw err
  }
  return {
    id,
    name: created?.name || name,
    path: created?.name || name,
    visible: created?.visible !== false,
    parentId: created?.parentCategory?.id || parentId || null,
    isAllProducts: false,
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
  const product = await getProduct(id)
  const rows = Array.isArray(inventoryItems) ? inventoryItems : []
  await applyProductStock(product, {
    variants: rows.map((row) => ({
      id: row?.variantId || row?.id,
      stockQuantity: row?.quantity ?? row?.stockQuantity,
    })),
  })
  return { ok: true, productId: id }
}
