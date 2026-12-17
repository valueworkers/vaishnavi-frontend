import { useCallback, useEffect, useState } from 'react'
import { createOwner, deleteOwner, listOwners, updateOwner } from '../../api/owner'
import {
  ConfirmDelete,
  Field,
  FormActions,
  FormError,
  StatusEmpty,
  StatusError,
  StatusLoading,
  RowActions,
  cardClass,
  friendlyError,
  joinName,
  splitFullName,
} from './accessUi'

export default function CoOwners({ setBanner }) {
  const empty = { fullName: '', email: '', mobile_number: '' }
  const [owners, setOwners] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(empty)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const rows = await listOwners()
      setOwners(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setOwners([])
      setError(friendlyError(err, 'Could not load co-owners.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const resetForm = () => {
    setEditingId(null)
    setForm(empty)
    setFormError('')
  }

  const openCreate = () => {
    setEditingId('new')
    setForm(empty)
    setFormError('')
  }

  const openEdit = (row) => {
    setEditingId(row.id)
    setForm({
      fullName: joinName(row) === '—' ? '' : joinName(row),
      email: row.email || '',
      mobile_number: row.mobile_number || '',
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
    if (editingId === 'new' && !form.email.trim()) {
      setFormError('Email is required.')
      return
    }
    setSaving(true)
    setFormError('')
    const payload = {
      email: form.email.trim(),
      first_name,
      middle_name,
      last_name,
      mobile_number: form.mobile_number.trim(),
    }
    try {
      if (editingId && editingId !== 'new') {
        await updateOwner(editingId, payload)
        setBanner({ type: 'success', text: 'Co-owner updated.' })
      } else {
        await createOwner(payload)
        setBanner({ type: 'success', text: 'Co-owner added.' })
      }
      resetForm()
      await load()
    } catch (err) {
      setFormError(friendlyError(err, 'Could not save co-owner.'))
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async () => {
    if (!deleteTarget?.id) return
    setDeleting(true)
    try {
      await deleteOwner(deleteTarget.id)
      setDeleteTarget(null)
      if (String(editingId) === String(deleteTarget.id)) resetForm()
      setBanner({ type: 'success', text: 'Co-owner removed.' })
      await load()
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err, 'Could not remove co-owner.') })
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
            {editingId === 'new' ? 'Add co-owner' : 'Edit co-owner'}
          </h3>
          <FormError message={formError} />
          <Field
            id="co-fullname"
            label="Full name"
            value={form.fullName}
            onChange={(v) => setForm((p) => ({ ...p, fullName: v }))}
            placeholder="First Middle Last"
            required
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="co-email"
              label="Email"
              type="email"
              value={form.email}
              onChange={(v) => setForm((p) => ({ ...p, email: v }))}
              required={editingId === 'new'}
            />
            <Field
              id="co-mobile"
              label="Phone"
              value={form.mobile_number}
              onChange={(v) => setForm((p) => ({ ...p, mobile_number: v }))}
            />
          </div>
          <FormActions
            onCancel={resetForm}
            saving={saving}
            submitLabel={editingId === 'new' ? 'Add co-owner' : 'Save changes'}
          />
        </form>
      ) : null}

      {loading ? (
        <StatusLoading label="Loading co-owners…" />
      ) : error ? (
        <StatusError message={error} onRetry={load} />
      ) : owners.length === 0 && editingId == null ? (
        <StatusEmpty
          title="No co-owners"
          description="Add a co-owner to share tenant ownership."
          actionLabel="Add co-owner"
          onAction={openCreate}
        />
      ) : (
        <div className="space-y-4">
          {owners.map((row) => (
            <article key={row.id} className={cardClass}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-slate-900">{joinName(row)}</p>
                  <p className="mt-0.5 text-sm text-slate-500">{row.email || '—'}</p>
                  <p className="text-sm text-slate-500">{row.mobile_number || '—'}</p>
                </div>
                <RowActions
                  onEdit={() => openEdit(row)}
                  onRemove={() => setDeleteTarget(row)}
                  removeLabel="Remove"
                />
              </div>
            </article>
          ))}

          {editingId == null ? (
            <button
              type="button"
              onClick={openCreate}
              className="w-full rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-4 text-left text-sm font-semibold text-slate-900 shadow-sm hover:border-teal-400 hover:bg-teal-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700"
            >
              Add co-owner
            </button>
          ) : null}
        </div>
      )}

      {deleteTarget ? (
        <ConfirmDelete
          title="Remove co-owner"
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
