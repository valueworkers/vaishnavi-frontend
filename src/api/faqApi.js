import axios from 'axios'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

function authHeaders() {
  const accessToken = localStorage.getItem('access_token')
  if (!accessToken) return null
  return { Authorization: `Bearer ${accessToken}` }
}

function listFrom(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  if (Array.isArray(payload?.data)) return payload.data
  return []
}

export async function listFaqs({ ordering = 'topic', search = '' } = {}) {
  const headers = authHeaders()
  if (!headers) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  const { data } = await axios.get(`${base()}/api/content/faq/`, {
    headers,
    params: {
      ordering: ordering || undefined,
      search: search || undefined,
    },
  })
  return listFrom(data)
}

export async function createFaq({ topic, qanda }) {
  const headers = authHeaders()
  if (!headers) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  const { data } = await axios.post(
    `${base()}/api/content/faq/`,
    { topic, qanda },
    { headers }
  )
  return data
}

export async function updateFaq(id, { topic, qanda }) {
  const headers = authHeaders()
  if (!headers) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  const { data } = await axios.patch(
    `${base()}/api/content/faq/${encodeURIComponent(id)}/`,
    { topic, qanda },
    { headers }
  )
  return data
}

export async function deleteFaq(id) {
  const headers = authHeaders()
  if (!headers) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  await axios.delete(`${base()}/api/content/faq/${encodeURIComponent(id)}/`, { headers })
  return { ok: true }
}

export function notifyFaqContentUpdated() {
  window.dispatchEvent(new Event('faq-content-updated'))
}
