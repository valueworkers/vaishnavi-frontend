import axios from 'axios'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

function authHeaders(extra = {}) {
  const accessToken = localStorage.getItem('access_token')
  if (!accessToken) {
    const err = new Error('Please sign in again.')
    err.status = 401
    throw err
  }
  return { Authorization: `Bearer ${accessToken}`, ...extra }
}

export async function getProfile() {
  const { data } = await axios.get(`${base()}/api/auth/profile/`, {
    headers: authHeaders(),
  })
  return data
}

export async function updateProfile(payload, { profilePic } = {}) {
  if (profilePic) {
    const formData = new FormData()
    Object.entries(payload || {}).forEach(([key, value]) => {
      formData.append(key, value == null ? '' : String(value))
    })
    formData.append('profile_pic', profilePic)
    const { data } = await axios.put(`${base()}/api/auth/profile/`, formData, {
      headers: authHeaders(),
    })
    return data
  }

  const { data } = await axios.put(`${base()}/api/auth/profile/`, payload, {
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
  return data
}

export async function changePassword({ old_password, new_password }) {
  const { data } = await axios.post(
    `${base()}/api/auth/change-password/`,
    { old_password, new_password },
    { headers: authHeaders({ 'Content-Type': 'application/json' }) }
  )
  return data
}

export function mirrorProfileIntoAuthUser(responseData, fallbackForm = {}) {
  const updatedUser = responseData?.user || responseData || {}
  let current = {}
  try {
    current = JSON.parse(localStorage.getItem('authUser') || '{}')
  } catch {
    current = {}
  }

  const next = {
    ...current,
    first_name: updatedUser.first_name ?? current.first_name,
    middle_name: updatedUser.middle_name ?? current.middle_name,
    last_name: updatedUser.last_name ?? current.last_name,
    email: updatedUser.email ?? fallbackForm.email ?? current.email,
    mobile_number: updatedUser.mobile_number ?? fallbackForm.phone ?? current.mobile_number,
    address: updatedUser.address ?? fallbackForm.address ?? current.address,
    profile_pic:
      updatedUser.profile_pic ||
      responseData?.profile_pic ||
      current.profile_pic ||
      null,
    avatar: updatedUser.avatar || responseData?.avatar || current.avatar || null,
    profile_picture:
      updatedUser.profile_picture ||
      responseData?.profile_picture ||
      current.profile_picture ||
      null,
  }

  localStorage.setItem('authUser', JSON.stringify(next))
  window.dispatchEvent(new Event('auth-changed'))
  return next
}
