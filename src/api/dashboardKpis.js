import axios from 'axios'

const getBase = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

/** Parent view → breakdown child API `period`. */
export const KPI_CHILD_PERIOD = {
  monthly: 'weekly',
  quarterly: 'monthly',
  yearly: 'quarterly',
}

const METRIC_ALIASES = {
  newStaffOnboarded: [
    'new_staff_onboarded',
    'newStaffOnboarded',
    'new_staff',
    'staff_onboarded',
  ],
  newCustomersOnboarded: [
    'new_customers_onboarded',
    'newCustomersOnboarded',
    'new_customers',
    'customers_onboarded',
    'active_patients',
  ],
  bookingsCreated: ['bookings_created', 'bookingsCreated', 'created_bookings'],
  bookingsFulfilled: ['bookings_fulfilled', 'bookingsFulfilled', 'fulfilled_bookings'],
  bookingsPreclosed: ['bookings_preclosed', 'bookingsPreclosed', 'preclosed_bookings'],
  amountCollected: ['amount_collected', 'amountCollected', 'revenue', 'total_collected'],
  staffPayout: ['staff_payout', 'staffPayout', 'payout_amount'],
  spendOther: [
    'spend_other',
    'spendOther',
    'spend_other_than_staff_payout',
    'other_spend',
  ],
  staffAbsent: ['staff_absent', 'staffAbsent', 'absent_staff'],
}

const pickNum = (src, keys) => {
  if (!src || typeof src !== 'object') return 0
  for (const k of keys) {
    if (src[k] != null && src[k] !== '') {
      const n = Number(src[k])
      if (Number.isFinite(n)) return n
    }
  }
  return 0
}

const cleanParams = (params) => {
  const out = {}
  for (const [k, v] of Object.entries(params || {})) {
    if (v == null || v === '') continue
    out[k] = v
  }
  return out
}

/** Unwrap `data` / `data.kpis` / `data.metrics` / `data.results` then map aliases. */
export const normalizeKpiRow = (raw) => {
  let src = raw
  if (raw && typeof raw === 'object') {
    if (raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) {
      src = raw.data
    }
    if (src.kpis && typeof src.kpis === 'object' && !Array.isArray(src.kpis)) {
      src = src.kpis
    } else if (src.metrics && typeof src.metrics === 'object' && !Array.isArray(src.metrics)) {
      src = src.metrics
    } else if (Array.isArray(src.results) && src.results[0] && typeof src.results[0] === 'object') {
      src = src.results[0]
    }
  }
  const out = {}
  for (const [uiKey, aliases] of Object.entries(METRIC_ALIASES)) {
    out[uiKey] = pickNum(src, aliases)
  }
  return out
}

export const emptyKpiRow = () => {
  const out = {}
  for (const key of Object.keys(METRIC_ALIASES)) out[key] = 0
  return out
}

export const isKpiRowAllZero = (row) => {
  if (!row) return true
  return Object.keys(METRIC_ALIASES).every((k) => !(Number(row[k]) || 0))
}

/**
 * GET /api/analytics/dashboard-kpis/?period=&start_date=&end_date=
 * @param {{ period: string, startDate?: string, endDate?: string, start_date?: string, end_date?: string }} args
 */
export async function fetchDashboardKpis({
  period,
  startDate,
  endDate,
  start_date,
  end_date,
} = {}) {
  const accessToken = localStorage.getItem('access_token')
  if (!accessToken) throw new Error('Not authenticated')
  const base = getBase()
  if (!base) throw new Error('Missing VITE_BASEURL_CARE')

  const { data } = await axios.get(`${base}/api/analytics/dashboard-kpis/`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    params: cleanParams({
      period: period ? String(period).toLowerCase() : undefined,
      start_date: start_date || startDate,
      end_date: end_date || endDate,
    }),
  })
  return normalizeKpiRow(data)
}

/** @deprecated Prefer fetchDashboardKpis — kept for callers using snake keys. */
export const fetchDashboardKpiRange = async ({ period, start_date, end_date }) =>
  fetchDashboardKpis({ period, start_date, end_date })

/**
 * Batch: Promise.all of one GET per `{ from, to }` with the same `period`.
 */
export async function fetchDashboardKpiStats(ranges, period = 'monthly') {
  const list = Array.isArray(ranges) ? ranges : []
  if (!list.length) return []
  return Promise.all(
    list.map(({ from, to }) =>
      fetchDashboardKpis({ period, startDate: from, endDate: to })
    )
  )
}

/**
 * §14.5: primary GET for selected view + parallel child GETs for breakdown.
 * Cards ← primary; table rows ← children; Total footer ← sum(children).
 */
export async function fetchKpiDashboardBundle({
  period,
  primary,
  children = [],
} = {}) {
  const view = String(period || 'monthly').toLowerCase()
  const childPeriod = KPI_CHILD_PERIOD[view] || null
  const childRanges = Array.isArray(children) ? children : []

  const tasks = [
    fetchDashboardKpis({
      period: view,
      startDate: primary?.from,
      endDate: primary?.to,
    }),
  ]

  if (childPeriod && childRanges.length) {
    for (const c of childRanges) {
      tasks.push(
        fetchDashboardKpis({
          period: childPeriod,
          startDate: c.from,
          endDate: c.to,
        })
      )
    }
  }

  const results = await Promise.all(tasks)
  const primaryRow = results[0] || emptyKpiRow()
  const childRows = childPeriod && childRanges.length ? results.slice(1) : []
  return { primary: primaryRow, children: childRows }
}
