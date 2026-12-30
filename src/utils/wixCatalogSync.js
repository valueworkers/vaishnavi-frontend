import {
  buildCatalogResourceBody,
  createCatalogResource,
  createResourceVariant,
  getCatalogResource,
  listCatalogResources,
  listResourceVariants,
  updateCatalogResource,
  uploadCatalogPhoto,
  variantWriteBody,
} from '../api/careResourcesApi'
import { getProduct, listProductCategories, listProducts } from '../api/products'

const clean = (value) => String(value ?? '').trim().replace(/\s+/g, ' ')
const keyOf = (value) => clean(value).toLowerCase()
const wixTagOf = (product) => `wix:${product.id}`

function toCatalogVariant(variant) {
  const choices = variant.choices || []
  const quantity = choices.find((c) => keyOf(c.optionName) === 'quantity')
  const type = choices
    .filter((c) => c !== quantity)
    .map((c) => clean(c.choiceName))
    .filter(Boolean)
    .join(' / ')
  const stock = Number(variant.stockQuantity) || 0
  return {
    option_values: {
      Type: type || 'Default',
      Quantity: clean(quantity?.choiceName) || '1',
      WixVariantId: String(variant.id ?? ''),
    },
    price: variant.price,
    compareAtPrice: variant.compareAtPrice || 0,
    totalQuantity: stock,
    availableQuantity: stock,
    isActive: variant.visible !== false,
    stockUnknown: variant.stockQuantity == null,
  }
}

// Booking stores "Type / Quantity" in Type with Quantity 1, so both shapes must give the same key.
function variantKey(optionValues = {}) {
  const type = keyOf(optionValues.Type ?? optionValues.type)
  const quantity = keyOf(optionValues.Quantity ?? optionValues.quantity)
  return quantity && quantity !== '1' ? `${type} / ${quantity}` : type
}

export function planProduct(product, resources) {
  const tag = wixTagOf(product)
  const tagsOf = (row) => row.tags || []
  const match =
    resources.find((row) => tagsOf(row).includes(tag)) ||
    resources.find(
      (row) => keyOf(row.name) === keyOf(product.name) && !tagsOf(row).some((t) => String(t).startsWith('wix:'))
    ) ||
    null
  const variants = (product.variants || []).map(toCatalogVariant)
  if (!match) return { product, resource: null, missing: variants, needsLink: false }

  const existing = match.variants || []
  const ids = new Set(existing.map((v) => String(v.option_values?.WixVariantId || '')).filter(Boolean))
  const keys = new Set(existing.map((v) => variantKey(v.option_values)))
  return {
    product,
    resource: match,
    missing: variants.filter(
      (v) => !ids.has(v.option_values.WixVariantId) && !keys.has(variantKey(v.option_values))
    ),
    needsLink: !tagsOf(match).includes(tag),
  }
}

async function loadWixProducts() {
  const rows = []
  let cursor = ''
  do {
    const data = await listProducts({ cursor, limit: 100 })
    rows.push(...(data?.products || []))
    cursor = data?.hasNext ? data.nextCursor : ''
  } while (cursor)

  const [details, categoryData] = await Promise.all([
    Promise.all(rows.map((row) => getProduct(row.id))),
    listProductCategories(),
  ])
  const categories = categoryData?.categories || []
  return details.map((product) => ({
    ...product,
    categoryName:
      categories.find((c) => !c.isAllProducts && (product.categoryIds || []).includes(c.id))?.name || 'Wix',
  }))
}

async function loadCatalogResources() {
  const rows = []
  let page = 1
  let next = true
  while (next) {
    const data = await listCatalogResources({ page, pageSize: 100 })
    rows.push(...data.results)
    next = Boolean(data.next) && data.results.length > 0
    page += 1
  }
  return rows.filter((row) => row.is_deleted !== true)
}

/** Reads both catalogs and works out what Custom API is missing. Writes nothing. */
export async function planWixCatalogSync() {
  const [products, resources] = await Promise.all([loadWixProducts(), loadCatalogResources()])
  const plan = []
  for (const product of products) {
    const { resource } = planProduct(product, resources)
    if (!resource) {
      plan.push(planProduct(product, []))
      continue
    }
    const detail = await getCatalogResource(resource.id)
    const variants = detail.variants?.length ? detail.variants : await listResourceVariants(resource.id)
    plan.push(planProduct(product, [{ ...detail, variants }]))
  }
  return plan
}

export const needsSync = (item) => !item.resource || item.missing.length > 0 || item.needsLink

async function copyPhoto(product, resourceId) {
  const res = await fetch(product.imageUrl)
  if (!res.ok) throw new Error('Photo download failed')
  const blob = await res.blob()
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[blob.type]
  if (!ext) throw new Error('Unsupported photo type')
  await uploadCatalogPhoto({
    objectId: resourceId,
    image: new File([blob], `wix-${product.id}.${ext}`, { type: blob.type }),
    isPrimary: true,
  })
}

async function applyItem({ product, resource, missing, needsLink }) {
  if (!resource) {
    const stock = missing.reduce((sum, v) => sum + v.totalQuantity, 0)
    const created = await createCatalogResource(
      buildCatalogResourceBody({
        name: product.name,
        brand: product.brand,
        category: product.categoryName,
        description: product.description,
        totalQuantity: stock,
        availableQuantity: stock,
        tags: [wixTagOf(product), 'wix'],
        variants: missing,
        isActive: product.visible !== false,
      })
    )
    if (!product.imageUrl) return true
    try {
      await copyPhoto(product, created.id)
      return true
    } catch (err) {
      console.error('Wix photo copy failed', product.name, err)
      return false
    }
  }
  for (const variant of missing) await createResourceVariant(resource.id, variantWriteBody(variant))
  if (needsLink) {
    await updateCatalogResource(resource.id, { tags: [...(resource.tags || []), wixTagOf(product), 'wix'] })
  }
  return true
}

/** One product failing does not stop the rest. Safe to run again: finished items are skipped by the next plan. */
export async function applyWixCatalogSync(items, onProgress) {
  const result = { resources: 0, variants: 0, linked: 0, failed: [], photoFailed: [] }
  for (const [index, item] of items.entries()) {
    onProgress?.(index + 1, items.length)
    try {
      const photoOk = await applyItem(item)
      if (!photoOk) result.photoFailed.push(item.product.name)
      if (!item.resource) result.resources += 1
      else if (item.needsLink) result.linked += 1
      result.variants += item.missing.length
    } catch (err) {
      console.error('Wix sync failed', item.product.name, err)
      result.failed.push(item.product.name)
    }
  }
  return result
}
