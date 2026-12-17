import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FiSearch } from 'react-icons/fi'
import { fieldClass } from '../../utils/ui'

/**
 * Portal combobox with debounce + infinite scroll (Resource Booking patients).
 */
export default function SearchPick({
  value,
  displayValue = '',
  onChange,
  onSearch,
  onLoadMore,
  options = [],
  loading = false,
  hasMore = false,
  placeholder = 'Search…',
  label,
  required = false,
  disabled = false,
  emptyHint = 'No matches',
  getOptionLabel = (o) => o?.label || o?.name || String(o?.id ?? ''),
  getOptionHint = (o) => o?.hint || o?.code || '',
  getOptionValue = (o) => o?.id,
  /** Above map modal overlay (z-9999) and wix Modal (z-100) */
  menuZIndex = 10050,
}) {
  const inputId = useId()
  const wrapRef = useRef(null)
  const menuRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 0, flip: false, ready: false })

  useEffect(() => {
    if (!open) return undefined
    const t = setTimeout(() => onSearch?.(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query, open, onSearch])

  useLayoutEffect(() => {
    if (!open || !wrapRef.current) {
      setCoords((c) => (c.ready ? { ...c, ready: false } : c))
      return undefined
    }
    const place = () => {
      const rect = wrapRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      const flip = spaceBelow < 180
      setCoords({
        top: flip ? rect.top : rect.bottom + 4,
        left: rect.left,
        width: rect.width,
        flip,
        ready: true,
      })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, options.length])

  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => {
      if (wrapRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return
      setOpen(false)
    }
    // capture so we beat modal backdrop handlers
    document.addEventListener('mousedown', onDoc, true)
    return () => document.removeEventListener('mousedown', onDoc, true)
  }, [open])

  const onMenuScroll = (e) => {
    if (!hasMore || loading) return
    const el = e.currentTarget
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 28) onLoadMore?.()
  }

  useEffect(() => {
    if (!open || !hasMore || loading) return
    const el = menuRef.current
    if (!el) return
    if (el.scrollHeight <= el.clientHeight + 4) onLoadMore?.()
  }, [open, hasMore, loading, options.length, onLoadMore])

  const selectedOpt = options.find((o) => String(getOptionValue(o)) === String(value))
  const selectedLabel = displayValue || (selectedOpt ? getOptionLabel(selectedOpt) : '')

  return (
    <div ref={wrapRef} className="relative min-w-[12rem] flex-1">
      {label ? (
        <label htmlFor={inputId} className="mb-1.5 block text-xs font-medium text-stone-700">
          {label}
          {required ? ' *' : ''}
        </label>
      ) : null}
      <div className="relative">
        <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" aria-hidden />
        <input
          id={inputId}
          type="text"
          disabled={disabled}
          required={required && !value}
          value={open ? query : selectedLabel || ''}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true)
            setQuery('')
            onSearch?.('')
          }}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          className={`${fieldClass} h-9 pl-8 text-sm`}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open}
          role="combobox"
        />
      </div>

      {open && coords.ready
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              className="fixed max-h-[200px] overflow-y-auto rounded-lg border border-stone-200 bg-white py-1 shadow-lg"
              style={{
                zIndex: menuZIndex,
                top: coords.flip ? undefined : coords.top,
                bottom: coords.flip ? Math.max(8, window.innerHeight - coords.top + 4) : undefined,
                left: coords.left,
                width: Math.max(coords.width, 192),
                maxHeight: 200,
              }}
              onMouseDown={(e) => {
                // keep focus / avoid backdrop close before option click
                e.stopPropagation()
              }}
              onScroll={onMenuScroll}
            >
              {options.length === 0 && !loading ? (
                <p className="px-2.5 py-2 text-[10px] text-stone-400">{emptyHint}</p>
              ) : (
                options.map((opt) => {
                  const id = getOptionValue(opt)
                  const active = String(id) === String(value)
                  return (
                    <button
                      key={String(id)}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`flex w-full flex-col items-start px-2.5 py-1 text-left text-xs hover:bg-teal-50 ${
                        active ? 'bg-teal-50/80' : ''
                      }`}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        onChange?.(opt)
                        setOpen(false)
                        setQuery('')
                      }}
                    >
                      <span className="font-medium text-slate-900">{getOptionLabel(opt)}</span>
                      {getOptionHint(opt) ? (
                        <span className="text-[10px] text-stone-400">{getOptionHint(opt)}</span>
                      ) : null}
                    </button>
                  )
                })
              )}
              {loading ? <p className="px-2.5 py-1 text-[10px] text-stone-400">Loading…</p> : null}
            </div>,
            document.body
          )
        : null}
    </div>
  )
}
