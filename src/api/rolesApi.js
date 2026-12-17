import axios from 'axios'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

function listFrom(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.groups)) return payload.groups
  if (Array.isArray(payload?.permissions)) return payload.permissions
  if (Array.isArray(payload?.users)) return payload.users
  return []
}

export async function listGroups({ page = 1, pageSize = 100 } = {}) {
  const { data } = await axios.get(`${base()}/api/auth/groups/`, {
    params: { page, page_size: pageSize },
  })
  return listFrom(data)
}

export async function createGroup({ name, permissions = [] }) {
  const { data } = await axios.post(`${base()}/api/auth/groups/`, { name, permissions })
  return data
}

export async function updateGroup(id, payload) {
  const { data } = await axios.patch(`${base()}/api/auth/groups/${id}/`, payload)
  return data
}

export async function deleteGroup(id) {
  await axios.delete(`${base()}/api/auth/groups/${id}/`)
  return { ok: true }
}

export async function listPermissions({ page = 1, pageSize = 200, search = '' } = {}) {
  const { data } = await axios.get(`${base()}/api/auth/permissions/`, {
    params: { page, page_size: pageSize, search: search || undefined },
  })
  return { items: listFrom(data), raw: data }
}

export async function listPermissionsGrouped() {
  const { data } = await axios.get(`${base()}/api/auth/permissions/grouped/`)
  return data
}

export async function listUsers({ page = 1, pageSize = 50, search = '' } = {}) {
  const { data } = await axios.get(`${base()}/api/auth/users/`, {
    params: { page, page_size: pageSize, search: search || undefined },
  })
  return { items: listFrom(data), raw: data }
}

export async function listGroupUsers(groupId) {
  const { data } = await axios.get(`${base()}/api/auth/groups/${groupId}/users/`)
  return listFrom(data)
}

export async function addUsersToGroup(groupId, userIds) {
  const { data } = await axios.post(`${base()}/api/auth/groups/${groupId}/users/`, {
    user_ids: userIds,
  })
  return data
}

export async function removeUserFromGroup(groupId, userId) {
  await axios.delete(`${base()}/api/auth/groups/${groupId}/users/`, {
    params: { user_id: userId },
  })
  return { ok: true }
}
