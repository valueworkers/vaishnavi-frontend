import axios from 'axios'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

function listFrom(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  if (Array.isArray(payload?.data)) return payload.data
  return []
}

export async function listOpsAdmins() {
  const { data } = await axios.get(`${base()}/api/auth/ops-admins/`)
  return listFrom(data)
}

export async function createOpsAdmin(payload) {
  const { data } = await axios.post(`${base()}/api/auth/ops-admins/`, payload)
  return data
}

export async function updateOpsAdmin(id, payload) {
  const { data } = await axios.patch(`${base()}/api/auth/ops-admins/${id}/`, payload)
  return data
}

export async function deleteOpsAdmin(id) {
  await axios.delete(`${base()}/api/auth/ops-admins/${id}/`)
  return { ok: true }
}
