import axios from 'axios'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

function authHeaders(extra = {}) {
  const accessToken = localStorage.getItem('access_token')
  if (!accessToken) return { ...extra }
  return { Authorization: `Bearer ${accessToken}`, ...extra }
}

function listFrom(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.services)) return payload.services
  if (Array.isArray(payload?.packages)) return payload.packages
  return []
}

/** GET /api/catalog/public-services/service_dropdown/?service_type= */
export async function fetchPublicServiceDropdown(serviceType) {
  const { data } = await axios.get(`${base()}/api/catalog/public-services/service_dropdown/`, {
    params: { service_type: serviceType || undefined },
  })
  return listFrom(data)
}

/**
 * GET /api/billing/packages/by_belongs_to/
 * Fallback: GET /api/billing/packages/?object_id=&package_type=&is_active=true
 * Returns [] when none found (never throws solely for empty/404).
 */
export async function fetchPackagesByBelongsTo({ entity = 'service', id, packageType } = {}) {
  if (id == null || id === '') return []

  const entityVariants = Array.from(
    new Set(
      [entity, String(entity || '').toLowerCase(), String(entity || '').toLowerCase() === 'venue' ? 'Venue' : null].filter(
        Boolean
      )
    )
  )

  for (const ent of entityVariants) {
    try {
      const { data } = await axios.get(`${base()}/api/billing/packages/by_belongs_to/`, {
        headers: authHeaders(),
        params: {
          entity: ent,
          id,
          package_type: packageType || undefined,
        },
      })
      const list = listFrom(data)
      if (list.length) return list
    } catch {
      /* try next entity variant / fallback */
    }
  }

  try {
    const { data } = await axios.get(`${base()}/api/billing/packages/`, {
      headers: authHeaders(),
      params: {
        object_id: id,
        package_type: packageType || undefined,
        is_active: true,
      },
    })
    const typed = listFrom(data)
    if (typed.length || !packageType) return typed
  } catch (err) {
    const status = err?.response?.status
    if (status !== 404 && !packageType) throw err
  }

  // Untyped object_id fallback when typed filter returned empty
  if (packageType) {
    try {
      const { data } = await axios.get(`${base()}/api/billing/packages/`, {
        headers: authHeaders(),
        params: { object_id: id, is_active: true },
      })
      return listFrom(data)
    } catch (err) {
      const status = err?.response?.status
      if (status === 404) return []
      throw err
    }
  }

  return []
}

export function friendlyPackagesError(err, fallback = 'Could not load packages. Please try again.') {
  const status = err?.response?.status
  if (status === 404) return 'No packages found for this selection.'
  const data = err?.response?.data
  const raw =
    (typeof data?.detail === 'string' && data.detail) ||
    (typeof data?.message === 'string' && data.message) ||
    (typeof data === 'string' && data) ||
    err?.message ||
    ''
  const lower = String(raw).toLowerCase()
  if (!raw || lower === 'not found' || lower.includes('not found')) {
    return 'No packages found for this selection.'
  }
  return String(raw).trim() || fallback
}

/** GET /api/billing/availability/?patient_id=&month=&year= */
export async function fetchPatientAvailability({ patientId, month, year }) {
  const { data } = await axios.get(`${base()}/api/billing/availability/`, {
    headers: authHeaders(),
    params: {
      patient_id: patientId,
      month,
      year,
    },
  })
  return data
}

/** POST /api/billing/bookings/ */
export async function createBillingBooking(payload) {
  const { data } = await axios.post(`${base()}/api/billing/bookings/`, payload, {
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
  return data
}

/**
 * POST /api/billing/payments/upfront-payment/
 * Body: { primary_order_id, amount, method, reference, paid_date }
 * method: CASH | UPI | CARD | BANK | CHEQUE
 */
export async function submitUpfrontPayment({
  primary_order_id,
  amount,
  method,
  reference = 'upfront-payment',
  paid_date,
}) {
  const { data } = await axios.post(
    `${base()}/api/billing/payments/upfront-payment/`,
    {
      primary_order_id: Number(primary_order_id),
      amount: typeof amount === 'number' ? amount.toFixed(2) : String(amount),
      method,
      reference: String(reference || 'upfront-payment').trim() || 'upfront-payment',
      paid_date,
    },
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return data
}

/** POST /api/billing/contact-bookings/ */
export async function createContactBooking(payload) {
  const { data } = await axios.post(`${base()}/api/billing/contact-bookings/`, payload, {
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
  return data
}
