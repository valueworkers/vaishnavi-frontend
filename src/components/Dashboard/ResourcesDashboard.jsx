import { useState } from 'react'
import ResourcesPage from './ResourcesPage'
import ResourceBooking from './ResourceBooking'

const TABS = [
  { key: 'resources', label: 'Resources' },
  { key: 'booking', label: 'Resource Booking' },
]

const ResourcesDashboard = () => {
  const [tab, setTab] = useState('resources')

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        role="tablist"
        aria-label="Resources sections"
        className="inline-flex w-fit flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1"
      >
        {TABS.map((t) => {
          const active = tab === t.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      <div role="tabpanel" className="min-w-0">
        {tab === 'resources' ? <ResourcesPage /> : <ResourceBooking />}
      </div>
    </div>
  )
}

export default ResourcesDashboard
