import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { FiFolder, FiSearch, FiX } from 'react-icons/fi';
import { FaFolderOpen } from 'react-icons/fa';
import {
  formatPatientLabel,
  PATIENT_SEARCH_PAGE_SIZE,
  searchPatients,
} from '../../api/ermPatientRecordsApi';
import {
  hydrateErmDocuments,
  selectErmHydrated,
  selectErmLastError,
  selectErmSelectedPatient,
  setErmError,
  setSelectedPatient,
} from '../../store/slices/ermSlice';

const SORT_OPTIONS = [
  { value: 'name_asc', label: 'Name A–Z' },
  { value: 'name_desc', label: 'Name Z–A' },
  { value: 'id_asc', label: 'ID ↑' },
  { value: 'id_desc', label: 'ID ↓' },
];

const patientRowKey = (p) => String(p?.id ?? p?.patient_id ?? '');

const patientDisplayName = (p) => {
  const first = String(p?.first_name ?? '').trim();
  const last = String(p?.last_name ?? '').trim();
  return (
    [first, last].filter(Boolean).join(' ').trim() ||
    String(p?.full_name || '').trim() ||
    'Patient'
  );
};

const patientIdText = (p) => {
  const pid = p?.patient_id ?? p?.id;
  return pid != null && String(pid).trim() ? String(pid).trim() : '';
};

const mergePatientHits = (prev, incoming) => {
  const seen = new Set(prev.map(patientRowKey));
  const added = [];
  for (const p of incoming) {
    const k = patientRowKey(p);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    added.push(p);
  }
  return [...prev, ...added];
};

const FolderSkeleton = () => (
  <li className="min-w-0" aria-hidden>
    <div className="flex h-full flex-col items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-2 py-3">
      <div className="h-11 w-11 animate-pulse rounded-xl bg-slate-200/80 motion-reduce:animate-none" />
      <div className="h-2.5 w-[80%] max-w-[6rem] animate-pulse rounded bg-slate-200/80 motion-reduce:animate-none" />
      <div className="h-2 w-[40%] max-w-[3.5rem] animate-pulse rounded bg-slate-200/60 motion-reduce:animate-none" />
    </div>
  </li>
);

/** Folders grid — search + sort + infinite scroll (§18.2). */
const ERMPatientPicker = ({ onOpenFolder } = {}) => {
  const dispatch = useDispatch();
  const baseUrl = useMemo(() => String(import.meta.env.VITE_BASEURL_CARE || '').trim(), []);

  const hydrated = useSelector(selectErmHydrated);
  const selectedPatient = useSelector(selectErmSelectedPatient);
  const storeError = useSelector(selectErmLastError);

  const [inputQuery, setInputQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [sort, setSort] = useState('name_asc');
  const [patientHits, setPatientHits] = useState([]);
  const [patientNext, setPatientNext] = useState(null);
  const [patientLoading, setPatientLoading] = useState(false);
  const [patientLoadingMore, setPatientLoadingMore] = useState(false);
  const [patientError, setPatientError] = useState('');

  const listRef = useRef(null);
  const loadGenRef = useRef(0);
  const loadPatientsRef = useRef(null);

  useEffect(() => {
    if (!hydrated) dispatch(hydrateErmDocuments());
  }, [dispatch, hydrated]);

  const loadPatients = useCallback(
    async ({ append = false, nextUrl = null, search: searchTerm, sort: sortVal } = {}) => {
      if (!baseUrl) {
        setPatientHits([]);
        setPatientNext(null);
        setPatientError('Patient search is unavailable. Please try again later.');
        return;
      }

      const q = searchTerm !== undefined ? String(searchTerm || '').trim() : activeSearch;
      const orderKey = sortVal || sort;
      const isSearch = Boolean(q);

      const gen = loadGenRef.current + 1;
      loadGenRef.current = gen;

      if (append) setPatientLoadingMore(true);
      else {
        setPatientLoading(true);
        setPatientError('');
      }

      try {
        const data = await searchPatients({
          search: q,
          pageSize: PATIENT_SEARCH_PAGE_SIZE,
          page: 1,
          url: append ? nextUrl : undefined,
          sort: orderKey,
        });
        if (gen !== loadGenRef.current) return;

        setPatientHits((prev) =>
          append ? mergePatientHits(prev, data.results) : data.results
        );
        setPatientNext(isSearch ? null : data.next);
      } catch {
        if (gen !== loadGenRef.current) return;
        if (!append) {
          setPatientHits([]);
          setPatientNext(null);
          setPatientError('Unable to load patients right now. Please try again.');
        }
      } finally {
        if (gen === loadGenRef.current) {
          setPatientLoading(false);
          setPatientLoadingMore(false);
        }
      }
    },
    [baseUrl, activeSearch, sort]
  );

  loadPatientsRef.current = loadPatients;

  useEffect(() => {
    loadPatientsRef.current?.({ append: false, search: '', sort: 'name_asc' });
  }, []);

  const submitSearch = useCallback(() => {
    const q = inputQuery.trim();
    setActiveSearch(q);
    loadPatients({ append: false, search: q });
  }, [inputQuery, loadPatients]);

  const handleInputChange = useCallback((value) => {
    setInputQuery(value);
    if (!String(value || '').trim()) {
      setActiveSearch('');
      setPatientHits([]);
      setPatientNext(null);
      setPatientError('');
      loadPatientsRef.current?.({ append: false, search: '' });
    }
  }, []);

  const handleSortChange = useCallback(
    (value) => {
      setSort(value);
      loadPatients({ append: false, search: activeSearch, sort: value });
    },
    [activeSearch, loadPatients]
  );

  const handleListScroll = useCallback(() => {
    if (activeSearch) return;
    const el = listRef.current;
    if (!el || patientLoading || patientLoadingMore || !patientNext) return;
    const nearBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 48;
    if (nearBottom) loadPatients({ append: true, nextUrl: patientNext });
  }, [activeSearch, patientLoading, patientLoadingMore, patientNext, loadPatients]);

  const openFolder = useCallback(
    (patient) => {
      onOpenFolder?.();
      dispatch(setSelectedPatient(patient));
      dispatch(setErmError(null));
    },
    [dispatch, onOpenFolder]
  );

  const displayError = patientError || storeError;
  const inputTrimmed = inputQuery.trim();
  const listMatchesInput = !inputTrimmed || inputTrimmed === activeSearch;
  const visibleHits = listMatchesInput ? patientHits : [];

  const showEnterHint = inputTrimmed && inputTrimmed !== activeSearch && !patientLoading;
  const showNoResults =
    !patientLoading && !patientError && visibleHits.length === 0 && activeSearch && listMatchesInput;
  const showBrowseEmpty =
    !patientLoading && !patientError && visibleHits.length === 0 && !activeSearch;

  const selectedKey = patientRowKey(selectedPatient);
  const folderCount = visibleHits.length;

  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-2 border-b border-slate-100 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Folders</h2>
          {!patientLoading && folderCount > 0 ? (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
              {folderCount}
              {patientNext ? '+' : ''}
            </span>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 sm:max-w-xl">
          <div className="relative min-w-0 flex-1 basis-[10rem]">
            <FiSearch
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <input
              type="search"
              placeholder="Patient name or ID"
              value={inputQuery}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitSearch();
                }
              }}
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-8 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            {inputQuery ? (
              <button
                type="button"
                onClick={() => handleInputChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
                aria-label="Clear patient search"
              >
                <FiX className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={submitSearch}
            disabled={patientLoading}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Search
          </button>
          <select
            value={sort}
            onChange={(e) => handleSortChange(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            aria-label="Sort folders"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {displayError ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-100 bg-rose-50 px-3 py-2 sm:px-4"
          role="alert"
        >
          <p className="text-xs text-rose-700">{displayError}</p>
          <button
            type="button"
            onClick={() => loadPatients({ append: false, search: activeSearch })}
            className="rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div
        ref={listRef}
        onScroll={handleListScroll}
        className="max-h-[min(70vh,40rem)] overflow-y-auto px-3 py-2.5 sm:px-4"
        aria-label="Patient folders"
      >
        {patientLoading && visibleHits.length === 0 ? (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" aria-busy="true">
            {Array.from({ length: 8 }).map((_, i) => (
              <FolderSkeleton key={`sk-${i}`} />
            ))}
          </ul>
        ) : null}

        {showEnterHint ? (
          <p className="rounded-md border border-dashed border-slate-200 bg-slate-50/80 py-2.5 text-center text-xs text-slate-500">
            Press Enter or Search to find patients
          </p>
        ) : null}

        {showNoResults ? (
          <p className="py-8 text-center text-sm text-slate-600">No patients found</p>
        ) : null}

        {showBrowseEmpty ? (
          <p className="py-8 text-center text-sm text-slate-600">No patient folders yet</p>
        ) : null}

        {visibleHits.length > 0 ? (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {visibleHits.map((p) => {
              const key = patientRowKey(p);
              const isOpen = key === selectedKey;
              const name = patientDisplayName(p);
              const pid = patientIdText(p);
              const fullLabel = formatPatientLabel(p);
              return (
                <li key={key || fullLabel} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => openFolder(p)}
                    aria-pressed={isOpen}
                    title={`Open folder: ${fullLabel}`}
                    className={`group flex h-full w-full flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      isOpen
                        ? 'border-indigo-300 bg-indigo-50/90 shadow-sm ring-2 ring-indigo-200'
                        : 'border-slate-200/90 bg-white shadow-sm hover:-translate-y-0.5 hover:border-amber-300 hover:bg-amber-50/50 motion-reduce:hover:translate-y-0'
                    }`}
                  >
                    <span
                      className={`flex h-11 w-11 items-center justify-center rounded-lg border ${
                        isOpen
                          ? 'border-indigo-200 bg-indigo-100 text-indigo-700'
                          : 'border-amber-200 bg-amber-50 text-amber-700'
                      }`}
                    >
                      {isOpen ? (
                        <FaFolderOpen className="h-6 w-6" aria-hidden />
                      ) : (
                        <FiFolder className="h-6 w-6" aria-hidden />
                      )}
                    </span>
                    <span className="line-clamp-2 w-full text-[11px] font-semibold leading-snug text-slate-900 sm:text-xs">
                      {name}
                    </span>
                    {pid ? (
                      <span className="max-w-full truncate rounded-full bg-slate-100 px-1.5 py-px text-[10px] font-medium text-slate-600">
                        ID {pid}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {patientLoadingMore ? (
          <div className="mt-2.5 flex items-center justify-center gap-2 text-xs text-slate-500">
            <svg
              className="h-3.5 w-3.5 animate-spin text-indigo-600"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden
            >
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            Loading more folders…
          </div>
        ) : null}
      </div>
    </section>
  );
};

export default ERMPatientPicker;
