/** Normalized auth role helpers from `authUser.user_type` / `primary_role` / `role`. */

export const USER_TYPES = {
  MASTER_ADMIN: 'MASTER_ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
  TENANT_ADMIN: 'TENANT_ADMIN',
  TENANT_OWNER: 'TENANT_OWNER',
  VSRE_OWNER: 'VSRE_OWNER',
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  OPS_ADMIN: 'OPS_ADMIN',
  OPS_MANAGER: 'OPS_MANAGER',
  VSRE_MANAGER: 'VSRE_MANAGER',
  VSRE_STAFF: 'VSRE_STAFF',
  CUSTOMER: 'CUSTOMER',
}

const normalizeRole = (value) =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')

export const getUserType = (userOrType) => {
  if (userOrType == null) return ''
  if (typeof userOrType === 'string') return normalizeRole(userOrType)
  return normalizeRole(
    userOrType?.user_type || userOrType?.primary_role || userOrType?.role || ''
  )
}

export const isMasterAdmin = (userOrType) => {
  const type = getUserType(userOrType)
  return type === USER_TYPES.MASTER_ADMIN || type === USER_TYPES.SUPER_ADMIN
}

export const isVsreOwner = (userOrType) => {
  const type = getUserType(userOrType)
  return type === USER_TYPES.VSRE_OWNER || type === USER_TYPES.TENANT_OWNER
}

export const isCustomer = (userOrType) => getUserType(userOrType) === USER_TYPES.CUSTOMER

export const isOpsAdmin = (userOrType) => getUserType(userOrType) === USER_TYPES.OPS_ADMIN

export const isOpsRole = (userOrType) => {
  const type = getUserType(userOrType)
  return type === USER_TYPES.OPS_ADMIN || type === USER_TYPES.OPS_MANAGER
}

/**
 * Full dashboard / owner-level privileges.
 * Ops Admin (`primary_role: "Ops Admin"`) matches Tenant Admin for all
 * dashboard tabs/subtabs and in-panel manage gates.
 */
export const hasOwnerPrivileges = (userOrType) => {
  const type = getUserType(userOrType)
  return (
    type === USER_TYPES.VSRE_OWNER ||
    type === USER_TYPES.TENANT_OWNER ||
    type === USER_TYPES.TENANT_ADMIN ||
    type === USER_TYPES.OWNER ||
    type === USER_TYPES.ADMIN ||
    type === USER_TYPES.OPS_ADMIN ||
    type === USER_TYPES.MASTER_ADMIN ||
    type === USER_TYPES.SUPER_ADMIN
  )
}

/** Roles & Assignments menu: any authenticated non-customer, excluding ops roles. */
export const canAccessRolesAssignments = (userOrType) => {
  if (!userOrType) return false
  if (isCustomer(userOrType) || isOpsRole(userOrType)) return false
  return Boolean(getUserType(userOrType))
}

/** Manage staff access: owner, master admin, manager, or ops. */
export const canManageStaff = (userOrType) => {
  const type = getUserType(userOrType)
  return (
    hasOwnerPrivileges(type) ||
    type === USER_TYPES.VSRE_MANAGER ||
    type === USER_TYPES.OPS_ADMIN ||
    type === USER_TYPES.OPS_MANAGER
  )
}

/** Internal care portal users (owner, master admin, manager, staff, ops). */
export const isCareStaffUser = (userOrType) => {
  const type = getUserType(userOrType)
  return (
    hasOwnerPrivileges(type) ||
    type === USER_TYPES.VSRE_MANAGER ||
    type === USER_TYPES.VSRE_STAFF ||
    type === USER_TYPES.OPS_ADMIN ||
    type === USER_TYPES.OPS_MANAGER
  )
}
