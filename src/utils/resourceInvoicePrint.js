function escapeHtml(value) {
  if (value && typeof value === 'object') {
    value = value.address || value.locality || value.name || value.label || value.title || ''
  }
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function money(n) {
  const v = Number(n) || 0
  return `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`
}

function qtyText(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return String(n ?? '—')
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, '')
}

/** Compact A4 portrait columns — do not dump the full UI chooser into print. */
export const RESOURCE_INVOICE_PRINT_COLUMNS = [
  { id: 'date', label: 'Date', align: 'left', width: '72px' },
  { id: 'item', label: 'Item', align: 'left', width: 'auto' },
  { id: 'hsn_sac', label: 'HSN', align: 'left', width: '52px' },
  { id: 'quantity', label: 'Qty', align: 'right', width: '40px' },
  { id: 'uom', label: 'UOM', align: 'center', width: '40px' },
  { id: 'unit_price', label: 'Rate', align: 'right', width: '72px' },
  { id: 'gst_rate', label: 'GST%', align: 'right', width: '44px' },
  { id: 'taxable_value', label: 'Taxable', align: 'right', width: '72px' },
  { id: 'amount', label: 'Amount', align: 'right', width: '78px' },
]

export function resourceInvoicePrintCell(line, colId) {
  if (!line) return '—'
  switch (colId) {
    case 'date':
      return line.date || '—'
    case 'item': {
      const name = line.resource_name || line.itemName || line.resourceName || line.description || '—'
      const variant = line.resource_variant_label || line.variantLabel || line.specification || ''
      return variant && variant !== name ? `${name}\n${variant}` : name
    }
    case 'hsn_sac':
      return line.hsn_sac || '9993'
    case 'quantity':
      return qtyText(line.quantity ?? line.qty)
    case 'uom':
      return line.uom || 'PCS'
    case 'unit_price':
      return money(line.unit_price ?? line.rate)
    case 'gst_rate':
      return qtyText(line.gst_rate ?? line.gstRate ?? 0)
    case 'taxable_value':
      return money(line.taxable_value ?? line.unit_price ?? line.rate)
    case 'cgst_amount':
      return money(line.cgst_amount)
    case 'sgst_amount':
      return money(line.sgst_amount)
    case 'igst_amount':
      return money(line.igst_amount)
    case 'amount':
      return money(line.amount ?? line.total)
    case 'specification':
      return line.specification || line.resource_variant_label || '—'
    case 'description':
      return line.description || line.resource_name || '—'
    default: {
      const raw = line[colId]
      if (raw == null || raw === '') return '—'
      return String(raw)
    }
  }
}

function cellHtml(line, colId) {
  const text = resourceInvoicePrintCell(line, colId)
  if (colId === 'item' && text.includes('\n')) {
    const [title, sub] = text.split('\n')
    return `<div class="item-title">${escapeHtml(title)}</div><div class="item-sub">${escapeHtml(sub)}</div>`
  }
  return escapeHtml(text)
}

/**
 * Opens a clean print window with only the invoice (avoids modal/editor double pages + scroll cut-off).
 * Uses a fixed compact column set suitable for A4 portrait.
 */
export function buildResourceInvoicePrintHtml({
  org = {},
  invoice = {},
  billTo = {},
  lines = [],
  columns = RESOURCE_INVOICE_PRINT_COLUMNS,
  totals = null,
  notes = '',
  terms = '',
  statusLabel = 'Resource booking invoice',
  hideStatus = false,
} = {}) {
  const cols =
    Array.isArray(columns) && columns.length
      ? columns.map((c) => ({
          id: c.id || c,
          label: c.label || c.id || c,
          align: c.align || 'left',
          width: c.width || 'auto',
        }))
      : RESOURCE_INVOICE_PRINT_COLUMNS

  const displayTotal =
    totals?.total_amount != null
      ? Number(totals.total_amount)
      : totals?.total != null
        ? Number(totals.total)
        : lines.reduce((s, l) => s + (Number(l.amount ?? l.total) || 0), 0)

  const headerCells = cols
    .map(
      (c) =>
        `<th class="a-${c.align}"${c.width !== 'auto' ? ` style="width:${escapeHtml(c.width)}"` : ''}>${escapeHtml(c.label)}</th>`
    )
    .join('')

  const bodyRows = lines
    .map((line) => {
      const tds = cols
        .map((c) => `<td class="a-${c.align}">${cellHtml(line, c.id)}</td>`)
        .join('')
      return `<tr>${tds}</tr>`
    })
    .join('')

  const logo = org.logoUrl
    ? `<img class="logo" src="${escapeHtml(org.logoUrl)}" alt="" />`
    : ''

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(invoice.number || 'Resource invoice')}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #0f172a;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 11px;
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet { width: 100%; }
    .top {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .brand { display: flex; gap: 10px; align-items: flex-start; min-width: 0; }
    .logo { width: 44px; height: 44px; object-fit: contain; flex-shrink: 0; }
    .org { font-size: 15px; font-weight: 700; margin: 0 0 2px; }
    .meta { color: #64748b; font-size: 10px; margin: 0; }
    .right { text-align: right; flex-shrink: 0; }
    .badge {
      color: #4338ca;
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin: 0;
    }
    .inv-no { font-size: 14px; font-weight: 700; margin: 3px 0; }
    .grid2 {
      display: grid;
      grid-template-columns: 1.2fr 1fr;
      gap: 18px;
      margin-bottom: 12px;
    }
    .label {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #64748b;
      margin: 0 0 4px;
    }
    .name { font-weight: 600; margin: 0 0 2px; font-size: 12px; }
    .summary-card {
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 2px 0;
      font-size: 10px;
    }
    .summary-row.total {
      margin-top: 4px;
      padding-top: 6px;
      border-top: 1px solid #cbd5e1;
      font-weight: 700;
      font-size: 12px;
    }
    table.lines {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-top: 4px;
    }
    table.lines th,
    table.lines td {
      border: 1px solid #cbd5e1;
      padding: 6px 7px;
      vertical-align: top;
      overflow-wrap: anywhere;
      word-break: normal;
      white-space: normal;
    }
    table.lines th {
      background: #f1f5f9;
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.02em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    table.lines td { font-size: 10px; }
    .a-left { text-align: left; }
    .a-center { text-align: center; white-space: nowrap; }
    .a-right { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .item-title { font-weight: 600; color: #0f172a; }
    .item-sub { color: #64748b; font-size: 9px; margin-top: 1px; }
    .totals {
      margin-top: 10px;
      display: flex;
      justify-content: flex-end;
    }
    .totals-box {
      min-width: 220px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #fff;
    }
    .block { margin-top: 14px; page-break-inside: avoid; }
    .block p { white-space: pre-wrap; margin: 0; color: #475569; font-size: 10px; }
    @media print {
      html, body { height: auto !important; overflow: visible !important; }
      table.lines { page-break-inside: auto; }
      tr { page-break-inside: avoid; }
      thead { display: table-header-group; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="top">
      <div class="brand">
        ${logo}
        <div>
          <p class="org">${escapeHtml(org.name || 'Organization')}</p>
          ${org.email ? `<p class="meta">${escapeHtml(org.email)}</p>` : ''}
          ${org.phone ? `<p class="meta">${escapeHtml(org.phone)}</p>` : ''}
          ${org.gstin ? `<p class="meta">GSTIN: ${escapeHtml(org.gstin)}</p>` : ''}
        </div>
      </div>
      <div class="right">
        ${hideStatus ? '' : `<p class="badge">${escapeHtml(statusLabel)}</p>`}
        <p class="inv-no">${escapeHtml(invoice.number || '—')}</p>
        ${!hideStatus && invoice.status ? `<p class="meta">Status: ${escapeHtml(invoice.status)}</p>` : ''}
        <p class="meta">Issue: ${escapeHtml(invoice.date || '—')}</p>
        ${invoice.due ? `<p class="meta">Due: ${escapeHtml(invoice.due)}</p>` : ''}
        ${invoice.period ? `<p class="meta">Period: ${escapeHtml(invoice.period)}</p>` : ''}
      </div>
    </div>

    <div class="grid2">
      <div>
        <p class="label">Bill to</p>
        <p class="name">${escapeHtml(billTo.name || '—')}</p>
        ${billTo.code ? `<p class="meta">Code: ${escapeHtml(billTo.code)}</p>` : ''}
        ${billTo.email ? `<p class="meta">${escapeHtml(billTo.email)}</p>` : ''}
        ${billTo.address ? `<p class="meta">${escapeHtml(billTo.address)}</p>` : ''}
        ${
          billTo.state
            ? `<p class="meta">${escapeHtml(billTo.state)}${billTo.state_code ? ` (${escapeHtml(billTo.state_code)})` : ''}</p>`
            : ''
        }
        ${billTo.gstin ? `<p class="meta">GSTIN: ${escapeHtml(billTo.gstin)}</p>` : ''}
      </div>
      <div class="summary-card">
        <p class="label">Summary</p>
        <div class="summary-row"><span>Subtotal</span><span>${escapeHtml(money(totals?.subtotal))}</span></div>
        <div class="summary-row"><span>Taxable</span><span>${escapeHtml(money(totals?.taxable_amount))}</span></div>
        <div class="summary-row"><span>CGST</span><span>${escapeHtml(money(totals?.cgst_amount))}</span></div>
        <div class="summary-row"><span>SGST</span><span>${escapeHtml(money(totals?.sgst_amount))}</span></div>
        <div class="summary-row"><span>IGST</span><span>${escapeHtml(money(totals?.igst_amount))}</span></div>
        <div class="summary-row"><span>Tax</span><span>${escapeHtml(money(totals?.tax_amount))}</span></div>
        <div class="summary-row"><span>Paid</span><span>${escapeHtml(money(totals?.paid_amount))}</span></div>
        <div class="summary-row total"><span>Total</span><span>${escapeHtml(money(displayTotal))}</span></div>
      </div>
    </div>

    <table class="lines">
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows || `<tr><td colspan="${cols.length}">No line items</td></tr>`}</tbody>
    </table>

    <div class="totals">
      <div class="totals-box">
        <div class="summary-row"><span>Remaining</span><span>${escapeHtml(money(totals?.remaining_amount))}</span></div>
        <div class="summary-row total"><span>Invoice total</span><span>${escapeHtml(money(displayTotal))}</span></div>
      </div>
    </div>

    ${
      notes
        ? `<div class="block"><p class="label">Notes</p><p>${escapeHtml(notes)}</p></div>`
        : ''
    }
    ${
      terms
        ? `<div class="block"><p class="label">Terms</p><p>${escapeHtml(terms)}</p></div>`
        : ''
    }
  </div>
</body>
</html>`

  return html
}

export function openResourceInvoicePrint(options = {}) {
  const html = buildResourceInvoicePrintHtml(options)
  const printWindow = window.open('', '_blank', 'width=900,height=1100')
  if (!printWindow) return false

  printWindow.document.open()
  printWindow.document.write(html)
  printWindow.document.close()
  printWindow.focus()

  let printed = false
  const runPrint = () => {
    if (printed) return
    printed = true
    try {
      printWindow.print()
    } catch {
      /* user can print manually */
    }
  }

  const logoEl = printWindow.document.querySelector('img.logo')
  if (logoEl && !logoEl.complete) {
    logoEl.onload = () => setTimeout(runPrint, 50)
    logoEl.onerror = () => setTimeout(runPrint, 50)
    setTimeout(runPrint, 1200)
  } else if (printWindow.document.readyState === 'complete') {
    setTimeout(runPrint, 80)
  } else {
    printWindow.onload = () => setTimeout(runPrint, 80)
    setTimeout(runPrint, 400)
  }

  return true
}
