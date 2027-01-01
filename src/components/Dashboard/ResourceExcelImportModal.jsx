import { useCallback, useRef, useState } from 'react'
import * as XLSX from 'xlsx'
import { FiLoader, FiUpload } from 'react-icons/fi'
import {
  downloadCatalogResourcesBulkImportTemplate,
  downloadPatientResourcesBulkImportTemplate,
  importCatalogResourcesJson,
  importPatientResourcesJson,
} from '../../api/careResourcesApi'
import { assertDailyMappingSheets, dailyImportPayloadFromSheets, dailyMappingSheetIndex } from '../../utils/dailyMappingImport'
import {
  resourceDraftsFromSheets,
  resourceImportPayloadFromDrafts,
  resourceSheetsFromDrafts,
} from '../../utils/resourceBulkImport'
import { btnPrimary, btnSecondary } from '../../utils/ui'
import Modal from '../wix-ui/Modal'
import ResourceImportProductPreview from './ResourceImportProductPreview'

const IMPORT_EXCEL_ACCEPT =
  '.xlsx,.xls,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel'
const MAX_IMPORT_BYTES = 10 * 1024 * 1024

function isResourceImportExcelFile(file) {
  if (!file) return false
  const name = String(file.name || '').toLowerCase()
  const type = String(file.type || '')
  if (/\.(xlsx|xls|xlsm)$/i.test(name)) return true
  return type.includes('sheet') || type.includes('excel') || type === 'application/vnd.ms-excel'
}

const cellText = (value) => (value == null ? '' : String(value))

function colLetter(index) {
  let n = index + 1
  let label = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    label = String.fromCharCode(65 + rem) + label
    n = Math.floor((n - 1) / 26)
  }
  return label
}

function sheetRows(sheet) {
  if (!sheet?.['!ref']) return []
  const range = XLSX.utils.decode_range(sheet['!ref'])
  const rows = []
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row = []
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })]
      row.push(cell ? cellText(XLSX.utils.format_cell(cell)) : '')
    }
    rows.push(row)
  }
  return rows
}

async function readExcelPreview(file) {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  return workbook.SheetNames.map((name) => ({ name, rows: sheetRows(workbook.Sheets[name]) }))
}

function padRow(row, colCount) {
  const next = Array.isArray(row) ? [...row] : []
  while (next.length < colCount) next.push('')
  return next
}

function responseText(value) {
  if (value == null) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map(responseText).join(' ')
  if (typeof value === 'object') return Object.values(value).map(responseText).join(' ')
  return ''
}

function importFailureMessage(err) {
  const raw = responseText(err?.response?.data).toLowerCase()
  if (/duplicate|already|unique/.test(raw)) {
    return 'A handle or SKU is already used. Change those values and try again.'
  }
  if (/variant/.test(raw)) {
    return 'Check the variants. Each variant needs its choices, then import again.'
  }
  if (/image/.test(raw)) {
    return 'Check the image links, then import again.'
  }
  return 'Could not import these resources. Check the edited rows and try again.'
}

function dailyImportFailureMessage(err) {
  const raw = responseText(err?.response?.data).toLowerCase()
  if (/patient/.test(raw)) return 'Check the patient id and patient name, then import again.'
  if (/variant/.test(raw)) return 'Check the variant id, or leave variant blank, then import again.'
  if (/resource/.test(raw)) return 'Check the resource name, then import again.'
  if (/date/.test(raw)) return 'Check the dates, then import again.'
  return 'Could not import these daily rows. Check the edited rows and try again.'
}

function importSummary(data, kind) {
  const summary = data?.summary
  if (summary && typeof summary === 'object') {
    if (kind === 'daily') {
      const created = summary.usage_created ?? 0
      const failed = summary.usage_failed ?? 0
      return `Imported ${created} usage row(s)${failed ? `, ${failed} failed` : ''}.`
    }
    const created = summary.resources_created ?? 0
    const updated = summary.resources_updated ?? 0
    const failed = summary.resources_failed ?? 0
    const bits = [`Imported ${created} resource(s)`]
    if (updated) bits.push(`${updated} updated`)
    if (failed) bits.push(`${failed} failed`)
    return `${bits.join(', ')}.`
  }
  const created = data?.created ?? data?.imported ?? data?.success_count
  const failed = data?.failed ?? data?.error_count
  if (created != null || failed != null) {
    return `Imported ${created ?? 0} row(s)${failed ? `, ${failed} failed` : ''}.`
  }
  return 'Excel import completed.'
}

const IMPORT_COPY = {
  resources: {
    title: 'Import resources',
    description: 'Download the template, upload the Excel file, then edit the Excel preview and the product cards before import.',
    note: 'Open one product at a time to check it. Variant price is the full price for that variant. Leave it blank to use the product price. Replace the example product before importing.',
  },
  daily: {
    title: 'Import Daily Detailed Info',
    description: 'Download the template, upload the Excel file, then edit the preview before import.',
    note: 'Keep Date, Patient Id, Patient Name, Resource, Variant, and Quantity. Variant is the variant id, or blank. Replace any sample rows before importing.',
  },
}

export default function ResourceExcelImportModal({
  open,
  onClose,
  onImported,
  labelledBy = 'resource-import-excel-title',
  kind = 'resources',
}) {
  const copy = IMPORT_COPY[kind] || IMPORT_COPY.resources
  const [importFile, setImportFile] = useState(null)
  const [importError, setImportError] = useState('')
  const [importing, setImporting] = useState(false)
  const [downloadingTemplate, setDownloadingTemplate] = useState(false)
  const [preview, setPreview] = useState([])
  const [productDrafts, setProductDrafts] = useState([])
  const [previewSheet, setPreviewSheet] = useState(0)
  const [previewing, setPreviewing] = useState(false)
  const importFileRef = useRef(null)
  const previewSeq = useRef(0)

  const reset = useCallback(() => {
    previewSeq.current += 1
    setImportFile(null)
    setImportError('')
    setPreview([])
    setProductDrafts([])
    setPreviewSheet(0)
    setPreviewing(false)
    if (importFileRef.current) importFileRef.current.value = ''
  }, [])

  const close = useCallback(() => {
    if (importing) return
    reset()
    onClose?.()
  }, [importing, onClose, reset])

  const onImportFilePick = async (e) => {
    const next = e.target.files?.[0] || null
    const seq = previewSeq.current + 1
    previewSeq.current = seq
    setImportError('')
    setPreview([])
    setProductDrafts([])
    setPreviewSheet(0)
    if (!next) {
      setImportFile(null)
      return
    }
    if (!isResourceImportExcelFile(next)) {
      setImportFile(null)
      setImportError('Please choose an Excel file (.xlsx, .xls, or .xlsm).')
      e.target.value = ''
      return
    }
    if (next.size > MAX_IMPORT_BYTES) {
      setImportFile(null)
      setImportError('Choose an Excel file under 10 MB.')
      e.target.value = ''
      return
    }
    setImportFile(next)
    setPreviewing(true)
    try {
      const sheets = await readExcelPreview(next)
      if (seq !== previewSeq.current) return
      if (!sheets.length || sheets.every((sheet) => sheet.rows.length === 0)) {
        setImportFile(null)
        setImportError('This Excel file has no rows to preview.')
        e.target.value = ''
        return
      }
      if (kind === 'resources') {
        const drafts = resourceDraftsFromSheets(sheets)
        setProductDrafts(drafts)
        setPreview(resourceSheetsFromDrafts(sheets, drafts))
      } else {
        assertDailyMappingSheets(sheets)
        setPreview(sheets)
      }
      setPreviewSheet(
        kind === 'resources'
          ? Math.max(0, sheets.findIndex((sheet) => /^products$/i.test(sheet.name)))
          : dailyMappingSheetIndex(sheets)
      )
    } catch (err) {
      if (seq !== previewSeq.current) return
      setImportFile(null)
      setImportError(
        (kind === 'resources' && /Products sheet|column headers|template/i.test(err?.message || '')) ||
          (kind === 'daily' && /daily mapping columns|template/i.test(err?.message || ''))
          ? err.message
          : 'Could not read this Excel file. Try another Excel file.'
      )
      e.target.value = ''
    } finally {
      if (seq === previewSeq.current) setPreviewing(false)
    }
  }

  const onDownloadImportTemplate = async () => {
    setDownloadingTemplate(true)
    setImportError('')
    try {
      if (kind === 'daily') await downloadPatientResourcesBulkImportTemplate()
      else await downloadCatalogResourcesBulkImportTemplate()
    } catch (err) {
      setImportError(
        err?.response?.status === 401
          ? 'Your login has expired. Please sign in again.'
          : err?.response?.status === 403
            ? 'You do not have permission to download this template.'
            : err?.response?.status === 404
              ? 'The template download is not available. Please try again later.'
              : err?.message === 'Could not download the import template.'
                ? 'The server did not return an Excel template. Please try again.'
                : 'Unable to download the template. Please try again.'
      )
    } finally {
      setDownloadingTemplate(false)
    }
  }

  const syncDraftsFromSheets = (sheets) => {
    if (kind !== 'resources') return
    try {
      setProductDrafts(resourceDraftsFromSheets(sheets))
    } catch (err) {
      setImportError(err?.message || 'Could not read the Products sheet.')
    }
  }

  const updateCell = (rowIndex, cellIndex, value) => {
    const next = preview.map((sheet, sheetIndex) => {
      if (sheetIndex !== previewSheet) return sheet
      const colCount = Math.max(cellIndex + 1, ...sheet.rows.map((row) => row.length), 1)
      const rows = sheet.rows.map((row, index) => {
        const padded = padRow(row, colCount)
        if (index === rowIndex) padded[cellIndex] = value
        return padded
      })
      return { ...sheet, rows }
    })
    setPreview(next)
    if (kind === 'resources' && /^products$/i.test(next[previewSheet]?.name || '')) syncDraftsFromSheets(next)
  }

  const addPreviewRow = () => {
    const next = preview.map((sheet, sheetIndex) => {
      if (sheetIndex !== previewSheet) return sheet
      const colCount = Math.max(...sheet.rows.map((row) => row.length), 1)
      return { ...sheet, rows: [...sheet.rows.map((row) => padRow(row, colCount)), Array(colCount).fill('')] }
    })
    setPreview(next)
    if (kind === 'resources' && /^products$/i.test(next[previewSheet]?.name || '')) syncDraftsFromSheets(next)
  }

  const onProductDraftsChange = (drafts) => {
    setProductDrafts(drafts)
    setPreview((sheets) => resourceSheetsFromDrafts(sheets, drafts))
  }

  const onImportExcel = async () => {
    if (!importFile || previewing || preview.length === 0) {
      setImportError('Choose an Excel file and check the preview before importing.')
      return
    }
    setImporting(true)
    setImportError('')
    try {
      const data =
        kind === 'daily'
          ? await importPatientResourcesJson(dailyImportPayloadFromSheets(preview))
          : await importCatalogResourcesJson(resourceImportPayloadFromDrafts(productDrafts))
      const summary =
        kind === 'daily'
          ? Array.isArray(data)
            ? `Imported ${data.length} daily row(s).`
            : importSummary(data, kind)
          : Array.isArray(data)
            ? `Imported ${data.length} resource(s).`
            : importSummary(data, kind)
      reset()
      onClose?.()
      await onImported?.(summary)
    } catch (err) {
      setImportError(
        err?.response
          ? err.response.status === 401
            ? 'Your login has expired. Please sign in again.'
            : kind === 'daily'
              ? dailyImportFailureMessage(err)
              : importFailureMessage(err)
          : err?.message || 'Could not import the Excel file.'
      )
    } finally {
      setImporting(false)
    }
  }

  const activeSheet = preview[previewSheet]
  const colCount = activeSheet?.rows.reduce((max, row) => Math.max(max, row.length), 0) || 0

  return (
    <Modal
      open={open}
      onClose={close}
      title={copy.title}
      description={copy.description}
      labelledBy={labelledBy}
      size={preview.length ? 'full' : 'default'}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={close} disabled={importing}>
            Close
          </button>
          <button
            type="button"
            className={`${btnPrimary} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50`}
            onClick={onImportExcel}
            disabled={!importFile || previewing || preview.length === 0 || importing}
          >
            {importing ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FiUpload className="h-3.5 w-3.5" aria-hidden />}
            {importing ? 'Importing…' : 'Import'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-2">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">Required columns</p>
          <ul className="space-y-0.5 text-xs leading-snug text-slate-600">
            <li>Download the template first and keep its column headers</li>
            {kind === 'daily' ? <li>Use Date, Patient Id, Patient Name, Resource, Variant, and Quantity from the downloaded template</li> : <li>Collections can be separated by commas. Put each image link on its own line.</li>}
            <li>{copy.note}</li>
          </ul>
        </div>
        <button
          type="button"
          onClick={onDownloadImportTemplate}
          disabled={downloadingTemplate || importing}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9"
        >
          {downloadingTemplate ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          {downloadingTemplate ? 'Downloading…' : 'Download Excel template'}
        </button>
        <div>
          <label htmlFor={`${labelledBy}-file`} className="mb-1 block text-xs font-medium text-slate-700">
            Upload file
          </label>
          <input
            ref={importFileRef}
            id={`${labelledBy}-file`}
            type="file"
            accept={IMPORT_EXCEL_ACCEPT}
            onChange={onImportFilePick}
            disabled={importing}
            className="block w-full cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1.5 text-base text-slate-700 file:mr-2 file:rounded file:border-0 file:bg-indigo-600 file:px-2 file:py-1 file:text-xs file:font-semibold file:text-white hover:file:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:text-xs"
          />
          {importFile ? (
            <p className="mt-1 truncate text-xs text-slate-600" title={importFile.name}>
              Selected: {importFile.name}
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-500">Accepts .xlsx, .xls, or .xlsm, up to 10 MB.</p>
          )}
        </div>
        {previewing ? (
          <p className="text-xs text-slate-600" role="status">
            Reading the Excel file…
          </p>
        ) : null}
        {activeSheet ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-700">
                Excel preview · {activeSheet.name} · {activeSheet.rows.length} row(s)
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btnSecondary} onClick={addPreviewRow} disabled={importing}>
                  Add row
                </button>
              </div>
            </div>
            {preview.length > 1 ? (
              <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Excel sheets">
                {preview.map((sheet, index) => (
                  <button
                    key={sheet.name}
                    type="button"
                    role="tab"
                    aria-selected={previewSheet === index}
                    onClick={() => setPreviewSheet(index)}
                    className={`min-h-11 shrink-0 rounded-md px-2 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-9 ${
                      previewSheet === index ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {sheet.name}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="max-h-80 min-w-0 overflow-auto rounded-md border border-slate-200">
              <table className="min-w-full border-collapse text-left text-xs text-slate-700">
                <caption className="sr-only">{activeSheet.name} spreadsheet preview</caption>
                <thead className="sticky top-0 bg-slate-100">
                  <tr>
                    <th scope="col" className="sticky left-0 z-10 border border-slate-200 bg-slate-100 px-2 py-1 text-center font-semibold text-slate-500">
                      <span className="sr-only">Row</span>
                    </th>
                    {Array.from({ length: colCount }, (_, index) => (
                      <th key={index} scope="col" className="border border-slate-200 px-2 py-1 text-center font-semibold text-slate-500">
                        {colLetter(index)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeSheet.rows.map((row, rowIndex) => (
                    <tr key={rowIndex} className={rowIndex === 0 ? 'bg-slate-50 font-semibold text-slate-900' : ''}>
                      <th scope="row" className="sticky left-0 border border-slate-200 bg-slate-50 px-2 py-1 text-center font-medium text-slate-500">
                        {rowIndex + 1}
                      </th>
                      {Array.from({ length: colCount }, (_, cellIndex) => (
                        <td key={cellIndex} className="border border-slate-200 p-0">
                          <input
                            value={row[cellIndex] || ''}
                            onChange={(e) => updateCell(rowIndex, cellIndex, e.target.value)}
                            disabled={importing}
                            aria-label={`${activeSheet.name}, row ${rowIndex + 1}, column ${colLetter(cellIndex)}`}
                            className="min-h-11 w-full min-w-28 bg-transparent px-2 py-1 text-base text-slate-900 outline-none focus:bg-indigo-50 focus:ring-1 focus:ring-inset focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-8 sm:text-xs"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
        {kind === 'resources' && preview.length ? (
          <ResourceImportProductPreview products={productDrafts} onChange={onProductDraftsChange} disabled={importing} />
        ) : null}
        {importError ? (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2" role="alert">
            <p className="text-xs font-medium text-rose-700">{importError}</p>
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
