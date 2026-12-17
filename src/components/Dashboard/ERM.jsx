import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch, useSelector } from 'react-redux';
import { FiFolder, FiX } from 'react-icons/fi';
import ERMPatientPicker from './ERMPatientPicker';
import ERMPatientDocuments from './ERMPatientDocuments';
import { clearSelectedPatient, selectErmSelectedPatient } from '../../store/slices/ermSlice';
import { formatPatientLabel } from '../../api/ermPatientRecordsApi';

const SIZE_OPTIONS = ['20', '60', '80', 'All'];

const emptyDraft = () => ({ title: '', from: '', to: '', size: '20' });

/** Document Manager — folders grid vs global Title/From/To search (§18). */
const EMR = () => {
  const dispatch = useDispatch();
  const selectedPatient = useSelector(selectErmSelectedPatient);
  const [draft, setDraft] = useState(emptyDraft);
  const [applied, setApplied] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [folderModalVisible, setFolderModalVisible] = useState(false);
  const closeButtonRef = useRef(null);
  const prevPatientKeyRef = useRef(null);

  const patientLabel = selectedPatient ? formatPatientLabel(selectedPatient) : '';
  const patientPk = selectedPatient?.id ?? selectedPatient?.pk;
  const patientKey =
    selectedPatient?.id ?? selectedPatient?.pk ?? selectedPatient?.patient_id ?? null;

  const searchActive = Boolean(applied);

  const clearSearch = useCallback(() => {
    setDraft(emptyDraft());
    setApplied(null);
    setSearchLoading(false);
  }, []);

  const applySearch = useCallback(() => {
    const title = draft.title.trim();
    const from = draft.from.trim();
    const to = draft.to.trim();
    if (!title && !from && !to) {
      clearSearch();
      return;
    }
    dispatch(clearSelectedPatient());
    prevPatientKeyRef.current = null;
    setFolderModalVisible(false);
    setApplied({
      title,
      from,
      to,
      size: draft.size || '20',
    });
  }, [draft, dispatch, clearSearch]);

  const closeFolderModal = useCallback(() => {
    setFolderModalVisible(false);
    dispatch(clearSelectedPatient());
  }, [dispatch]);

  useEffect(() => {
    const key = patientKey != null && patientKey !== '' ? String(patientKey) : null;
    if (key && key !== prevPatientKeyRef.current) {
      clearSearch();
      setFolderModalVisible(true);
    }
    if (!key) setFolderModalVisible(false);
    prevPatientKeyRef.current = key;
  }, [patientKey, clearSearch]);

  useEffect(() => {
    if (!folderModalVisible || !selectedPatient) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeFolderModal();
      }
    };
    document.addEventListener('keydown', onKey);
    const t = window.setTimeout(() => closeButtonRef.current?.focus(), 50);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.clearTimeout(t);
    };
  }, [folderModalVisible, selectedPatient, closeFolderModal]);

  const showFolderModal = Boolean(selectedPatient) && !searchActive && folderModalVisible;

  const folderModal =
    showFolderModal && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-end justify-center p-2 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="erm-folder-modal-title"
          >
            <button
              type="button"
              className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px] motion-reduce:backdrop-blur-none"
              onClick={closeFolderModal}
              aria-label="Close patient folder"
            />
            <div
              className="relative flex max-h-[min(92vh,900px)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700">
                    <FiFolder className="h-4 w-4" aria-hidden />
                  </span>
                  <h2
                    id="erm-folder-modal-title"
                    className="truncate text-sm font-bold text-slate-900"
                  >
                    {patientLabel || 'Patient folder'}
                  </h2>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={closeFolderModal}
                  className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  aria-label="Close patient folder"
                >
                  <FiX className="h-4 w-4" aria-hidden />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5 sm:px-4 sm:py-3">
                <ERMPatientDocuments patientLabel={patientLabel} patientPk={patientPk} />
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-base font-semibold text-slate-900">Document Manager</h1>
          {searchActive ? (
            <button
              type="button"
              onClick={clearSearch}
              className="text-xs font-semibold text-indigo-700 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              ← Folders
            </button>
          ) : null}
        </div>

        <form
          className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            applySearch();
          }}
        >
          <div className="min-w-0 flex-1 basis-[12rem]">
            <label htmlFor="erm-filter-title" className="mb-1 block text-[11px] font-medium text-slate-600">
              Title
            </label>
            <input
              id="erm-filter-title"
              type="search"
              value={draft.title}
              onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
              placeholder="Search titles"
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div className="w-full sm:w-36">
            <label htmlFor="erm-filter-from" className="mb-1 block text-[11px] font-medium text-slate-600">
              From
            </label>
            <input
              id="erm-filter-from"
              type="date"
              value={draft.from}
              onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div className="w-full sm:w-36">
            <label htmlFor="erm-filter-to" className="mb-1 block text-[11px] font-medium text-slate-600">
              To
            </label>
            <input
              id="erm-filter-to"
              type="date"
              value={draft.to}
              onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
          <div className="w-full sm:w-28">
            <label htmlFor="erm-filter-size" className="mb-1 block text-[11px] font-medium text-slate-600">
              Size
            </label>
            <select
              id="erm-filter-size"
              value={draft.size}
              disabled={searchLoading}
              onChange={(e) => setDraft((d) => ({ ...d, size: e.target.value }))}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
            >
              {SIZE_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={searchLoading}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {searchLoading ? '…' : 'Apply'}
            </button>
            {searchActive ? (
              <button
                type="button"
                onClick={clearSearch}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                Clear
              </button>
            ) : null}
          </div>
        </form>
      </div>

      {searchActive ? (
        <ERMPatientDocuments
          hideListFilters
          listFilters={applied}
          onSearchLoadingChange={setSearchLoading}
        />
      ) : (
        <ERMPatientPicker onOpenFolder={() => clearSearch()} />
      )}

      {folderModal}
    </div>
  );
};

export default EMR;
