import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createGroup,
  deleteGroup,
  listGroups,
  listPermissions,
  listPermissionsGrouped,
  updateGroup,
} from '../../api/rolesApi'
import {
  ConfirmDelete,
  FormActions,
  FormError,
  StatusEmpty,
  StatusError,
  StatusLoading,
  RowActions,
  cardClass,
  chipClass,
  friendlyError,
  inputClass,
  labelClass,
} from './accessUi'

const PREVIEW_LIMIT = 8

function permissionIdsFromGroup(group) {
  const perms = group?.permissions
  if (!Array.isArray(perms)) return []
  return perms.map((p) => (typeof p === 'object' ? Number(p.id ?? p.pk) : Number(p))).filter(Number.isFinite)
}

function permissionLabelsFromGroup(group, catalogById) {
  const perms = group?.permissions
  if (!Array.isArray(perms)) return []
  return perms
    .map((p) => {
      if (p && typeof p === 'object') {
        const label = p.name || p.codename || catalogById.get(Number(p.id ?? p.pk))
        return label || null
      }
      const id = Number(p)
      if (!Number.isFinite(id)) return null
      return catalogById.get(id) || null
    })
    .filter(Boolean)
}

function flattenGroupedPermissions(grouped) {
  if (Array.isArray(grouped)) {
    return grouped.flatMap((g) => {
      if (Array.isArray(g?.permissions)) {
        return g.permissions.map((p) => ({
          id: Number(p.id ?? p.pk),
          name: p.name || p.codename || `Permission ${p.id}`,
          group: g.name || g.app_label || 'General',
        }))
      }
      if (g?.id != null) {
        return [{ id: Number(g.id), name: g.name || g.codename || `Permission ${g.id}`, group: 'General' }]
      }
      return []
    })
  }
  if (grouped && typeof grouped === 'object') {
    return Object.entries(grouped).flatMap(([groupName, items]) =>
      (Array.isArray(items) ? items : []).map((p) => ({
        id: Number(p.id ?? p.pk),
        name: p.name || p.codename || `Permission ${p.id}`,
        group: groupName,
      }))
    )
  }
  return []
}

export default function Roles({ setBanner }) {
  const [groups, setGroups] = useState([])
  const [permissions, setPermissions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [name, setName] = useState('')
  const [selectedPerms, setSelectedPerms] = useState([])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [g, grouped] = await Promise.all([
        listGroups({ page: 1, pageSize: 100 }),
        listPermissionsGrouped().catch(() => null),
      ])
      setGroups(Array.isArray(g) ? g : [])
      let perms = flattenGroupedPermissions(grouped)
      if (!perms.length) {
        const flat = await listPermissions({ page: 1, pageSize: 200 }).catch(() => ({ items: [] }))
        perms = (flat.items || []).map((p) => ({
          id: Number(p.id ?? p.pk),
          name: p.name || p.codename || `Permission ${p.id}`,
          group: p.content_type || p.app_label || 'General',
        }))
      }
      setPermissions(perms.filter((p) => Number.isFinite(p.id)))
    } catch (err) {
      setGroups([])
      setError(friendlyError(err, 'Could not load roles.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const allPermIds = useMemo(() => permissions.map((p) => p.id), [permissions])

  const catalogById = useMemo(() => {
    const map = new Map()
    permissions.forEach((p) => {
      if (Number.isFinite(p.id) && p.name) map.set(p.id, p.name)
    })
    return map
  }, [permissions])

  const permsByGroup = useMemo(() => {
    const map = new Map()
    permissions.forEach((p) => {
      const key = p.group || 'General'
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(p)
    })
    return [...map.entries()]
  }, [permissions])

  const resetForm = () => {
    setEditingId(null)
    setName('')
    setSelectedPerms([])
    setFormError('')
  }

  const openCreate = () => {
    setEditingId('new')
    setName('')
    setSelectedPerms([])
    setFormError('')
  }

  const openEdit = (group) => {
    setEditingId(group.id)
    setName(group.name || '')
    setSelectedPerms(permissionIdsFromGroup(group))
    setFormError('')
  }

  const togglePerm = (id) => {
    setSelectedPerms((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const onSave = async (e) => {
    e.preventDefault()
    if (!name.trim()) {
      setFormError('Role name is required.')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      if (editingId && editingId !== 'new') {
        await updateGroup(editingId, { name: name.trim(), permissions: selectedPerms })
        setBanner({ type: 'success', text: 'Role updated.' })
      } else {
        await createGroup({ name: name.trim(), permissions: selectedPerms })
        setBanner({ type: 'success', text: 'Role created.' })
      }
      resetForm()
      await load()
    } catch (err) {
      setFormError(friendlyError(err, 'Could not save role.'))
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async () => {
    if (!deleteTarget?.id) return
    setDeleting(true)
    try {
      await deleteGroup(deleteTarget.id)
      setDeleteTarget(null)
      if (String(editingId) === String(deleteTarget.id)) resetForm()
      setBanner({ type: 'success', text: 'Role deleted.' })
      await load()
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err, 'Could not delete role.') })
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-4">
      {editingId != null ? (
        <form onSubmit={onSave} className={`${cardClass} space-y-3`}>
          <h3 className="text-base font-semibold text-slate-900">
            {editingId === 'new' ? 'Create role' : 'Edit role'}
          </h3>
          <FormError message={formError} />
          <div>
            <label htmlFor="role-name" className={labelClass}>
              Name
            </label>
            <input
              id="role-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              required
            />
          </div>
          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-slate-800">Permissions</p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedPerms(allPermIds)}
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPerms([])}
                  className="text-xs font-semibold text-slate-600 hover:underline"
                >
                  Deselect all
                </button>
              </div>
            </div>
            <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              {permsByGroup.length === 0 ? (
                <p className="text-xs text-slate-500">No permissions returned by the API.</p>
              ) : (
                permsByGroup.map(([groupName, items]) => (
                  <div key={groupName}>
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      {groupName}
                    </p>
                    <div className="grid gap-1 sm:grid-cols-2">
                      {items.map((p) => (
                        <label key={p.id} className="flex items-start gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={selectedPerms.includes(p.id)}
                            onChange={() => togglePerm(p.id)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                          />
                          <span>{p.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">{selectedPerms.length} selected</p>
          </div>
          <FormActions
            onCancel={resetForm}
            saving={saving}
            submitLabel={editingId === 'new' ? 'Create role' : 'Save changes'}
          />
        </form>
      ) : null}

      {loading ? (
        <StatusLoading label="Loading roles…" />
      ) : error ? (
        <StatusError message={error} onRetry={load} />
      ) : groups.length === 0 && editingId == null ? (
        <StatusEmpty
          title="No roles yet"
          description="Create a permission group to assign to users."
          actionLabel="Add role"
          onAction={openCreate}
        />
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const names = permissionLabelsFromGroup(g, catalogById)
            const count = permissionIdsFromGroup(g).length
            const preview = names.slice(0, PREVIEW_LIMIT)
            const more = Math.max(0, count - preview.length)
            return (
              <article key={g.id} className={cardClass}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">{g.name || 'Untitled'}</h3>
                    <p className="mt-0.5 text-sm text-slate-500">
                      {count} permission(s)
                    </p>
                  </div>
                  <RowActions
                    onEdit={() => openEdit(g)}
                    onRemove={() => setDeleteTarget(g)}
                    removeLabel="Delete"
                  />
                </div>
                {preview.length > 0 ? (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {preview.map((label) => (
                      <span key={label} className={chipClass}>
                        {label}
                      </span>
                    ))}
                    {more > 0 ? (
                      <span className="inline-flex items-center rounded-md bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-500">
                        +{more} more
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-400">No permissions assigned</p>
                )}
              </article>
            )
          })}

          {editingId == null ? (
            <button
              type="button"
              onClick={openCreate}
              className="w-full rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-4 text-left text-sm font-semibold text-slate-900 shadow-sm hover:border-teal-400 hover:bg-teal-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
            >
              Add role
            </button>
          ) : null}
        </div>
      )}

      {deleteTarget ? (
        <ConfirmDelete
          title="Delete role"
          message={`Delete role “${deleteTarget.name}”? Users in this group may lose access.`}
          deleting={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={onDelete}
          confirmLabel="Delete"
        />
      ) : null}
    </div>
  )
}
