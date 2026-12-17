import axios from 'axios'

const PATH = '/api/content/contacts/'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

function authHeaders() {
  const accessToken = localStorage.getItem('access_token')
  if (!accessToken) return null
  return { Authorization: `Bearer ${accessToken}` }
}

function listUrl() {
  return `${base()}${PATH}`
}

function detailUrl(id) {
  return `${listUrl().replace(/\/?$/, '/')}${encodeURIComponent(String(id))}/`
}

export async function listContacts({ ordering = '-created_at' } = {}) {
  const headers = authHeaders()
  if (!headers) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  const { data } = await axios.get(listUrl(), {
    headers,
    params: { ordering },
  })
  return data
}

export async function createContact(payload) {
  const headers = authHeaders()
  if (!headers) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  const { data } = await axios.post(listUrl(), payload, { headers })
  return data
}

export async function updateContact(id, payload) {
  const headers = authHeaders()
  if (!headers) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  const { data } = await axios.patch(detailUrl(id), payload, { headers })
  return data
}

export async function deleteContact(id) {
  const headers = authHeaders()
  if (!headers) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  await axios.delete(detailUrl(id), { headers })
  return { ok: true }
}
