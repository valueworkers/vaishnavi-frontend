const MONTHS = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
}

const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]\b/i
const PHONE_RE = /\b[6-9]\d{9}\b/
const MONEY_RE = /^\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})$|^\d+\.\d{1,2}$/
const SKIP_LINE =
  /^(tax invoice|invoice|bill|gstin|phone|date|total|subtotal|taxable|cgst|sgst|igst|amount|qty|quantity|rate|hsn|description|particulars|sr\.?|s\.?no|class|thank you)\b/i

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim()

const toIsoDate = (day, month, year) => {
  const yyyy = String(year).length === 2 ? `20${year}` : String(year)
  const mm = String(month).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return ''
  return `${yyyy}-${mm}-${dd}`
}

const findDate = (text) => {
  const labeledDate = text.match(/\bdate\s*[:.\-]?\s*(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})\b/i)
  if (labeledDate) return toIsoDate(labeledDate[1], labeledDate[2], labeledDate[3])
  const iso = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)
  if (iso) return toIsoDate(iso[3], iso[2], iso[1])
  const full = text.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})\b/)
  if (full) return toIsoDate(full[1], full[2], full[3])
  const named = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\s+(20\d{2})\b/)
  if (named) {
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()]
    if (month) return toIsoDate(named[1], month, named[3])
  }
  const nearDate = text.match(/\bdate\s*[:.\-]?\s*(\d{1,2})[\/.\-](\d{1,2})\b/i)
  const year = (text.match(/\b(20\d{2})\b/) || [])[1]
  if (nearDate && year) {
    const isoDate = toIsoDate(nearDate[1], nearDate[2], year)
    if (isoDate) return isoDate
  }
  const looseDay = text.match(/\bdate\b[\s\S]{0,24}?(\d{1,2})\D{1,6}(\d{1,2})/i)
  if (looseDay && year) {
    const isoDate = toIsoDate(looseDay[1], looseDay[2], year)
    if (isoDate) return isoDate
  }
  if (year && /\bdate\b/i.test(text)) {
    for (const pair of text.matchAll(/\b(\d{1,2})-(\d{1,2})(?!-\d)\b/g)) {
      const isoDate = toIsoDate(pair[1], pair[2], year)
      if (isoDate) return isoDate
    }
  }
  return ''
}

const labeled = (text, labels) => {
  const re = new RegExp(`(?:${labels})\\s*[:\\-]?\\s*([^\\n]{2,80})`, 'i')
  const match = text.match(re)
  return match ? clean(match[1]).replace(/\s{2,}.*$/, '') : ''
}

const money = (value) => {
  const n = Number(String(value || '').replace(/,/g, ''))
  return Number.isFinite(n) ? String(n) : ''
}

const slugSku = (name, index) => {
  const base = clean(name)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 18)
  return `${base || 'ITEM'}-${index + 1}`
}

const isMoneyToken = (token) => MONEY_RE.test(token.replace(/[|!,;:]/g, ''))

const splitNameAndMoney = (rest) => {
  const tokens = clean(rest).split(' ').filter(Boolean)
  const nameParts = []
  const amounts = []
  let seenMoney = false
  for (const raw of tokens) {
    const token = raw.replace(/^[|[\]]+|[|[\],;:]+$/g, '')
    if (!token) continue
    if (isMoneyToken(token) || (seenMoney && /^\d{2,7}$/.test(token))) {
      seenMoney = true
      amounts.push(token.replace(/,/g, ''))
      continue
    }
    if (!seenMoney) nameParts.push(token)
  }
  while (nameParts.length && nameParts[nameParts.length - 1].replace(/[^A-Za-z0-9]/g, '').length < 2) nameParts.pop()
  return { name: clean(nameParts.join(' ')).replace(/[|]+$/g, ''), amounts }
}

const pickCosts = (amounts, quantity) => {
  const nums = amounts.map((value) => Number(value)).filter((n) => Number.isFinite(n) && n > 0)
  const qty = Number(quantity) || 0
  const rates = nums.filter((n) => n !== 2.5 && n !== 6 && n !== 9 && n !== 14 && n < 100000)
  let unitCost = ''
  let price = rates[0] != null ? String(rates[0]) : ''
  if (qty > 0) {
    for (const rate of rates) {
      const amount = nums.find((n) => n !== rate && Math.abs(rate * qty - n) <= Math.max(2, n * 0.08))
      if (amount) {
        unitCost = String(rate)
        break
      }
    }
  }
  if (!unitCost) {
    const amount = rates.length ? Math.max(...rates) : 0
    const rate = rates.find((n) => n !== amount && n < 10000)
    if (rate != null) unitCost = String(rate)
    else if (rates[0] != null && rates[0] < 10000) unitCost = String(rates[0])
  }
  if (!price && unitCost) price = unitCost
  return { price, unitCost }
}

const pushItem = (items, item) => {
  const name = clean(item.name).replace(/^\d+[.)]\s*/, '')
  if (!name || name.length < 3 || /total|tax|gst|invoice|product name/i.test(name)) return
  const quantity = item.quantity ? String(Math.round(Number(item.quantity))) : ''
  if (quantity === '0') return
  const key = `${name.toLowerCase()}|${quantity}|${item.sku || ''}`
  if (items.some((row) => `${row.name.toLowerCase()}|${row.quantity}|${row.sku}` === key)) return
  items.push({
    name,
    sku: item.sku || '',
    quantity,
    unitCost: item.unitCost || '',
    price: item.price || '',
  })
}

const parseHsnRows = (lines) => {
  const items = []
  for (const line of lines) {
    const match = line.match(/\b(\d{3,8})\s+(\d{1,4})\s*(?:[|\]:]\s*|\s+)([A-Za-z].+)$/)
    if (match && match[1].length < 4 && !/[|\]:]/.test(line)) continue
    if (!match) continue
    const split = splitNameAndMoney(match[3])
    if (!/[A-Za-z]{3,}/.test(split.name)) continue
    const costs = pickCosts(split.amounts, match[2])
    pushItem(items, { name: split.name, sku: match[1], quantity: match[2], ...costs })
  }
  return items
}

const parseSimpleRows = (lines) => {
  const items = []
  for (const line of lines) {
    if (SKIP_LINE.test(line) || GSTIN_RE.test(line)) continue
    const match = line.match(
      /^(.{3,80}?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:,\d{3})*(?:\.\d{1,2})?)\s+(\d+(?:,\d{3})*(?:\.\d{1,2})?)$/,
    )
    if (!match) continue
    pushItem(items, {
      name: match[1],
      quantity: match[2],
      unitCost: money(match[3]),
      price: money(match[3]),
    })
  }
  return items
}

const uniqueSkus = (items) => {
  const seen = new Map()
  return items.map((item, index) => {
    let sku = clean(item.sku) || slugSku(item.name, index)
    const count = seen.get(sku.toLowerCase()) || 0
    seen.set(sku.toLowerCase(), count + 1)
    if (count) sku = `${sku}-${count + 1}`
    return {
      ...item,
      sku,
      price: item.price || item.unitCost || '',
      quantity: item.quantity || '',
      unitCost: item.unitCost || '',
    }
  })
}

const findInvoiceNumber = (flat) => {
  const labeledNo = labeled(flat, 'invoice\\s*(?:no|number|#)\\.?|inv\\s*(?:no|number)\\.?|bill\\s*(?:no|number)\\.?')
    .replace(/^[:.\-\s]+/, '')
    .split(' ')[0]
    .replace(/[^A-Za-z0-9\-\/]/g, '')
  if (labeledNo && !/^KA-/i.test(labeledNo) && /[0-9]/.test(labeledNo) && labeledNo.length >= 3) return labeledNo
  const loose = flat.match(/\b(?:invoice|inv|bill)\b\s*(?:no|number|#)?\.?\s*[:.\-]?\s*([A-Z]{0,3}\d[\w\-\/]{2,16})/i)
  if (loose && !/^KA-/i.test(loose[1])) return loose[1].replace(/[^A-Za-z0-9\-\/]/g, '')
  const code = flat.match(/\b([A-Z]\d{5,8})\b/)
  return code ? code[1] : ''
}

const findVendor = (lines, flat) => {
  const companyRe = /\b([A-Z][A-Z0-9]+(?:\s+[A-Z0-9&.]+){1,6}\s+(?:PVT\.?\s*LTD|PRIVATE LIMITED|LLP))\b/gi
  const signed = flat.match(/\bfor\s+([A-Z][A-Z0-9]+(?:\s+[A-Z0-9&.]+){1,6}\s+(?:PVT\.?\s*LTD|PRIVATE LIMITED|LLP))\b/i)
  if (signed) return clean(signed[1])
  const companies = [...flat.matchAll(companyRe)].map((match) => clean(match[1]).replace(/^.*?\b([A-Z]{3,}(?:\s+[A-Z0-9&.]+){1,6}\s+(?:PVT\.?\s*LTD|PRIVATE LIMITED|LLP))\b.*$/i, '$1'))
  const named = companies.find((name) => /^[A-Z]{3,}/.test(name)) || companies[0]
  if (named) return named.slice(0, 80)
  const company = lines.find((line) => /(?:pvt\.?\s*ltd|private limited|llp)\b/i.test(line) && line.length < 80)
  if (company) return clean(company.replace(/^[^A-Za-z]+/, '')).slice(0, 80)
  return (
    labeled(flat, 'sold\\s*by|supplier|vendor|from|billed\\s*by') ||
    lines.find((line) => line.length > 3 && line.length < 60 && !SKIP_LINE.test(line) && !GSTIN_RE.test(line)) ||
    ''
  )
}

const findGst = (flat) => {
  const igst = flat.match(/\bIGST\b[^%\n]{0,12}?(\d+(?:\.\d+)?)\s*%/i)
  const cgst = flat.match(/\bCGST\b[^%\n]{0,12}?(\d+(?:\.\d+)?)\s*%/i)
  const gstTotal = flat.match(/\bGST\b[^%\n]{0,12}?(\d+(?:\.\d+)?)\s*%/i)
  const gstClass = flat.match(/\bGST\s*(5|12|18|28)(?:\.0+)?\b/i)
  const halfCount = (flat.match(/\b2\.50\b/g) || []).length
  if (igst) return { gstType: 'igst', gstRateTotal: igst[1] }
  if (cgst) return { gstType: 'cgst_sgst', gstRateTotal: String(Number(cgst[1]) * 2) }
  if (gstTotal) return { gstType: 'cgst_sgst', gstRateTotal: gstTotal[1] }
  if (gstClass) return { gstType: 'cgst_sgst', gstRateTotal: gstClass[1] }
  if (halfCount >= 3) return { gstType: 'cgst_sgst', gstRateTotal: '5' }
  return { gstType: '', gstRateTotal: '' }
}

export function scoreInvoiceText(raw) {
  const text = String(raw || '')
  let score = 0
  if (GSTIN_RE.test(text)) score += 12
  if (/\b(?:invoice|inv)\b/i.test(text)) score += 6
  if (/\b(?:pvt\.?\s*ltd|private limited)\b/i.test(text)) score += 6
  if (/\b20\d{2}\b/.test(text) || /\b\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}\b/.test(text)) score += 4
  score += Math.min(24, (text.match(/\b\d{6,8}\b/g) || []).length * 3)
  score += Math.min(16, (text.match(/\b\d+\.\d{2}\b/g) || []).length)
  const letters = (text.match(/[A-Za-z]/g) || []).length
  if (letters < 40) score -= 10
  return score
}

/** Pull stock-in fields out of invoice or document text. Missing values stay blank. */
export function parseStockInInvoiceText(raw) {
  const text = String(raw || '').replace(/\r/g, '')
  const lines = text.split('\n').map(clean).filter(Boolean)
  const flat = lines.join('\n')
  const hsnItems = parseHsnRows(lines)
  const simpleItems = parseSimpleRows(lines)
  const items = uniqueSkus(hsnItems.length >= simpleItems.length ? hsnItems : simpleItems)
  const gst = findGst(flat)
  const gstin = (flat.match(GSTIN_RE) || [])[0] || ''
  const phone = (flat.match(PHONE_RE) || [])[0] || ''

  return {
    invoiceNumber: findInvoiceNumber(flat),
    invoiceDate: findDate(flat),
    vendorName: clean(findVendor(lines, flat)).slice(0, 80),
    vendorGstin: gstin.toUpperCase(),
    vendorPhone: phone,
    gstType: gst.gstType,
    gstRateTotal: gst.gstRateTotal,
    resourceName: items[0]?.name || '',
    storageLocation: labeled(flat, 'storage|store|godown|warehouse'),
    lines: items,
  }
}

export function checkStockInInvoiceParse() {
  const parsed = parseStockInInvoiceText(`TAX INVOICE
Sold by: City Medicals
GSTIN: 29ABCDE1234F1Z5
Phone: 9876543210
Invoice No: INV-1024
Date: 12/12/2026
Cotton Roll 10cm 20 45.00 900.00
Diaper Pack 5 80.00 400.00
CGST 9%
SGST 9%`)
  if (parsed.invoiceNumber !== 'INV-1024') throw new Error('invoice number')
  if (parsed.invoiceDate !== '2026-12-12') throw new Error('invoice date')
  if (parsed.vendorGstin !== '29ABCDE1234F1Z5') throw new Error('gstin')
  if (parsed.vendorPhone !== '9876543210') throw new Error('phone')
  if (parsed.gstType !== 'cgst_sgst' || parsed.gstRateTotal !== '18') throw new Error('gst')
  if (parsed.lines.length !== 2) throw new Error('line count')
  if (parsed.lines[0]?.name !== 'Cotton Roll 10cm' || parsed.lines[0]?.quantity !== '20') throw new Error('line')
  if (parsed.lines[0]?.unitCost !== '45') throw new Error('unit cost')
  if (parsed.lines[1]?.name !== 'Diaper Pack' || parsed.lines[1]?.quantity !== '5') throw new Error('second line')

  const bill = parseStockInInvoiceText(`SAAMIPYA HOME HEALTH PVT LTD
GSTIN : 29AAFCA1502H1ZC
PH : 8100000909
Invoice No. : A008644 Date : 12-11-2026
30059010 6 | Cotton Roll Sponge 100 Gross 450.00 130.00 0.00 2.50 2.50 780.00
96190090 13 | Diaper SVAACH (Eco) Pull-up XL 700.00 275.00 0.00 2.50 2.50 3575.00
96190090 7 | Diaper SVAACH (Eco) Pull-up M 560.00 235.00 0.00 2.50 2.50 1645.00
96190090 91 | Diaper Svaach Bashe Sticker XL 575.00 240.00 0.00 2.50 2.50 21840.00
40151200 25 | Gloves Nitrile Svaach - M 2500.00 260.00 0.00 2.50 2.50 6500.00
62101090 900 | Mask 3PLY Mask Ear Loops 0.00 1.58 0.00 2.50 2.50 1422.00
96190090 75 | Underpad Svaach Eco 520.00 135.00 0.00 2.50 2.50 10125.00
GST 5.00
For SAAMIPYA HOME HEALTH PVT LTD`)
  if (bill.invoiceNumber !== 'A008644') throw new Error('bill number')
  if (bill.invoiceDate !== '2026-11-12') throw new Error('bill date')
  if (bill.vendorName !== 'SAAMIPYA HOME HEALTH PVT LTD') throw new Error('bill vendor')
  if (bill.gstRateTotal !== '5') throw new Error('bill gst')
  if (bill.lines.length !== 7) throw new Error('bill lines')
  if (bill.lines[0].quantity !== '6' || bill.lines[0].unitCost !== '130') throw new Error('bill first item')
  if (bill.lines[5].name.indexOf('Mask') < 0 || bill.lines[5].quantity !== '900') throw new Error('bill mask')
  if (new Set(bill.lines.map((line) => line.sku)).size !== 7) throw new Error('bill sku')

  const messy = parseStockInInvoiceText(`Invoice No. A008644 Date : 12-11-2026
30059010 6 | Cotton Roll Spoonzee 400 Gross a 235.00 0.00 2 2.50 780.00
96190090 13 | Diaper SVAACH (Eco) Pull-9p X- 700.00 275.00 0.00 2.50 3575.00
9619009 7 | Diaper SVAACH (Eco) Pull-op M 560.00 235.00 0.00 2.50 1645.00
96190090 91 | Diaper SThach BasfrSticker XU 575.00 240.00 0.00 2.50 21840.00
40151200 25 Gloves Nitrile Svaach - M 2500.00 260.00 0.00 2.50 6500.00
62103090 900 | Mask 3PLY Mask Ear Loops 1.58 0.00 2.50 1422.00
96190090 75 | Underpad Svaach Eco 520.00 135.00 0.00 2.50 10125.00
2.50 2.50 2.50
For SAAMIPYA HOME HEALTH PVT LTD`)
  if (messy.lines.length !== 7) throw new Error('messy lines')
  if (messy.invoiceNumber !== 'A008644') throw new Error('messy invoice')
}

const loadImage = (file) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read image file.'))
    }
    img.src = url
  })

const drawScaled = (img, longSide) => {
  const w0 = img.naturalWidth || img.width
  const h0 = img.naturalHeight || img.height
  const scale = longSide / Math.max(w0, h0)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w0 * scale))
  canvas.height = Math.max(1, Math.round(h0 * scale))
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas
}

const rotateCanvas = (source, degrees) => {
  if (!degrees) return source
  const swap = degrees % 180 !== 0
  const canvas = document.createElement('canvas')
  canvas.width = swap ? source.height : source.width
  canvas.height = swap ? source.width : source.height
  const ctx = canvas.getContext('2d')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((degrees * Math.PI) / 180)
  ctx.drawImage(source, -source.width / 2, -source.height / 2)
  return canvas
}

const linesFromTsv = (tsv) => {
  const rows = new Map()
  for (const line of String(tsv || '').split('\n').slice(1)) {
    const cols = line.split('\t')
    if (cols[0] !== '5' || !cols[11]) continue
    const key = `${cols[2]}:${cols[3]}:${cols[4]}`
    if (!rows.has(key)) rows.set(key, [])
    rows.get(key).push(cols[11])
  }
  return [...rows.values()].map((words) => clean(words.join(' '))).filter(Boolean)
}

async function readInvoiceImage(file, onProgress) {
  onProgress?.('Preparing image…')
  const img = await loadImage(file)
  const Tesseract = await import('tesseract.js')
  const createWorker = Tesseract.createWorker || Tesseract.default?.createWorker
  const PSM = Tesseract.PSM || Tesseract.default?.PSM
  if (!createWorker) throw new Error('OCR module did not load correctly.')
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(`Reading image… ${Math.round(m.progress * 100)}%`)
      }
    },
  })
  const params = { user_defined_dpi: '300', preserve_interword_spaces: '1' }
  try {
    const probe = drawScaled(img, 1100)
    let bestTurn = 0
    let bestScore = -1
    for (const turn of [0, 90, 270, 180]) {
      onProgress?.('Checking page direction…')
      await worker.setParameters({ ...params, tessedit_pageseg_mode: PSM?.SINGLE_BLOCK ?? 6 })
      const result = await worker.recognize(rotateCanvas(probe, turn))
      const score = scoreInvoiceText(result.data?.text || '')
      if (score > bestScore) {
        bestScore = score
        bestTurn = turn
      }
      if (turn === 0 && score >= 28) break
    }

    const page = rotateCanvas(drawScaled(img, 2200), bestTurn)
    const texts = []
    for (const mode of [PSM?.AUTO ?? 3, PSM?.SINGLE_BLOCK ?? 6]) {
      onProgress?.('Reading invoice…')
      await worker.setParameters({ ...params, tessedit_pageseg_mode: mode })
      const result = await worker.recognize(page, {}, { text: true, tsv: true })
      texts.push(result.data?.text || '', linesFromTsv(result.data?.tsv).join('\n'))
    }
    return texts.filter(Boolean).join('\n')
  } finally {
    await worker.terminate()
  }
}

async function readPdfText(file, onProgress) {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const data = new Uint8Array(await file.arrayBuffer())
  const pdf = await pdfjs.getDocument({ data }).promise
  const pageCount = Math.min(pdf.numPages, 3)
  let text = ''
  for (let i = 1; i <= pageCount; i += 1) {
    onProgress?.(`Reading PDF page ${i} of ${pageCount}…`)
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const pageText = content.items.map((item) => item.str).join(' ').trim()
    text += `${pageText}\n`
    if (pageText.replace(/\s/g, '').length < 40) {
      const viewport = page.getViewport({ scale: 2 })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
      if (blob) text += `\n${await readInvoiceImage(new File([blob], `invoice-page-${i}.jpg`, { type: 'image/jpeg' }), onProgress)}`
    }
  }
  return text
}

/** Read an invoice PDF or image and return stock-in field values. */
export async function extractStockInInvoice(file, onProgress) {
  if (!file) throw new Error('Choose an invoice or document.')
  const name = String(file.name || '')
  const type = String(file.type || '')
  let text = ''
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) {
    text = await readPdfText(file, onProgress)
  } else if (type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(name)) {
    text = await readInvoiceImage(file, onProgress)
  } else {
    throw new Error('Upload a PDF or image invoice.')
  }
  if (!clean(text)) throw new Error('Could not read this file. Try a clearer photo or PDF.')
  return { text, fields: parseStockInInvoiceText(text) }
}
