import axios from 'axios'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

function listFrom(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  if (Array.isArray(payload?.data)) return payload.data
  return []
}

export async function listOwners() {
  const { data } = await axios.get(`${base()}/api/auth/owner/`)
  return listFrom(data)
}

export async function createOwner(payload) {
  const { data } = await axios.post(`${base()}/api/auth/owner/`, payload)
  return data
}

export async function updateOwner(id, payload) {
  const { data } = await axios.patch(`${base()}/api/auth/owner/${id}/`, payload)
  return data
}

export async function deleteOwner(id) {
  await axios.delete(`${base()}/api/auth/owner/${id}/`)
  return { ok: true }
}

export async function getOwnerMe() {
  const { data } = await axios.get(`${base()}/api/auth/owner/me/`)
  return data
}

export async function updateOwnerMe(payload) {
  const { data } = await axios.patch(`${base()}/api/auth/owner/me/`, payload)
  return data
}
