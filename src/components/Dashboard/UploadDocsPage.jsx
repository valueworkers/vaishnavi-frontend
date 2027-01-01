import { useState } from 'react'
import { FiUpload } from 'react-icons/fi'
import PageHeader from '../wix-ui/PageHeader'
import StatusBanner from '../wix-ui/StatusBanner'
import ResourceExcelImportModal from './ResourceExcelImportModal'

const IMPORTS = [
  {
    kind: 'resources',
    title: 'Resources',
    description: 'Download the resource template, edit the Excel preview and the product cards, then import.',
  },
  {
    kind: 'daily',
    title: 'Daily Detailed Info',
    description: 'Download the daily mapping template, edit the Excel preview, then import.',
  },
]

export default function UploadDocsPage() {
  const [importKind, setImportKind] = useState('')
  const [banner, setBanner] = useState(null)

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <PageHeader
        eyebrow="Resources"
        title="Import Excel docs"
        description="Import Excel files for resources and Daily Detailed Info."
      />
      {banner ? <StatusBanner type={banner.type === 'success' ? 'success' : 'error'}>{banner.text}</StatusBanner> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {IMPORTS.map((item) => (
          <section key={item.kind} className="rounded-lg border border-slate-200 bg-white p-3">
            <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
            <p className="mt-1 text-xs text-slate-600">{item.description}</p>
            <button
              type="button"
              onClick={() => setImportKind(item.kind)}
              className="mt-3 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-9"
            >
              <FiUpload className="h-3.5 w-3.5" aria-hidden />
              Import Excel
            </button>
          </section>
        ))}
      </div>
      <ResourceExcelImportModal
        open={Boolean(importKind)}
        kind={importKind || 'resources'}
        onClose={() => setImportKind('')}
        labelledBy="upload-docs-import-excel-title"
        onImported={async (summary) => {
          setBanner({ type: 'success', text: summary })
        }}
      />
    </div>
  )
}
