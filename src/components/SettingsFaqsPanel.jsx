import { useCallback, useEffect, useState } from 'react'
import { FiEdit2, FiLoader, FiPlus, FiTrash2 } from 'react-icons/fi'
import {
  createFaq,
  deleteFaq,
  listFaqs,
  notifyFaqContentUpdated,
  updateFaq,
} from '../api/faqApi'

const emptyPair = () => ({ question: '', answer: '' })

function friendlyError(err, fallback = 'Something went wrong. Please try again.') {
  const data = err?.response?.data
  if (!data) return err?.message || fallback
  if (typeof data === 'string' && data.trim()) return data.trim()
  if (typeof data.detail === 'string') return data.detail
  if (typeof data.message === 'string') return data.message
  if (typeof data === 'object') {
    const key = Object.keys(data)[0]
    const val = data[key]
    if (Array.isArray(val) && val[0]) return String(val[0])
    if (typeof val === 'string') return val
  }
  return fallback
}

export default function SettingsFaqsPanel() {
  const [topics, setTopics] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [banner, setBanner] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [formTopic, setFormTopic] = useState('')
  const [formPairs, setFormPairs] = useState([emptyPair()])
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const rows = await listFaqs({ ordering: 'topic' })
      setTopics(Array.isArray(rows) ? rows : [])
    } catch (err) {
      setTopics([])
      setLoadError(friendlyError(err, 'Could not load FAQs.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!banner) return undefined
    const t = setTimeout(() => setBanner(null), 4000)
    return () => clearTimeout(t)
  }, [banner])

  useEffect(() => {
    if (!confirmDelete) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && !deletingId) setConfirmDelete(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmDelete, deletingId])

  const resetForm = () => {
    setEditingId(null)
    setFormTopic('')
    setFormPairs([emptyPair()])
  }

  const startCreate = () => {
    setEditingId('new')
    setFormTopic('')
    setFormPairs([emptyPair()])
  }

  const startEdit = (row) => {
    setEditingId(row.id)
    setFormTopic(String(row.topic || ''))
    const pairs = Array.isArray(row.qanda) && row.qanda.length
      ? row.qanda.map((q) => ({
          question: String(q.question || ''),
          answer: String(q.answer || ''),
        }))
      : [emptyPair()]
    setFormPairs(pairs)
  }

  const updatePair = (index, field, value) => {
    setFormPairs((prev) => prev.map((p, i) => (i === index ? { ...p, [field]: value } : p)))
  }

  const addPair = () => setFormPairs((prev) => [...prev, emptyPair()])

  const removePair = (index) => {
    setFormPairs((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)))
  }

  const onSave = async (e) => {
    e.preventDefault()
    const topic = formTopic.trim()
    if (!topic) {
      setBanner({ type: 'error', text: 'Topic is required.' })
      return
    }
    const qanda = formPairs
      .map((p) => ({
        question: String(p.question || '').trim(),
        answer: String(p.answer || '').trim(),
      }))
      .filter((p) => p.question && p.answer)
    if (!qanda.length) {
      setBanner({ type: 'error', text: 'Add at least one question and answer.' })
      return
    }
    setSaving(true)
    setBanner(null)
    try {
      if (editingId && editingId !== 'new') {
        await updateFaq(editingId, { topic, qanda })
        setBanner({ type: 'success', text: 'FAQ topic updated.' })
      } else {
        await createFaq({ topic, qanda })
        setBanner({ type: 'success', text: 'FAQ topic created.' })
      }
      notifyFaqContentUpdated()
      resetForm()
      await load()
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err, 'Could not save FAQ.') })
    } finally {
      setSaving(false)
    }
  }

  const onConfirmDelete = async () => {
    if (!confirmDelete?.id) return
    setDeletingId(confirmDelete.id)
    try {
      await deleteFaq(confirmDelete.id)
      setBanner({ type: 'success', text: 'FAQ topic deleted.' })
      notifyFaqContentUpdated()
      if (String(editingId) === String(confirmDelete.id)) resetForm()
      setConfirmDelete(null)
      await load()
    } catch (err) {
      setBanner({ type: 'error', text: friendlyError(err, 'Could not delete FAQ.') })
      setConfirmDelete(null)
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">FAQ&apos;s</h2>
          <p className="text-xs text-slate-500">Topics and Q&amp;A shown on the public home page.</p>
        </div>
        {editingId == null ? (
          <button
            type="button"
            onClick={startCreate}
            className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            <FiPlus className="h-4 w-4" aria-hidden />
            Add topic
          </button>
        ) : null}
      </div>

      {banner ? (
        <div
          role="status"
          className={`rounded-2xl border px-4 py-3 text-sm ${
            banner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {editingId != null ? (
        <form onSubmit={onSave} className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
          <div>
            <label htmlFor="faq-topic" className="block text-sm font-semibold text-slate-800">
              Topic
            </label>
            <input
              id="faq-topic"
              value={formTopic}
              onChange={(e) => setFormTopic(e.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
              placeholder="e.g. Booking"
              required
            />
          </div>

          <div className="space-y-3">
            <p className="text-sm font-semibold text-slate-800">Q&amp;A</p>
            {formPairs.map((pair, index) => (
              <div key={index} className="rounded-2xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Pair {index + 1}
                  </span>
                  {formPairs.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => removePair(index)}
                      className="text-xs font-semibold text-rose-600 hover:underline"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <input
                  value={pair.question}
                  onChange={(e) => updatePair(index, 'question', e.target.value)}
                  placeholder="Question"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <textarea
                  value={pair.answer}
                  onChange={(e) => updatePair(index, 'answer', e.target.value)}
                  placeholder="Answer"
                  rows={3}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            ))}
            <button
              type="button"
              onClick={addPair}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-700 hover:underline"
            >
              <FiPlus className="h-3.5 w-3.5" aria-hidden />
              Add Q&amp;A pair
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={resetForm}
              disabled={saving}
              className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {saving ? <FiLoader className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {saving ? 'Saving…' : editingId === 'new' ? 'Create topic' : 'Save topic'}
            </button>
          </div>
        </form>
      ) : null}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-600">
          <FiLoader className="mx-auto mb-2 h-5 w-5 animate-spin text-teal-600" aria-hidden />
          Loading FAQs…
        </div>
      ) : loadError ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          <p>{loadError}</p>
          <button type="button" onClick={load} className="mt-2 text-xs font-semibold underline">
            Retry
          </button>
        </div>
      ) : topics.length === 0 && editingId == null ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/80 px-4 py-10 text-center">
          <p className="text-sm font-semibold text-slate-900">No FAQ topics yet</p>
          <p className="mt-1 text-xs text-slate-500">Create a topic with at least one Q&amp;A pair.</p>
          <button
            type="button"
            onClick={startCreate}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
          >
            <FiPlus className="h-4 w-4" aria-hidden />
            Add topic
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {topics.map((row) => {
            const pairs = Array.isArray(row.qanda) ? row.qanda : []
            return (
              <article key={row.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{row.topic || 'Untitled'}</h3>
                    <p className="text-xs text-slate-500">
                      {pairs.length} Q&amp;A pair{pairs.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEdit(row)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                      aria-label={`Edit ${row.topic}`}
                    >
                      <FiEdit2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(row)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-full text-rose-600 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                      aria-label={`Delete ${row.topic}`}
                    >
                      <FiTrash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                {pairs.length > 0 ? (
                  <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                    {pairs.map((q, idx) => (
                      <li key={idx} className="text-sm">
                        <p className="font-medium text-slate-800">{q.question}</p>
                        <p className="mt-0.5 whitespace-pre-line text-slate-600">{q.answer}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            )
          })}
        </div>
      )}

      {confirmDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="faq-delete-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-md"
          >
            <h3 id="faq-delete-title" className="text-sm font-semibold text-slate-900">
              Delete FAQ topic
            </h3>
            <p className="mt-2 text-xs text-slate-600">
              Delete “{confirmDelete.topic}”? This cannot be undone.
            </p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setConfirmDelete(null)}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={onConfirmDelete}
                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {deletingId ? <FiLoader className="h-4 w-4 animate-spin" aria-hidden /> : null}
                {deletingId ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
