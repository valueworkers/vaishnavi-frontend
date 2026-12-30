import { useState } from 'react'
import ResourcesPage from './ResourcesPage'
import ResourceBooking from './ResourceBooking'

const TABS = [
  { key: 'resources', label: 'Resources' },
  { key: 'booking', label: 'Resource Booking' },
]

const ResourcesDashboard = () => {
  const [tab, setTab] = useState('resources')
  const [resourcesToolbarHost, setResourcesToolbarHost] = useState(null)
  const [bookingToolbarHost, setBookingToolbarHost] = useState(null)

  return (
    <div className="@container flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-col gap-1.5 @min-[54rem]:flex-row @min-[54rem]:flex-nowrap @min-[54rem]:items-center @min-[54rem]:gap-1.5">
        <div
          role="tablist"
          aria-label="Resources sections"
          className="inline-flex w-fit shrink-0 flex-nowrap rounded-lg border border-slate-200 bg-slate-50 p-0.5"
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
                className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 ${
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            )
          })}
        </div>
        {tab === 'resources' ? (
          <div ref={setResourcesToolbarHost} className="flex min-w-0 w-full items-center @min-[54rem]:w-auto @min-[54rem]:flex-1" />
        ) : null}
        {tab === 'booking' ? <div ref={setBookingToolbarHost} className="flex min-w-0 w-full items-center @min-[54rem]:w-auto @min-[54rem]:flex-1" /> : null}
      </div>

      <div role="tabpanel" className="min-w-0">
        {tab === 'resources' ? <ResourcesPage toolbarHost={resourcesToolbarHost} /> : <ResourceBooking toolbarHost={bookingToolbarHost} />}
      </div>
    </div>
  )
}

export default ResourcesDashboard
