import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 40
const MAX_PDF_BYTES = 15 * 1024 * 1024

function pdfSafe(value) {
  return String(value ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function moneyText(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 'Rs. 0.00'
  return `Rs. ${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function wrapLine(text, font, size, maxWidth) {
  const words = pdfSafe(text).split(' ').filter(Boolean)
  if (!words.length) return ['']
  const lines = []
  let current = words[0]
  for (let i = 1; i < words.length; i += 1) {
    const next = `${current} ${words[i]}`
    if (font.widthOfTextAtSize(next, size) <= maxWidth) current = next
    else {
      lines.push(current)
      current = words[i]
    }
  }
  lines.push(current)
  return lines
}

function textOf(value) {
  if (value == null || value === '') return ''
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join(', ')
  if (typeof value === 'object') {
    return textOf(value.address ?? value.locality ?? value.name ?? value.label ?? value.title ?? '')
  }
  const text = String(value).trim()
  return text === '[object Object]' ? '' : text
}

function invoiceLinesFrom(invoice, fallbackRow) {
  const items = Array.isArray(invoice?.items) ? invoice.items : []
  if (items.length) {
    return items.map((item) => ({
      date: item.date || '',
      item: item.resource_name || item.description || item.name || 'Item',
      spec: item.resource_variant_label || item.specification || '',
      qty: item.quantity ?? item.qty ?? '',
      rate: item.unit_price ?? item.rate,
      amount: item.amount ?? item.total,
    }))
  }
  if (invoice && !fallbackRow) {
    const booking = invoice.booking && typeof invoice.booking === 'object' ? invoice.booking : {}
    const label =
      textOf(booking.package) ||
      textOf(booking.service) ||
      textOf(invoice.booking_package) ||
      textOf(invoice.booking_service) ||
      'Invoice charges'
    return [
      {
        date: invoice.period_start || invoice.issued_date || '',
        item: label,
        spec: textOf(booking.locality) || textOf(invoice.booking_locality) || textOf(booking.address),
        qty: 1,
        rate: invoice.subtotal ?? invoice.total_amount,
        amount: invoice.total_amount ?? invoice.subtotal,
      },
    ]
  }
  if (!fallbackRow) return []
  return [
    {
      date: fallbackRow.date || '',
      item: fallbackRow.resource_name || fallbackRow.resourceName || fallbackRow.itemName || 'Resource',
      spec: fallbackRow.resource_variant_label || fallbackRow.specification || '',
      qty: fallbackRow.quantity ?? fallbackRow.qty ?? '',
      rate: fallbackRow.unit_price ?? fallbackRow.rate,
      amount: fallbackRow.amount,
    },
  ]
}

export async function buildResourceWhatsAppPdfFile({
  invoice = null,
  mapping = null,
  orgName = 'Vaishnavi Medicare',
  docTitle = 'Resource invoice',
} = {}) {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT])
  let y = PAGE_HEIGHT - MARGIN

  const draw = (text, { size = 10, useBold = false, color = rgb(0.06, 0.09, 0.16) } = {}) => {
    const face = useBold ? bold : font
    const lines = wrapLine(text, face, size, PAGE_WIDTH - MARGIN * 2)
    for (const line of lines) {
      if (y < MARGIN + 16) {
        page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT])
        y = PAGE_HEIGHT - MARGIN
      }
      page.drawText(line || ' ', { x: MARGIN, y, size, font: face, color })
      y -= size + 4
    }
  }

  const invoiceNumber =
    invoice?.invoice_number || mapping?.invoice_number || mapping?.invoice || 'Resource invoice'
  const payment = Array.isArray(invoice?.payments) ? invoice.payments[0] : null
  const patientName =
    invoice?.patient_name ||
    invoice?.customer_name ||
    payment?.patient_name ||
    mapping?.patient_name ||
    mapping?.patientName ||
    ''
  const lines = invoiceLinesFrom(invoice, mapping)
  const total =
    invoice?.total_amount ??
    invoice?.total ??
    mapping?.amount ??
    lines.reduce((sum, line) => sum + (Number(line.amount) || 0), 0)

  draw(orgName, { size: 14, useBold: true })
  draw(docTitle, { size: 11, useBold: true })
  y -= 6
  draw(`Invoice: ${invoiceNumber}`)
  if (patientName) draw(`Patient: ${patientName}`)
  if (invoice?.issue_date || invoice?.issued_date || mapping?.date) {
    draw(`Date: ${invoice?.issue_date || invoice?.issued_date || mapping.date}`)
  }
  if (invoice?.status || mapping?.invoice_status) {
    draw(`Status: ${invoice?.status || mapping.invoice_status}`)
  }
  y -= 8
  draw('Items', { size: 11, useBold: true })

  if (!lines.length) {
    draw('No line items.')
  } else {
    for (const line of lines) {
      const spec = line.spec && line.spec !== line.item ? ` (${line.spec})` : ''
      draw(
        `${line.date || '-'}  ${line.item}${spec}  Qty ${line.qty || '-'}  Rate ${moneyText(line.rate)}  Amount ${moneyText(line.amount)}`,
        { size: 9 }
      )
    }
  }

  y -= 8
  draw(`Total: ${moneyText(total)}`, { size: 12, useBold: true })

  const bytes = await pdf.save()
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new Error('Invoice PDF is larger than 15 MB.')
  }
  const safeName = pdfSafe(invoiceNumber).replace(/[^\w.-]+/g, '_') || 'invoice'
  return new File([bytes], `${safeName}.pdf`, { type: 'application/pdf' })
}

const A4_CSS_WIDTH = 703
const A4_CSS_HEIGHT = 1032

function waitForImages(doc) {
  const images = Array.from(doc.images || [])
  return Promise.all(
    images.map((img) => {
      if (img.complete) return Promise.resolve()
      return new Promise((resolve) => {
        img.onload = () => resolve()
        img.onerror = () => resolve()
        setTimeout(resolve, 1500)
      })
    })
  )
}

const LOGO_MAX_PX = 160
const SEND_PDF_BYTES = 900 * 1024

async function shrinkLogo(blob) {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, LOGO_MAX_PX / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.72)
}

async function inlineLogo(logoUrl) {
  if (!logoUrl) return ''
  try {
    const response = await fetch(logoUrl)
    if (!response.ok) return logoUrl
    return await shrinkLogo(await response.blob())
  } catch {
    return logoUrl
  }
}

/** Render the month-end invoice print layout into a PDF file. */
export async function buildMonthEndInvoicePdfFile(options = {}) {
  const { buildResourceInvoicePrintHtml } = await import('./resourceInvoicePrint')
  const generatePDF = (await import('react-to-pdf')).default
  const org = { ...(options.org || {}) }
  org.logoUrl = await inlineLogo(org.logoUrl || '/logoVaishnavi.png')
  const html = buildResourceInvoicePrintHtml({ ...options, org, hideStatus: true })

  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.position = 'fixed'
  iframe.style.left = '0'
  iframe.style.top = '0'
  iframe.style.width = `${A4_CSS_WIDTH}px`
  iframe.style.height = `${A4_CSS_HEIGHT}px`
  iframe.style.border = '0'
  iframe.style.background = '#fff'
  iframe.style.opacity = '0'
  iframe.style.pointerEvents = 'none'
  iframe.style.zIndex = '-1'
  document.body.appendChild(iframe)

  try {
    const doc = iframe.contentDocument
    doc.open()
    doc.write(html)
    doc.close()
    const captureStyle = doc.createElement('style')
    captureStyle.textContent = '.sheet { padding-bottom: 12px; }'
    doc.head.appendChild(captureStyle)
    await waitForImages(doc)
    const sheet = doc.querySelector('.sheet') || doc.body
    const contentHeight = Math.max(A4_CSS_HEIGHT, Math.ceil(sheet.scrollHeight || 0))
    iframe.style.height = `${contentHeight}px`

    const capture = async (resolution, qualityRatio) => {
      const pdfDoc = await generatePDF(() => sheet, {
        method: 'build',
        resolution,
        page: { margin: 12, format: 'a4', orientation: 'portrait' },
        canvas: { useCORS: true, logging: false, mimeType: 'image/jpeg', qualityRatio },
        overrides: {
          canvas: {
            backgroundColor: '#ffffff',
            windowWidth: A4_CSS_WIDTH,
          },
        },
      })
      if (!pdfDoc) throw new Error('Could not create the invoice PDF.')
      return new Uint8Array(pdfDoc.output('arraybuffer'))
    }
    let bytes = await capture(1.25, 0.62)
    if (bytes.byteLength > SEND_PDF_BYTES) bytes = await capture(1, 0.48)
    if (bytes.byteLength > MAX_PDF_BYTES) {
      throw new Error('Invoice PDF is larger than 15 MB.')
    }
    const invoiceNumber = options.fileName || options.invoice?.number || 'invoice'
    const safeName = pdfSafe(invoiceNumber).replace(/[^\w.-]+/g, '_') || 'invoice'
    return new File([bytes], `${safeName}.pdf`, { type: 'application/pdf' })
  } finally {
    iframe.remove()
  }
}
