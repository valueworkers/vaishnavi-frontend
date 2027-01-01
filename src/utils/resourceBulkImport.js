const text = (value) => String(value ?? '').trim()

const headerKey = (value) => text(value).toLowerCase().replace(/[^a-z0-9]/g, '')

const numberOrNull = (value) => {
  const raw = text(value)
  if (!raw) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

const money = (value) => {
  const n = numberOrNull(value)
  return n == null ? null : Math.round(n * 100) / 100
}

const boolValue = (value, fallback = true) => {
  const raw = text(value).toLowerCase()
  if (!raw) return fallback
  if (['true', 'yes', '1'].includes(raw)) return true
  if (['false', 'no', '0'].includes(raw)) return false
  return fallback
}

function cell(row, index) {
  return index == null || index < 0 ? '' : text(row[index])
}

function findHeaderRow(rows) {
  return rows.findIndex((row) => row.some((value) => headerKey(value) === 'handleid'))
}

function columnMap(header) {
  const map = {}
  header.forEach((value, index) => {
    const key = headerKey(value)
    if (key && map[key] == null) map[key] = index
  })
  return map
}

function read(row, map, key) {
  return cell(row, map[key])
}

function parseJson(value) {
  const raw = text(value)
  if (!raw || (raw[0] !== '[' && raw[0] !== '{')) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

function splitPlain(value) {
  return text(value)
    .split(/[\n,;]/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function listValue(value) {
  const parsed = parseJson(value)
  if (Array.isArray(parsed)) return parsed.map((item) => text(item)).filter(Boolean)
  return splitPlain(value)
}

function choiceValue(value) {
  const raw = text(value)
  const hexFirst = /^(#?[0-9a-f]{3,8})\s+(.+)$/i.exec(raw)
  if (hexFirst) return { name: hexFirst[2].trim(), hex: hexFirst[1].startsWith('#') ? hexFirst[1] : `#${hexFirst[1]}` }
  const hexLast = /^(.+?)\s+(#?[0-9a-f]{3,8})$/i.exec(raw)
  if (hexLast) return { name: hexLast[1].trim(), hex: hexLast[2].startsWith('#') ? hexLast[2] : `#${hexLast[2]}` }
  return raw
}

function choiceText(value) {
  if (value && typeof value === 'object') {
    return [text(value.name), text(value.hex)].filter(Boolean).join(' ')
  }
  return text(value)
}

function discountValue(value) {
  const parsed = parseJson(value)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const mode = text(parsed.mode).toUpperCase()
    const amount = numberOrNull(parsed.value)
    if ((mode === 'PERCENT' || mode === 'AMOUNT') && amount != null) return { mode, value: amount }
    return null
  }
  const raw = text(value)
  if (!raw) return null
  const percent = /^(\d+(?:\.\d+)?)\s*%$/.exec(raw)
  if (percent) return { mode: 'PERCENT', value: Number(percent[1]) }
  const named = /^(percent|amount)\s*[:=]?\s*(\d+(?:\.\d+)?)$/i.exec(raw)
  if (named) return { mode: named[1].toUpperCase(), value: Number(named[2]) }
  return null
}

function inventoryValue(value) {
  const parsed = parseJson(value)
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return { quantity: parsed.quantity ?? null, status: parsed.status ?? null }
  }
  const quantity = numberOrNull(value)
  if (quantity != null) return { quantity, status: null }
  const key = text(value).toLowerCase().replace(/[^a-z]/g, '')
  if (key === 'instock') return { quantity: null, status: 'InStock' }
  if (key === 'outofstock') return { quantity: null, status: 'OutOfStock' }
  return { quantity: null, status: null }
}

function optionList(value) {
  const parsed = parseJson(value)
  if (Array.isArray(parsed)) {
    return parsed
      .map((option) => ({
        name: text(option?.name),
        type: text(option?.type).toUpperCase() === 'COLOR' ? 'COLOR' : 'DROP_DOWN',
        values: Array.isArray(option?.values) ? option.values : [],
      }))
      .filter((option) => option.name)
  }
  return text(value)
    .split('\n')
    .map((line) => {
      const split = line.indexOf(':')
      if (split < 0) return null
      const name = line.slice(0, split).trim()
      const choices = line
        .slice(split + 1)
        .split(',')
        .map((part) => choiceValue(part))
        .filter((part) => (typeof part === 'object' ? part.name : part))
      if (!name) return null
      return {
        name,
        type: choices.some((choice) => typeof choice === 'object') ? 'COLOR' : 'DROP_DOWN',
        values: choices,
      }
    })
    .filter(Boolean)
}

function variantOptions(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  const options = {}
  text(value)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part) => {
      const split = part.indexOf('=')
      if (split < 0) return
      const name = part.slice(0, split).trim()
      const choice = choiceValue(part.slice(split + 1))
      if (name && choice) options[name] = choice
    })
  return options
}

function normalizeVariant(variant) {
  if (!variant || typeof variant !== 'object' || Array.isArray(variant)) return null
  const shaped = ['sku', 'surcharge', 'visible', 'inventory', 'options', 'stock'].some((key) => key in variant)
  const options = shaped ? variantOptions(variant.options || variant.choices) : variantOptions(variant)
  const inventory = inventoryValue(
    variant.inventory && typeof variant.inventory === 'object' ? JSON.stringify(variant.inventory) : variant.stock ?? variant.inventory
  )
  return {
    sku: text(variant.sku) || null,
    surcharge: numberOrNull(variant.surcharge),
    price: numberOrNull(variant.price),
    visible: variant.visible !== false && variant.visible !== 'false',
    inventory,
    options: shaped ? options : variantOptions(variant),
  }
}

function variantList(value) {
  const parsed = parseJson(value)
  if (Array.isArray(parsed)) return parsed.map(normalizeVariant).filter(Boolean)
  return text(value)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const variant = { options: {} }
      line.split(',').forEach((part) => {
        const split = part.indexOf('=')
        if (split < 0) return
        const key = part.slice(0, split).trim()
        const val = part.slice(split + 1).trim()
        if (/^sku$/i.test(key)) variant.sku = val
        else if (/^stock|quantity$/i.test(key)) variant.stock = val
        else if (/^visible$/i.test(key)) variant.visible = val
        else if (/^surcharge$/i.test(key)) variant.surcharge = val
        else if (/^price$/i.test(key)) variant.price = val
        else if (key) variant.options[key] = choiceValue(val)
      })
      return normalizeVariant(variant)
    })
    .filter(Boolean)
}

function infoList(value) {
  const parsed = parseJson(value)
  if (Array.isArray(parsed)) {
    return parsed
      .map((item) => ({ title: text(item?.title), description: text(item?.description) }))
      .filter((item) => item.title || item.description)
  }
  return text(value)
    .split('\n')
    .map((line) => {
      const split = line.indexOf('|')
      if (split < 0) return line.trim() ? { title: line.trim(), description: '' } : null
      return { title: line.slice(0, split).trim(), description: line.slice(split + 1).trim() }
    })
    .filter(Boolean)
}

function customList(value) {
  const parsed = parseJson(value)
  if (Array.isArray(parsed)) {
    return parsed
      .map((item) => ({
        label: text(item?.label),
        charLimit: numberOrNull(item?.charLimit) ?? 500,
        mandatory: item?.mandatory === true || item?.mandatory === 'true',
      }))
      .filter((item) => item.label)
  }
  return text(value)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [label, charLimit, mandatory] = line.split('|').map((part) => part.trim())
      return {
        label,
        charLimit: numberOrNull(charLimit) ?? 500,
        mandatory: /^(true|yes|required)$/i.test(mandatory || ''),
      }
    })
    .filter((item) => item.label)
}

function optionsFromVariants(variants) {
  const found = new Map()
  variants.forEach((variant) => {
    Object.entries(variant.options || {}).forEach(([name, value]) => {
      const list = found.get(name) || []
      const label = value && typeof value === 'object' ? value.name : String(value ?? '')
      if (label && !list.some((item) => (item && typeof item === 'object' ? item.name : String(item)) === label)) {
        list.push(value)
      }
      found.set(name, list)
    })
  })
  return [...found.entries()].map(([name, values]) => ({
    name,
    type: values.some((value) => value && typeof value === 'object') ? 'COLOR' : 'DROP_DOWN',
    values,
  }))
}

function productsSheet(sheets) {
  const list = Array.isArray(sheets) ? sheets : []
  return list.find((sheet) => /^products$/i.test(sheet?.name || ''))
}

function sheetContext(sheets) {
  const sheet = productsSheet(sheets)
  if (!sheet?.rows?.length) {
    throw new Error('This file has no Products sheet. Download the template and try again.')
  }
  const headerIndex = findHeaderRow(sheet.rows)
  if (headerIndex < 0) throw new Error('The Products sheet is missing its column headers.')
  const map = columnMap(sheet.rows[headerIndex])
  if (map.name == null) throw new Error('Keep the Products sheet column headers from the template.')
  return { sheet, headerIndex, map }
}

function productFromRow(row, map) {
  const variants = variantList(read(row, map, 'variants'))
  const options = optionList(read(row, map, 'options'))
  return {
    handleId: read(row, map, 'handleid'),
    name: read(row, map, 'name'),
    description: read(row, map, 'description'),
    images: listValue(read(row, map, 'images')),
    collections: listValue(read(row, map, 'collections')),
    sku: read(row, map, 'sku'),
    ribbon: read(row, map, 'ribbon') || null,
    price: numberOrNull(read(row, map, 'price')),
    visible: boolValue(read(row, map, 'visible')),
    discount: discountValue(read(row, map, 'discount')),
    inventory: inventoryValue(read(row, map, 'inventory')),
    weight: numberOrNull(read(row, map, 'weight')) ?? 0,
    cost: numberOrNull(read(row, map, 'cost')),
    brand: read(row, map, 'brand'),
    options: options.length ? options : optionsFromVariants(variants),
    additionalInfo: infoList(read(row, map, 'additionalinfo')),
    customTextFields: customList(read(row, map, 'customtextfields')),
    variants,
  }
}

export function blankResourceDraft() {
  return {
    handleId: '',
    name: '',
    description: '',
    images: '',
    collections: '',
    sku: '',
    ribbon: '',
    price: '',
    visible: 'true',
    discountMode: '',
    discountValue: '',
    stock: '',
    weight: '',
    cost: '',
    brand: '',
    options: [],
    variants: [],
    additionalInfo: [],
    customTextFields: [],
  }
}

function draftFromProduct(product) {
  return {
    handleId: product.handleId,
    name: product.name,
    description: product.description,
    images: product.images.join('\n'),
    collections: product.collections.join(', '),
    sku: product.sku,
    ribbon: product.ribbon || '',
    price: product.price == null ? '' : String(product.price),
    visible: product.visible === false ? 'false' : 'true',
    discountMode: product.discount?.mode || '',
    discountValue: product.discount?.value == null ? '' : String(product.discount.value),
    stock: product.inventory?.quantity == null ? '' : String(product.inventory.quantity),
    weight: product.weight ? String(product.weight) : '',
    cost: product.cost == null ? '' : String(product.cost),
    brand: product.brand,
    options: product.options.map((option) => ({
      name: option.name,
      type: option.type,
      choices: (option.values || []).map(choiceText).join(', '),
    })),
    variants: product.variants.map((variant) => {
      const surcharge = variant.surcharge
      const fullPrice =
        variant.price != null
          ? variant.price
          : surcharge != null && product.price != null
            ? money(Number(product.price) + Number(surcharge))
            : null
      return {
        sku: variant.sku || '',
        stock: variant.inventory?.quantity == null ? '' : String(variant.inventory.quantity),
        visible: variant.visible === false ? 'false' : 'true',
        surcharge: surcharge == null ? '' : String(surcharge),
        price: fullPrice == null ? '' : String(fullPrice),
        choices: Object.entries(variant.options || {})
          .map(([name, value]) => `${name}=${choiceText(value)}`)
          .join(', '),
      }
    }),
    additionalInfo: product.additionalInfo.map((item) => ({ title: item.title, description: item.description })),
    customTextFields: product.customTextFields.map((item) => ({
      label: item.label,
      charLimit: String(item.charLimit ?? 500),
      mandatory: item.mandatory ? 'true' : 'false',
    })),
  }
}

export function resourceDraftsFromSheets(sheets) {
  const { sheet, headerIndex, map } = sheetContext(sheets)
  return sheet.rows
    .slice(headerIndex + 1)
    .filter((row) => row.some((value) => text(value)))
    .map((row) => draftFromProduct(productFromRow(row, map)))
}

function productFromDraft(draft, index) {
  const line = index + 1
  const handleId = text(draft.handleId)
  const name = text(draft.name)
  const price = numberOrNull(draft.price)
  if (!handleId) throw new Error(`Product ${line} needs a handle.`)
  if (!name) throw new Error(`Product ${line} needs a name.`)
  if (price == null) throw new Error(`Product ${line} needs a price.`)
  const variants = (draft.variants || [])
    .map((variant) => {
      const variantPrice = money(variant.price)
      let surcharge = money(variant.surcharge)
      if (variantPrice != null) surcharge = money(variantPrice - price)
      if (surcharge === 0) surcharge = null
      return normalizeVariant({
        sku: variant.sku,
        stock: variant.stock,
        visible: variant.visible,
        surcharge,
        options: variant.choices,
      })
    })
    .filter(Boolean)
    .map(({ price: _price, ...variant }) => variant)
  const options = (draft.options || [])
    .map((option) => ({
      name: text(option.name),
      type: option.type === 'COLOR' ? 'COLOR' : 'DROP_DOWN',
      values: text(option.choices)
        .split(',')
        .map((part) => choiceValue(part))
        .filter((part) => (typeof part === 'object' ? part.name : part)),
    }))
    .filter((option) => option.name)
  const discountMode = text(draft.discountMode).toUpperCase()
  const discountAmount = numberOrNull(draft.discountValue)
  return {
    handleId,
    name,
    description: text(draft.description),
    images: listValue(draft.images),
    collections: listValue(draft.collections),
    sku: text(draft.sku),
    ribbon: text(draft.ribbon) || null,
    price,
    visible: draft.visible !== 'false',
    discount: (discountMode === 'PERCENT' || discountMode === 'AMOUNT') && discountAmount != null
      ? { mode: discountMode, value: discountAmount }
      : null,
    inventory: inventoryValue(draft.stock),
    weight: numberOrNull(draft.weight) ?? 0,
    cost: numberOrNull(draft.cost),
    brand: text(draft.brand),
    options: options.length ? options : optionsFromVariants(variants),
    additionalInfo: (draft.additionalInfo || [])
      .map((item) => ({ title: text(item.title), description: text(item.description) }))
      .filter((item) => item.title || item.description),
    customTextFields: (draft.customTextFields || [])
      .map((item) => ({
        label: text(item.label),
        charLimit: numberOrNull(item.charLimit) ?? 500,
        mandatory: item.mandatory === 'true' || item.mandatory === true,
      }))
      .filter((item) => item.label),
    variants,
  }
}

function assertUnique(payload) {
  const handles = new Set()
  const skus = new Set()
  payload.forEach((product, index) => {
    if (handles.has(product.handleId)) throw new Error(`Product ${index + 1}: handle ${product.handleId} is repeated.`)
    handles.add(product.handleId)
    ;[product.sku, ...product.variants.map((variant) => text(variant.sku))]
      .filter(Boolean)
      .forEach((sku) => {
        if (skus.has(sku)) throw new Error(`Product ${index + 1}: SKU ${sku} is repeated.`)
        skus.add(sku)
      })
  })
}

function draftCell(draft, key) {
  if (key === 'images') return text(draft.images)
  if (key === 'collections') return text(draft.collections)
  if (key === 'visible') return draft.visible === 'false' ? 'FALSE' : 'TRUE'
  if (key === 'discount') {
    return draft.discountMode && text(draft.discountValue) ? `${draft.discountMode} ${text(draft.discountValue)}` : ''
  }
  if (key === 'inventory') return text(draft.stock)
  if (key === 'options') {
    return (draft.options || [])
      .filter((option) => text(option.name) || text(option.choices))
      .map((option) => `${text(option.name)}: ${text(option.choices)}`)
      .join('\n')
  }
  if (key === 'additionalinfo') {
    return (draft.additionalInfo || [])
      .filter((item) => text(item.title) || text(item.description))
      .map((item) => `${text(item.title)} | ${text(item.description)}`)
      .join('\n')
  }
  if (key === 'customtextfields') {
    return (draft.customTextFields || [])
      .filter((item) => text(item.label))
      .map((item) => `${text(item.label)} | ${text(item.charLimit) || '500'} | ${item.mandatory === 'true' ? 'true' : 'false'}`)
      .join('\n')
  }
  if (key === 'variants') {
    return (draft.variants || [])
      .map((variant) =>
        [
          text(variant.choices),
          text(variant.sku) ? `SKU=${text(variant.sku)}` : '',
          text(variant.stock) ? `Stock=${text(variant.stock)}` : '',
          text(variant.price) ? `Price=${text(variant.price)}` : '',
          !text(variant.price) && text(variant.surcharge) ? `Surcharge=${text(variant.surcharge)}` : '',
          `Visible=${variant.visible === 'false' ? 'false' : 'true'}`,
        ]
          .filter(Boolean)
          .join(', ')
      )
      .filter(Boolean)
      .join('\n')
  }
  if (key === 'handleid') return text(draft.handleId)
  return text(draft[key])
}

export function resourceSheetsFromDrafts(sheets, drafts) {
  const list = Array.isArray(sheets) ? sheets : []
  const sheet = productsSheet(list)
  if (!sheet?.rows?.length) return list
  const headerIndex = findHeaderRow(sheet.rows)
  if (headerIndex < 0) return list
  const header = sheet.rows[headerIndex]
  const map = columnMap(header)
  const rows = [
    ...sheet.rows.slice(0, headerIndex + 1),
    ...(Array.isArray(drafts) ? drafts : []).map((draft) =>
      header.map((_, index) => {
        const key = Object.keys(map).find((name) => map[name] === index)
        return key ? draftCell(draft, key) : ''
      })
    ),
  ]
  return list.map((item) => (item === sheet ? { ...item, rows } : item))
}

export function resourceImportPayloadFromDrafts(drafts) {
  const payload = (Array.isArray(drafts) ? drafts : [])
    .filter((draft) => text(draft?.handleId) || text(draft?.name) || text(draft?.sku))
    .map(productFromDraft)
  if (!payload.length) throw new Error('Add at least one product before importing.')
  assertUnique(payload)
  return payload
}

export function resourceImportPayloadFromSheets(sheets) {
  const { sheet, headerIndex, map } = sheetContext(sheets)
  const payload = sheet.rows
    .slice(headerIndex + 1)
    .filter((row) => row.some((value) => text(value)))
    .map((row, offset) => {
      const product = productFromRow(row, map)
      const line = headerIndex + offset + 2
      if (!product.handleId) throw new Error(`Row ${line} needs a handle.`)
      if (!product.name) throw new Error(`Row ${line} needs a name.`)
      if (product.price == null) throw new Error(`Row ${line} needs a price.`)
      return product
    })
  if (!payload.length) throw new Error('Add at least one product row before importing.')
  assertUnique(payload)
  return payload
}
