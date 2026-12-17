import {
  RESOURCE_INVOICE_PRINT_COLUMNS,
  resourceInvoicePrintCell,
} from '../../utils/resourceInvoicePrint'

function money(n) {
  const v = Number(n) || 0
  return `₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`
}

/**
 * On-screen preview for resource-booking invoice (matches print layout).
 */
export default function InvoiceDocumentPreview({
  org = {},
  invoice = {},
  billTo = {},
  lines = [],
  notes = '',
  terms = '',
  statusLabel = 'Resource booking invoice',
  showLead = false,
  showComplianceBadges = false,
  columns = RESOURCE_INVOICE_PRINT_COLUMNS,
  totals = null,
}) {
  const cols =
    Array.isArray(columns) && columns.length ? columns : RESOURCE_INVOICE_PRINT_COLUMNS

  const displayTotal =
    totals?.total_amount != null
      ? Number(totals.total_amount)
      : totals?.total != null
        ? Number(totals.total)
        : lines.reduce((s, l) => s + (Number(l.amount ?? l.total) || 0), 0)

  const renderCell = (line, colId) => {
    const text = resourceInvoicePrintCell(line, colId)
    if (colId === 'item' && text.includes('\n')) {
      const [title, sub] = text.split('\n')
      return (
        <span className="block">
          <span className="block font-semibold text-slate-900">{title}</span>
          <span className="block text-[10px] text-slate-500">{sub}</span>
        </span>
      )
    }
    return text
  }

  return (
    <div className="inventory-invoice-print rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-800 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex min-w-0 items-start gap-3">
          {org.logoUrl ? (
            <img src={org.logoUrl} alt="" className="h-11 w-11 rounded-md object-contain" />
          ) : null}
          <div className="min-w-0">
            <p className="text-base font-semibold text-slate-900">{org.name || 'Organization'}</p>
            {org.email ? <p className="text-xs text-slate-500">{org.email}</p> : null}
            {org.phone ? <p className="text-xs text-slate-500">{org.phone}</p> : null}
            {org.gstin ? <p className="text-xs text-slate-500">GSTIN: {org.gstin}</p> : null}
          </div>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">{statusLabel}</p>
          <p className="mt-1 text-sm font-semibold text-slate-900">{invoice.number || '—'}</p>
          {invoice.status ? <p className="text-xs text-slate-500">Status: {invoice.status}</p> : null}
          <p className="text-xs text-slate-500">Issue: {invoice.date || '—'}</p>
          {invoice.due ? <p className="text-xs text-slate-500">Due: {invoice.due}</p> : null}
          {invoice.period ? <p className="text-xs text-slate-500">Period: {invoice.period}</p> : null}
        </div>
      </div>

      {showLead ? <p className="mt-3 text-xs text-slate-500">{showLead}</p> : null}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Bill to</p>
          <p className="font-medium text-slate-900">{billTo.name || '—'}</p>
          {billTo.code ? <p className="text-xs text-slate-500">Code: {billTo.code}</p> : null}
          {billTo.email ? <p className="text-xs text-slate-500">{billTo.email}</p> : null}
          {billTo.address ? <p className="text-xs text-slate-500">{billTo.address}</p> : null}
          {billTo.state ? (
            <p className="text-xs text-slate-500">
              {billTo.state}
              {billTo.state_code ? ` (${billTo.state_code})` : ''}
            </p>
          ) : null}
          {billTo.gstin ? <p className="text-xs text-slate-500">GSTIN: {billTo.gstin}</p> : null}
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Summary</p>
          <div className="flex justify-between gap-2 py-0.5">
            <span>Subtotal</span>
            <span className="tabular-nums">{money(totals?.subtotal)}</span>
          </div>
          <div className="flex justify-between gap-2 py-0.5">
            <span>Tax</span>
            <span className="tabular-nums">{money(totals?.tax_amount)}</span>
          </div>
          <div className="flex justify-between gap-2 py-0.5">
            <span>CGST / SGST / IGST</span>
            <span className="tabular-nums">
              {money(totals?.cgst_amount)} / {money(totals?.sgst_amount)} / {money(totals?.igst_amount)}
            </span>
          </div>
          <div className="mt-1 flex justify-between gap-2 border-t border-slate-200 pt-1 font-semibold text-slate-900">
            <span>Total</span>
            <span className="tabular-nums">{money(displayTotal)}</span>
          </div>
        </div>
      </div>

      {showComplianceBadges ? (
        <div className="mt-2 flex flex-wrap gap-1">
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">GST</span>
        </div>
      ) : null}

      <div className="mt-3 overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-left text-[10px] sm:text-[11px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase text-slate-500">
              {cols.map((col) => (
                <th
                  key={col.id}
                  className={`whitespace-nowrap px-2 py-1.5 font-semibold ${
                    col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                  }`}
                  style={col.width && col.width !== 'auto' ? { width: col.width } : undefined}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id || `${l.itemName}-${l.date}`} className="border-b border-slate-100">
                {cols.map((col) => (
                  <td
                    key={col.id}
                    className={`px-2 py-1.5 align-top ${
                      col.align === 'right'
                        ? 'text-right tabular-nums whitespace-nowrap'
                        : col.align === 'center'
                          ? 'text-center whitespace-nowrap'
                          : 'text-left'
                    } ${col.id === 'item' ? 'break-words' : ''}`}
                  >
                    {renderCell(l, col.id)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex justify-end">
        <div className="min-w-[12rem] rounded-md border border-slate-200 px-3 py-2 text-xs">
          <div className="flex justify-between gap-3 py-0.5 text-slate-600">
            <span>Remaining</span>
            <span className="tabular-nums">{money(totals?.remaining_amount)}</span>
          </div>
          <div className="mt-1 flex justify-between gap-3 border-t border-slate-200 pt-1 text-sm font-bold text-slate-900">
            <span>Invoice total</span>
            <span className="tabular-nums">{money(displayTotal)}</span>
          </div>
        </div>
      </div>

      {notes ? (
        <div className="mt-4">
          <p className="text-[10px] font-semibold uppercase text-slate-500">Notes</p>
          <p className="whitespace-pre-line text-xs text-slate-600">{notes}</p>
        </div>
      ) : null}
      {terms ? (
        <div className="mt-3">
          <p className="text-[10px] font-semibold uppercase text-slate-500">Terms</p>
          <p className="whitespace-pre-line text-xs text-slate-600">{terms}</p>
        </div>
      ) : null}
    </div>
  )
}
