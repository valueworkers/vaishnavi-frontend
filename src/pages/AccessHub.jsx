import { useEffect, useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import Roles from '../components/access/Roles'
import CoOwners from '../components/access/CoOwners'
import RoleAssignments from '../components/access/RoleAssignments'
import { isTenantAuthenticated } from '../api/tenantAuth'
import { isCustomer } from '../utils/authRoles'

const TABS = [
  { key: 'roles', label: 'Roles' },
  { key: 'co-owners', label: 'Co-owners' },
  { key: 'assignments', label: 'Assignments' },
]

function getAuthUser() {
  try {
    const raw = localStorage.getItem('authUser')
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export default function AccessHub() {
  const [searchParams, setSearchParams] = useSearchParams()
  const authUser = useMemo(() => getAuthUser(), [])

  const tabParam = searchParams.get('tab') || 'roles'
  const tab = TABS.some((t) => t.key === tabParam) ? tabParam : 'roles'

  const setTab = (next) => {
    const params = new URLSearchParams(searchParams)
    params.set('tab', next)
    setSearchParams(params, { replace: true })
  }

  const [banner, setBanner] = useState(null)

  useEffect(() => {
    if (!banner) return undefined
    const t = setTimeout(() => setBanner(null), 4000)
    return () => clearTimeout(t)
  }, [banner])

  if (!isTenantAuthenticated()) {
    return <Navigate to="/login" replace />
  }
  if (isCustomer(authUser)) {
    return <Navigate to="/customize-profile" replace />
  }

  return (
    <div className="min-h-dvh bg-slate-50">
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
        <header className="mb-6">
          <p className="text-[11px] font-bold uppercase tracking-wide text-teal-700">Access</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Roles &amp; assignments
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-500">
            Manage permission groups, co-owners, ops admins, and group members.
          </p>
        </header>

        <div
          role="tablist"
          aria-label="Access sections"
          className="mb-6 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1"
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
                className={`rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 ${
                  active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            )
          })}
        </div>

        {banner ? (
          <div
            role="status"
            className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
              banner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {banner.text}
          </div>
        ) : null}

        <div role="tabpanel" className="min-w-0">
          {tab === 'roles' ? <Roles setBanner={setBanner} /> : null}
          {tab === 'co-owners' ? <CoOwners setBanner={setBanner} /> : null}
          {tab === 'assignments' ? <RoleAssignments setBanner={setBanner} /> : null}
        </div>
      </div>
    </div>
  )
}
