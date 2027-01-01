const text = (value) => String(value ?? '').trim()

const headerKey = (value) => text(value).toLowerCase().replace(/[^a-z0-9]/g, '')

const MONTHS = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
}

function pad(value) {
  return String(value).padStart(2, '0')
}

function isoFromParts(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return ''
  return `${year}-${pad(month)}-${pad(day)}`
}

function fullYear(value) {
  const year = Number(value)
  if (!Number.isInteger(year)) return null
  return year < 100 ? 2000 + year : year
}

function isoDate(value) {
  const raw = text(value)
  if (!raw) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw
  const ymd = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(raw)
  if (ymd) return isoFromParts(Number(ymd[1]), Number(ymd[2]), Number(ymd[3]))
  const dmy = /^(\d{1,2})[/.\\-](\d{1,2})[/.\\-](\d{2,4})$/.exec(raw)
  if (dmy) {
    const first = Number(dmy[1])
    const second = Number(dmy[2])
    const year = fullYear(dmy[3])
    if (year == null) return ''
    if (first > 12) return isoFromParts(year, second, first)
    if (second > 12) return isoFromParts(year, first, second)
    return isoFromParts(year, second, first)
  }
  const named = /^(\d{1,2})[-\s]([A-Za-z]{3,9})(?:[-\s](\d{2,4}))?$/.exec(raw)
  if (named) {
    const month = MONTHS[named[2].toLowerCase()]
    const year = named[3] ? fullYear(named[3]) : null
    if (!month || year == null) return ''
    return isoFromParts(year, month, Number(named[1]))
  }
  return ''
}

function integerOrNull(value) {
  const raw = text(value)
  if (!raw) return null
  const n = Number(raw)
  return Number.isInteger(n) ? n : null
}

function columnMap(header) {
  const map = {}
  header.forEach((value, index) => {
    const key = headerKey(value)
    if (!key || map[key] != null) return
    if (key === 'date') map.date = index
    else if (key === 'patientid' || key === 'patient') map.patientId = index
    else if (key === 'patientname' || key === 'name') map.patientName = index
    else if (key === 'resource' || key === 'resourcename') map.resourceName = index
    else if (key === 'variant' || key === 'variantid') map.variant = index
    else if (key === 'quantity' || key === 'qty') map.quantity = index
  })
  return map
}

function findHeaderRow(rows) {
  return rows.findIndex((row) => {
    const map = columnMap(row)
    return map.date != null && map.patientId != null && map.resourceName != null && map.quantity != null
  })
}

function mappingSheet(sheets) {
  const list = Array.isArray(sheets) ? sheets : []
  const sheet = list.find((item) => findHeaderRow(item?.rows || []) >= 0)
  if (!sheet) throw new Error('This file is missing the daily mapping columns. Download the template and try again.')
  return sheet
}

export function assertDailyMappingSheets(sheets) {
  mappingSheet(sheets)
}

export function dailyMappingSheetIndex(sheets) {
  const list = Array.isArray(sheets) ? sheets : []
  const index = list.findIndex((item) => findHeaderRow(item?.rows || []) >= 0)
  return index >= 0 ? index : Math.max(0, list.findIndex((item) => item?.rows?.length))
}

function cell(row, index) {
  return index == null || index < 0 ? '' : text(row[index])
}

export function dailyImportPayloadFromSheets(sheets) {
  const sheet = mappingSheet(sheets)
  const headerIndex = findHeaderRow(sheet.rows)
  const map = columnMap(sheet.rows[headerIndex])
  const payload = []
  sheet.rows.slice(headerIndex + 1).forEach((row, offset) => {
    if (!row.some((value) => text(value))) return
    const line = headerIndex + offset + 2
    const date = isoDate(cell(row, map.date))
    const patientId = integerOrNull(cell(row, map.patientId))
    const patientName = cell(row, map.patientName)
    const resourceName = cell(row, map.resourceName)
    const variantRaw = cell(row, map.variant)
    const quantity = integerOrNull(cell(row, map.quantity))
    if (!date) throw new Error(`Row ${line} needs a date, such as 2026-12-16.`)
    if (patientId == null) throw new Error(`Row ${line} needs a patient id.`)
    if (!patientName) throw new Error(`Row ${line} needs a patient name.`)
    if (!resourceName) throw new Error(`Row ${line} needs a resource name.`)
    if (variantRaw && integerOrNull(variantRaw) == null) {
      throw new Error(`Row ${line}: variant must be the variant id, or left blank.`)
    }
    if (quantity == null) throw new Error(`Row ${line} needs a whole-number quantity.`)
    payload.push({
      date,
      patient_id: patientId,
      patient_name: patientName,
      resource_name: resourceName,
      variant: variantRaw ? integerOrNull(variantRaw) : null,
      quantity,
    })
  })
  if (!payload.length) throw new Error('Add at least one daily mapping row before importing.')
  return payload
}
