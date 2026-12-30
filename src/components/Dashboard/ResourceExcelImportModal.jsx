import { useCallback, useRef, useState } from 'react'
import { FiLoader, FiUpload } from 'react-icons/fi'
import {
  downloadCatalogResourcesBulkImportTemplate,
  friendlyCareResourcesError,
  importCatalogResourcesBulk,
} from '../../api/careResourcesApi'
import { btnPrimary, btnSecondary } from '../../utils/ui'
import Modal from '../wix-ui/Modal'

const IMPORT_EXCEL_ACCEPT =
  '.xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel'

function isResourceImportExcelFile(file) {
  if (!file) return false
  const name = String(file.name || '').toLowerCase()
  const type = String(file.type || '')
  if (/\.(xlsx|xls)$/i.test(name)) return true
  return type.includes('sheet') || type.includes('excel') || type === 'application/vnd.ms-excel'
}

export default function ResourceExcelImportModal({ open, onClose, onImported, labelledBy = 'resource-import-excel-title' }) {
  const [importFile, setImportFile] = useState(null)
  const [importError, setImportError] = useState('')
  const [importing, setImporting] = useState(false)
  const [downloadingTemplate, setDownloadingTemplate] = useState(false)
  const importFileRef = useRef(null)

  const reset = useCallback(() => {
    setImportFile(null)
    setImportError('')
    if (importFileRef.current) importFileRef.current.value = ''
  }, [])

  const close = useCallback(() => {
    if (importing) return
    reset()
    onClose?.()
  }, [importing, onClose, reset])

  const onImportFilePick = (e) => {
    const next = e.target.files?.[0] || null
    setImportError('')
    if (!next) {
      setImportFile(null)
      return
    }
    if (!isResourceImportExcelFile(next)) {
      setImportFile(null)
      setImportError('Please choose an Excel file (.xlsx or .xls).')
      e.target.value = ''
      return
    }
    setImportFile(next)
  }

  const onDownloadImportTemplate = async () => {
    setDownloadingTemplate(true)
    setImportError('')
    try {
      await downloadCatalogResourcesBulkImportTemplate()
    } catch (err) {
      setImportError(friendlyCareResourcesError(err, 'Unable to download the template. Please try again.'))
    } finally {
      setDownloadingTemplate(false)
    }
  }

  const onImportExcel = async () => {
    if (!importFile) {
      setImportError('Choose an Excel file to import.')
      return
    }
    setImporting(true)
    setImportError('')
    try {
      const data = await importCatalogResourcesBulk({
        file: importFile,
        importUsage: true,
        dryRun: false,
      })
      const created = data?.created ?? data?.imported ?? data?.success_count
      const failed = data?.failed ?? data?.error_count
      const summary =
        created != null || failed != null
          ? `Imported ${created ?? 0} row(s)${failed ? `, ${failed} failed` : ''}.`
          : 'Excel import completed.'
      reset()
      onClose?.()
      await onImported?.(summary)
    } catch (err) {
      setImportError(friendlyCareResourcesError(err, 'Could not import the Excel file.'))
    } finally {
      setImporting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Import from Excel"
      description="Download the catalog template, fill daily resource usage, then upload the Excel file."
      labelledBy={labelledBy}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={close} disabled={importing}>
            Close
          </button>
          <button
            type="button"
            className={`${btnPrimary} inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50`}
            onClick={onImportExcel}
            disabled={!importFile || importing}
          >
            {importing ? <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FiUpload className="h-3.5 w-3.5" aria-hidden />}
            {importing ? 'Importing…' : 'Import'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-2">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">Required columns</p>
          <ul className="space-y-0.5 text-[11px] leading-snug text-slate-600">
            <li>Download the template first and keep its column headers</li>
            <li>Resource and variant IDs must be integer catalog PKs, not Wix UUIDs</li>
            <li>Imported rows appear in Daily Summary after a successful upload</li>
          </ul>
        </div>
        <button
          type="button"
          onClick={onDownloadImportTemplate}
          disabled={downloadingTemplate || importing}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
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
            className="block w-full cursor-pointer rounded-md border border-slate-200 bg-white px-2 py-1.5 text-base text-slate-700 file:mr-2 file:rounded file:border-0 file:bg-indigo-600 file:px-2 file:py-1 file:text-[11px] file:font-semibold file:text-white hover:file:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 sm:text-xs"
          />
          {importFile ? (
            <p className="mt-1 truncate text-[11px] text-slate-600" title={importFile.name}>
              Selected: {importFile.name}
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-slate-500">Accepts .xlsx or .xls.</p>
          )}
        </div>
        {importError ? (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2" role="alert">
            <p className="text-xs font-medium text-rose-700">{importError}</p>
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
