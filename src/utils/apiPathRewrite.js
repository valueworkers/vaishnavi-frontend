/**
 * Map legacy CARE paths → tenant API paths from `.cursor/rules/docs/tenant-api-copy.mdc`.
 * Longer / more specific prefixes first.
 * Already-migrated `/api/...` URLs are left alone.
 */
const PATH_REWRITES = [
  ['/management/services/service_dropdown/', '/api/catalog/services/dropdown/'],
  ['/management/services/service_dropdown', '/api/catalog/services/dropdown'],
  ['/booking/public-services/service_dropdown/', '/api/catalog/public-services/service_dropdown/'],
  ['/booking/public-services/service_dropdown', '/api/catalog/public-services/service_dropdown'],
  ['/booking/public-venues/venue_dropdown/', '/api/catalog/venues/dropdown/'],
  ['/booking/public-venues/venue_dropdown', '/api/catalog/venues/dropdown'],
  ['/booking/patients-documents/', '/api/billing/patient-documents/'],
  ['/booking/patients-documents', '/api/billing/patient-documents'],
  ['/accounts/staff-for-hire/', '/api/auth/staff-for-hire/'],
  ['/accounts/staff-for-hire', '/api/auth/staff-for-hire'],
  ['/accounts/user-documents/', '/api/auth/user-documents/'],
  ['/accounts/user-documents', '/api/auth/user-documents'],
  ['/accounts/employees-bulk-upload/', '/api/auth/employees-bulk-upload/'],
  ['/accounts/employees-bulk-upload', '/api/auth/employees-bulk-upload'],
  ['/accounts/employees/', '/api/auth/employees/'],
  ['/accounts/employees', '/api/auth/employees'],
  ['/management/assign-users/', '/api/catalog/assign-users/'],
  ['/management/assign-users', '/api/catalog/assign-users'],
  ['/accounts/register/customer/', '/api/auth/customers/'],
  ['/accounts/register/customer', '/api/auth/customers'],
  ['/accounts/request-otp/', '/api/auth/request-otp/'],
  ['/accounts/request-otp', '/api/auth/request-otp'],
  ['/accounts/verify-otp/', '/api/auth/verify-otp/'],
  ['/accounts/verify-otp', '/api/auth/verify-otp'],
  ['/accounts/login/', '/api/auth/login/'],
  ['/accounts/login', '/api/auth/login'],
  ['/accounts/logout/', '/api/auth/logout/'],
  ['/accounts/logout', '/api/auth/logout'],
  ['/accounts/profile/', '/api/auth/profile/'],
  ['/accounts/profile', '/api/auth/profile'],
  ['/accounts/change-password/', '/api/auth/change-password/'],
  ['/accounts/change-password', '/api/auth/change-password'],
  ['/management/venues/', '/api/catalog/venues/'],
  ['/management/venues', '/api/catalog/venues'],
  ['/management/services/', '/api/catalog/services/'],
  ['/management/services', '/api/catalog/services'],
  ['/booking/secondary-bookings/', '/api/billing/secondary-bookings/'],
  ['/booking/secondary-bookings', '/api/billing/secondary-bookings'],
  ['/booking/contact-bookings/', '/api/billing/contact-bookings/'],
  ['/booking/contact-bookings', '/api/billing/contact-bookings'],
  ['/booking/patients/', '/api/billing/patients/'],
  ['/booking/patients', '/api/billing/patients'],
  ['/booking/bookings/', '/api/billing/bookings/'],
  ['/booking/bookings', '/api/billing/bookings'],
  ['/booking/invoices/', '/api/billing/invoices/'],
  ['/booking/invoices', '/api/billing/invoices'],
  ['/booking/payments/', '/api/billing/payments/'],
  ['/booking/payments', '/api/billing/payments'],
  ['/booking/availability/', '/api/billing/availability/'],
  ['/booking/availability', '/api/billing/availability'],
  ['/booking/lobby/', '/api/billing/lobby/'],
  ['/booking/lobby', '/api/billing/lobby'],
  ['/booking/packages/', '/api/billing/packages/'],
  ['/booking/packages', '/api/billing/packages'],
  ['/booking/location/', '/api/billing/locations/'],
  ['/booking/location', '/api/billing/locations'],
  ['/booking/public-services/', '/api/catalog/public-services/'],
  ['/booking/public-services', '/api/catalog/public-services'],
  ['/booking/public-venues/', '/api/catalog/public-venues/'],
  ['/booking/public-venues', '/api/catalog/public-venues'],
  ['/faq/contacts/', '/api/content/contacts/'],
  ['/faq/contacts', '/api/content/contacts'],
  ['/faq/faq/', '/api/content/faq/'],
  ['/faq/faq', '/api/content/faq'],
  ['/analysis/', '/api/analytics/'],
  ['/analysis', '/api/analytics'],
  ['/payroll/', '/api/payroll/'],
  ['/payroll', '/api/payroll'],
]

const shouldSkipRewrite = (pathname) => {
  if (!pathname) return true
  if (pathname.includes('/accounts/token/refresh')) return true
  if (pathname.includes('/accounts/register/owner')) return true
  if (pathname.includes('/accounts/password-reset')) return true
  if (pathname.startsWith('/api/')) return true
  return false
}

const rewritePathname = (pathname) => {
  if (shouldSkipRewrite(pathname)) return pathname
  for (const [from, to] of PATH_REWRITES) {
    if (pathname === from || pathname.startsWith(from)) {
      return `${to}${pathname.slice(from.length)}`
    }
  }
  return pathname
}

/**
 * Rewrite a CARE API URL (absolute or path) from legacy → tenant template paths.
 * Leaves already-migrated `/api/...` URLs and refresh/owner/password-reset accounts paths alone.
 */
export const rewriteCareApiUrl = (inputUrl) => {
  if (inputUrl == null || inputUrl === '') return inputUrl
  const raw = String(inputUrl)

  try {
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw)
      const nextPath = rewritePathname(url.pathname)
      if (nextPath !== url.pathname) url.pathname = nextPath
      return url.toString()
    }

    const qIndex = raw.indexOf('?')
    const path = qIndex >= 0 ? raw.slice(0, qIndex) : raw
    const query = qIndex >= 0 ? raw.slice(qIndex) : ''
    return `${rewritePathname(path)}${query}`
  } catch {
    return raw
  }
}
