import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  addUsersToGroup,
  listGroupUsers,
  listGroups,
  listUsers,
  removeUserFromGroup,
} from '../../api/rolesApi'
import { createOpsAdmin, deleteOpsAdmin, listOpsAdmins, updateOpsAdmin } from '../../api/opsAdmins'
import {
  ConfirmDelete,
  Field,
  FormActions,
  FormError,
  StatusEmpty,
  StatusError,
  StatusLoading,
  RowActions,
  btnPrimary,
  cardClass,
  friendlyError,
  inputClass,
  joinName,
  labelClass,
  splitFullName,
} from './accessUi'

export default function RoleAssignments({ setBanner }) {
  const emptyOps = {
    fullName: '',
    email: '',
    password: '',
    mobile_number: '',
    is_active: true,
  }
  const [ops, setOps] = useState([])
  const [groups, setGroups] = useState([])
  const [allUsers, setAllUsers] = useState([])
  const [viewGroupId, setViewGroupId] = useState('')
  const [addGroupId, setAddGroupId] = useState('')
  const [addUserId, setAddUserId] = useState('')
  const [groupUsers, setGroupUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [membersLoading, setMembersLoading] = useState(false)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(emptyOps)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [assigning, setAssigning] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [opsRows, groupRows, usersPayload] = await Promise.all([
        listOpsAdmins(),
        listGroups({ page: 1, pageSize: 100 }),
        listUsers({ page: 1, pageSize: 100 }).catch(() => ({ items: [] })),
      ])
      setOps(Array.isArray(opsRows) ? opsRows : [])
      setGroups(Array.isArray(groupRows) ? groupRows : [])
      setAllUsers(Array.isArray(usersPayload.items) ? usersPayload.items : [])
    } catch (err) {
      setOps([])
      setError(friendlyError(err, 'Could not load assignments.'))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadMembers = useCallback(
    async (groupId) => {
      if (!groupId) {
        setGroupUsers([])
        return
      }
      setMembersLoading(true)
      try {
        const rows = await listGroupUsers(groupId)
        setGroupUsers(Array.isArray(rows) ? rows : [])
      } catch (err) {
        setGroupUsers([])
        setBanner({ type: 'error', text: friendlyError(err, 'Could not load group members.') })
      } finally {
        setMembersLoading(false)
      }
    },
    [setBanner]
  )

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (viewGroupId) loadMembers(viewGroupId)
    else setGroupUsers([])
  }, [viewGroupId, loadMembers])

  const userOptions = useMemo(
    () =>
      allUsers.map((u) => ({
        id: u.id,
        label:
          joinName(u) !== '—'
            ? `${joinName(u)}${u.email ? ` (${u.email})` : ''}`
            : u.email || `User ${u.id}`,
      })),
    [allUsers]
  )

  const resetForm = () => {
    setEditingId(null)
    setForm(emptyOps)
    setFormError('')
  }

  const openCreate = () => {
    setEditingId('new')
    setForm(emptyOps)
    setFormError('')
  }

  const openEdit = (row) => {
    setEditingId(row.id)
    setForm({
      fullName: joinName(row) === '—' ? '' : joinName(row),
      email: row.email || '',
      password: '',
      mobile_number: row.mobile_number || '',
      is_active: row.is_active !== false,
    })
    setFormError('')
  }

  const onSave = async (e) => {
    e.preventDefault()
    const { first_name, middle_name, last_name } = splitFullName(form.fullName)
    if (!first_name || !last_name) {
      setFormError('Enter a full name (at least first and last).')
      return
    }
    if (editingId === 'new') {
      if (!form.email.trim() || !form.password) {
        setFormError('Email and password are required.')
        return
      }
      if (form.password.length < 6) {
        setFormError('Password must be at least 6 characters.')
        return
      }
    }
    setSaving(true)
    setFormError('')
    try {
      if (editingId && editingId !== 'new') {
        await updateOpsAdmin(editingId, {
          first_name,
          last_name,
          mobile_number: form.mobile_number.trim(),
          is_active: form.is_active,
        })
        setBanner({ type: 'success', text: 'Ops admin updated.' })
      } else {
        await createOpsAdmin({
          email: form.email.trim(),
          password: form.password,
          first_name,
          middle_name,
          last_name,
          mobile_number: form.mobile_number.trim(),
          is_active: form.is_active,
        })
        setBanner({ type: 'success', text: 'Ops admin created.' })
      }
      resetForm()
      await load()
    } catch (err) {
      setFormError(friendlyError(err, 'Could not save ops admin.'))
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async () => {
    if (!deleteTarget?.id) return
    setDeleting(true)
    try {
      await deleteOpsAdmin(deleteTarget.id)
      setDeleteTarget(null)
      if (String(editingId) === String(deleteTarget.id)) resetForm()
      setBanner({ type: 'success', text: 'Ops admin removed.' })
      await load()
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err, 'Could not remove ops admin.') })
      setDeleteTarget(null)
    } finally {
      setDeleting(false)
    }
  }

  const onAddMember = async (e) => {
    e.preventDefault()
    if (!addGroupId || !addUserId) {
      setBanner({ type: 'error', text: 'Select both a group and a user.' })
      return
    }
    setAssigning(true)
    try {
      await addUsersToGroup(addGroupId, [Number(addUserId)])
      setBanner({ type: 'success', text: 'User added to group.' })
      if (String(viewGroupId) === String(addGroupId)) await loadMembers(addGroupId)
      else setViewGroupId(String(addGroupId))
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err, 'Could not add user.') })
    } finally {
      setAssigning(false)
    }
  }

  const unassignUser = async (userId) => {
    if (!viewGroupId) return
    setAssigning(true)
    try {
      await removeUserFromGroup(viewGroupId, userId)
      setBanner({ type: 'success', text: 'User removed from group.' })
      await loadMembers(viewGroupId)
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err, 'Could not remove user.') })
    } finally {
      setAssigning(false)
    }
  }

  return (
    <div className="space-y-4">
      <section className={cardClass}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Ops admins</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Create tenant users with the Ops Manager role.
            </p>
          </div>
          {editingId == null ? (
            <button type="button" onClick={openCreate} className={btnPrimary}>
              Add ops admin
            </button>
          ) : null}
        </div>

        {editingId != null ? (
          <form onSubmit={onSave} className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingId === 'new' ? 'Add ops admin' : 'Edit ops admin'}
            </h3>
            <FormError message={formError} />
            {editingId === 'new' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  id="ops-email"
                  label="Email"
                  type="email"
                  value={form.email}
                  onChange={(v) => setForm((p) => ({ ...p, email: v }))}
                  required
                />
                <Field
                  id="ops-password"
                  label="Password"
                  type="password"
                  value={form.password}
                  onChange={(v) => setForm((p) => ({ ...p, password: v }))}
                  required
                  placeholder="Min 6 characters"
                />
              </div>
            ) : null}
            <Field
              id="ops-fullname"
              label="Full name"
              value={form.fullName}
              onChange={(v) => setForm((p) => ({ ...p, fullName: v }))}
              placeholder="First Middle Last"
              required
            />
            <Field
              id="ops-mobile"
              label="Phone"
              value={form.mobile_number}
              onChange={(v) => setForm((p) => ({ ...p, mobile_number: v }))}
            />
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
              />
              Active
            </label>
            <FormActions
              onCancel={resetForm}
              saving={saving}
              submitLabel={editingId === 'new' ? 'Create ops admin' : 'Save changes'}
            />
          </form>
        ) : null}

        {loading ? (
          <StatusLoading label="Loading ops admins…" />
        ) : error ? (
          <StatusError message={error} onRetry={load} />
        ) : ops.length === 0 && editingId == null ? (
          <StatusEmpty
            title="No ops admins"
            description="Create an ops admin account to assign operational access."
            actionLabel="Add ops admin"
            onAction={openCreate}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {ops.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{joinName(row)}</p>
                  <p className="text-sm text-slate-500">{row.email || '—'}</p>
                  <p className="text-sm text-slate-500">{row.mobile_number || '—'}</p>
                  <p className="mt-1 text-sm text-slate-500">
                    {row.is_active !== false ? 'Active' : 'Inactive'} · {row.role || 'Ops Admin'}
                  </p>
                </div>
                <RowActions
                  onEdit={() => openEdit(row)}
                  onRemove={() => setDeleteTarget(row)}
                  removeLabel="Remove"
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={cardClass}>
        <label htmlFor="view-group" className={labelClass}>
          Permission group
        </label>
        <select
          id="view-group"
          value={viewGroupId}
          onChange={(e) => setViewGroupId(e.target.value)}
          className={inputClass}
        >
          <option value="">Select group</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>

        {!viewGroupId ? (
          <p className="mt-3 text-sm text-slate-500">Choose a group to list members.</p>
        ) : membersLoading ? (
          <div className="mt-3">
            <StatusLoading label="Loading members…" />
          </div>
        ) : groupUsers.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No members in this group yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {groupUsers.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {joinName(u) === '—' ? u.email || `User ${u.id}` : joinName(u)}
                  </p>
                  {u.email ? <p className="text-sm text-slate-500">{u.email}</p> : null}
                </div>
                <RowActions onRemove={() => unassignUser(u.id)} removeLabel="Remove" />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={cardClass}>
        <h2 className="text-base font-semibold text-slate-900">Add member</h2>
        <form onSubmit={onAddMember} className="mt-4 space-y-4">
          <div>
            <label htmlFor="add-group" className={labelClass}>
              Group
            </label>
            <select
              id="add-group"
              value={addGroupId}
              onChange={(e) => setAddGroupId(e.target.value)}
              className={inputClass}
            >
              <option value="">Select group</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="add-user" className={labelClass}>
              User
            </label>
            <select
              id="add-user"
              value={addUserId}
              onChange={(e) => setAddUserId(e.target.value)}
              className={inputClass}
            >
              <option value="">Select user</option>
              {userOptions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" disabled={assigning} className={btnPrimary}>
            {assigning ? 'Adding…' : 'Add to group'}
          </button>
        </form>
      </section>

      {deleteTarget ? (
        <ConfirmDelete
          title="Remove ops admin"
          message={`Remove ${joinName(deleteTarget)}?`}
          deleting={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={onDelete}
          confirmLabel="Remove"
        />
      ) : null}
    </div>
  )
}
