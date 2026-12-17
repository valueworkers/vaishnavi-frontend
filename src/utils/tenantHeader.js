/** Fixed tenant slug for this Vaishnavi Medicare app. */
export const TENANT_SLUG = 'vaishnavi_medicare'

/** Header name expected by the multi-tenant CARE API. */
export const TENANT_HEADER = 'X-Tenant'

/**
 * Resolve the current tenant slug.
 * This product always runs as Vaishnavi Medicare.
 */
export const resolveCurrentTenantSlug = () => TENANT_SLUG

/** Headers to merge into CARE API requests. */
export const getTenantHeaders = () => ({
  [TENANT_HEADER]: resolveCurrentTenantSlug(),
})
