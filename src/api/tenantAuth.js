import axios from 'axios'
import { resolveCurrentTenantSlug } from '../utils/tenantHeader'

const base = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '')

export function isTenantAuthenticated() {
  return Boolean(localStorage.getItem('access_token') || localStorage.getItem('authUser'))
}

export function clearTenantAuthLocal() {
  localStorage.removeItem('access_token')
  localStorage.removeItem('refresh_token')
  localStorage.removeItem('authUser')
  localStorage.removeItem('user_type')
  localStorage.removeItem('authTokens')
  window.dispatchEvent(new Event('auth-changed'))
}

export function saveTenantAuthSession(payload = {}) {
  const user = payload.user || {}
  const roleRaw = user.user_type || user.primary_role || user.role || payload.user_type || ''
  const role = String(roleRaw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')
  const userData = {
    id: user.id,
    email: user.email,
    mobile_number: user.mobile_number,
    first_name: user.first_name,
    last_name: user.last_name,
    middle_name: user.middle_name,
    profile_pic: user.profile_pic || payload.profile_pic || null,
    profile_picture: user.profile_picture || payload.profile_picture || null,
    avatar: user.avatar || payload.avatar || null,
    user_type: role,
    primary_role: user.primary_role || role,
    role: user.role || role,
    address: user.address,
    city: user.city,
    gender: user.gender,
    has_venues: user.has_venues,
    has_services: user.has_services,
    has_resources: user.has_resources,
  }

  const tokens = payload.tokens || {}
  const access = tokens.access || tokens.access_token || payload.access
  const refresh = tokens.refresh || tokens.refresh_token || payload.refresh
  if (access) {
    localStorage.setItem('access_token', access)
    localStorage.setItem(
      'authTokens',
      JSON.stringify({ access_token: access, refresh_token: refresh || null })
    )
  }
  if (refresh) localStorage.setItem('refresh_token', refresh)

  localStorage.setItem('authUser', JSON.stringify(userData))
  localStorage.setItem('user_type', userData.user_type || '')
  window.dispatchEvent(new Event('auth-changed'))
  return userData
}

export async function tenantLoginWithPassword({ username, password }) {
  const { data } = await axios.post(`${base()}/api/auth/login/`, {
    username,
    method: 'password',
    password,
  })
  return data
}

export async function tenantRequestLoginOtp({ username }) {
  const { data } = await axios.post(`${base()}/api/auth/request-otp/`, {
    username,
    purpose: 'login',
  })
  return data
}

export async function tenantLoginWithOtp({ username, otp }) {
  const { data } = await axios.post(`${base()}/api/auth/login/`, {
    username,
    method: 'otp',
    otp,
  })
  return data
}

export async function tenantRequestPasswordResetOtp({ username }) {
  const { data } = await axios.post(`${base()}/api/auth/request-otp/`, {
    username,
    purpose: 'password_reset',
  })
  return data
}

export async function tenantResetPassword({ username, otp, new_password }) {
  const { data } = await axios.post(`${base()}/api/auth/password-reset/`, {
    username,
    otp,
    new_password,
  })
  return data
}

export async function tenantSignupCustomer(body) {
  const { data } = await axios.post(`${base()}/api/auth/customers/`, body)
  return data
}

export async function tenantLogout() {
  const refresh = localStorage.getItem('refresh_token')
  const access = localStorage.getItem('access_token')
  if (refresh && access) {
    try {
      await axios.post(
        `${base()}/api/auth/logout/`,
        { refresh },
        { headers: { Authorization: `Bearer ${access}` } }
      )
    } catch {
      // Always clear local session
    }
  }
  clearTenantAuthLocal()
}

export function requireTenantSlugOrMessage() {
  const slug = resolveCurrentTenantSlug()
  if (!slug) return { ok: false, message: 'Tenant slug is missing. Cannot sign in.' }
  return { ok: true, slug }
}
