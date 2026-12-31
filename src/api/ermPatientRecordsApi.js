import axios from 'axios';
import { ERM_PATIENT_RECORDS_LOCAL_KEY } from '../constants/ermStorage';

/**
 * ERM patient-record API (Django / care backend).
 *
 * Expected routes (Bearer auth, same as /api/billing/patients/):
 *   GET    {VITE_BASEURL_CARE}/erm/patients/{patientPk}/records/
 *   POST   {VITE_BASEURL_CARE}/erm/patients/{patientPk}/records/
 *   PATCH  {VITE_BASEURL_CARE}/erm/patients/{patientPk}/records/{recordId}/
 *
 * GET/POST body shape (POST):
 *   { title: string, category?: string, template_id?: string, fields?: array, note?: string, field_values?: object }
 *
 * PATCH body:
 *   { field_values: { [fieldId: string]: string } }
 *
 * Record object (minimum):
 *   { id, patient, title, category, template_id, fields, field_values, note, created_at, updated_at }
 *
 * Set VITE_ERM_RECORDS_MODE=api when the backend routes are implemented.
 * Default is local (browser) so the dashboard works before /erm/ exists.
 */

const getBase = () => String(import.meta.env.VITE_BASEURL_CARE || '').replace(/\/$/, '');

/** Resolve relative or absolute pagination URLs from the care API. */
export const resolveCareApiPageUrl = (href) => {
  const base = getBase();
  if (href == null || href === '') return null;
  const raw = String(href).trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (!base) return raw;
  return `${base}${raw.startsWith('/') ? raw : `/${raw}`}`;
};

export const PATIENT_DOCUMENTS_PAGE_SIZE = 10;

/** Build query params for GET /api/billing/patient-documents/ (§18.1). */
export function buildDocListFilters({
  patient,
  title,
  titleIcontains,
  from,
  to,
  page = 1,
  pageSize = PATIENT_DOCUMENTS_PAGE_SIZE,
  ordering = '-created_at',
  search,
  uploadedBy,
} = {}) {
  const params = {
    page: Math.max(1, Number(page) || 1),
    ordering: ordering || '-created_at',
  };
  const id = String(patient ?? '').trim();
  if (id) params.patient = id;
  const icontains = String(titleIcontains ?? title ?? '').trim();
  if (icontains) params.title__icontains = icontains;
  const fromDay = String(from || '').trim();
  if (fromDay) params.created_at__gte = `${fromDay}T00:00:00Z`;
  const toDay = String(to || '').trim();
  if (toDay) params.created_at__lte = `${toDay}T23:59:59Z`;
  const q = String(search || '').trim();
  if (q) params.search = q;
  if (uploadedBy) params.uploaded_by = uploadedBy;
  if (pageSize === 'all' || pageSize === 'All') {
    params.page_size = 10000;
  } else {
    params.page_size = Math.max(1, Number(pageSize) || PATIENT_DOCUMENTS_PAGE_SIZE);
  }
  return params;
}

const buildPatientDocumentsPageUrl = (patientId, page, pageSize, titleSearch, extra = {}) => {
  const base = getBase();
  const built = new URL(`${base}/api/billing/patient-documents/`);
  const params = buildDocListFilters({
    patient: patientId,
    titleIcontains: titleSearch,
    page,
    pageSize,
    ...extra,
  });
  Object.entries(params).forEach(([k, v]) => {
    if (v != null && v !== '') built.searchParams.set(k, String(v));
  });
  return built.toString();
};

/** Keep optional patient + title filter on API pagination links. */
const normalizePatientDocumentsPageUrl = (pageUrl, patientId, titleSearch, extra = {}) => {
  const resolved = resolveCareApiPageUrl(pageUrl);
  if (!resolved) return null;
  try {
    const u = new URL(resolved);
    const id = String(patientId ?? '').trim();
    if (id) u.searchParams.set('patient', id);
    else u.searchParams.delete('patient');
    const title = String(titleSearch ?? '').trim();
    if (title) u.searchParams.set('title__icontains', title);
    else u.searchParams.delete('title__icontains');
    const from = String(extra.from || '').trim();
    if (from) u.searchParams.set('created_at__gte', `${from}T00:00:00Z`);
    const to = String(extra.to || '').trim();
    if (to) u.searchParams.set('created_at__lte', `${to}T23:59:59Z`);
    return u.toString();
  } catch {
    return resolved;
  }
};

const resolvePatientDocumentsPagination = (data, { page, pageSize, patientId, titleSearch }) => {
  const results = normalizeList(data);
  const pageSizeNum = Number(pageSize) || PATIENT_DOCUMENTS_PAGE_SIZE;
  const count = Number(data?.count ?? results.length) || 0;
  const current_page = Math.max(1, Number(data?.current_page ?? page) || 1);
  const apiTotalPages = Number(data?.total_pages);
  const total_pages =
    apiTotalPages > 0 ? apiTotalPages : Math.max(1, Math.ceil(count / pageSizeNum) || 1);

  const title = String(titleSearch ?? '').trim();
  let next = normalizePatientDocumentsPageUrl(data?.next, patientId, title);
  let previous = normalizePatientDocumentsPageUrl(data?.previous, patientId, title);

  if (!next && current_page < total_pages) {
    next = buildPatientDocumentsPageUrl(patientId, current_page + 1, pageSizeNum, title);
  }
  if (!previous && current_page > 1) {
    previous = buildPatientDocumentsPageUrl(patientId, current_page - 1, pageSizeNum, title);
  }
  if (current_page <= 1) previous = null;
  if (current_page >= total_pages) next = null;

  return { count, total_pages, current_page, next, previous };
};

const getToken = () => localStorage.getItem('access_token');

const authHeaders = () => {
  const token = getToken();
  if (!token) throw new Error('Authorization token missing. Please log in again.');
  return { Authorization: `Bearer ${token}` };
};

const recordsMode = () => {
  const m = String(import.meta.env.VITE_ERM_RECORDS_MODE || '').toLowerCase().trim();
  if (m === 'api') return 'api';
  if (m === 'local') return 'local';
  return 'local';
};

const recordsUrl = (patientPk) => `${getBase()}/erm/patients/${patientPk}/records/`;

const readLocalMap = () => {
  try {
    const raw = localStorage.getItem(ERM_PATIENT_RECORDS_LOCAL_KEY);
    if (!raw) return {};
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
};

const writeLocalMap = (map) => {
  localStorage.setItem(ERM_PATIENT_RECORDS_LOCAL_KEY, JSON.stringify(map));
};

const genLocalId = () => `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const normalizeList = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
};

export const PATIENT_SEARCH_PAGE_SIZE = 25;

const PATIENT_SORT_ORDERING = {
  name_asc: 'first_name',
  name_desc: '-first_name',
  id_asc: 'patient_id',
  id_desc: '-patient_id',
};

export async function searchPatients({
  search = '',
  pageSize = PATIENT_SEARCH_PAGE_SIZE,
  page = 1,
  url: pageUrl,
  sort = 'name_asc',
  ordering,
} = {}) {
  const base = getBase();
  const empty = {
    results: [],
    count: 0,
    next: null,
    previous: null,
    current_page: 1,
    total_pages: 1,
  };
  if (!base) return empty;

  const q = String(search || '').trim();
  const order =
    ordering || PATIENT_SORT_ORDERING[sort] || PATIENT_SORT_ORDERING.name_asc;
  let requestUrl = String(pageUrl || '').trim();
  if (!requestUrl) {
    const built = new URL(`${base}/api/billing/patients/`);
    built.searchParams.set('page_size', String(pageSize));
    built.searchParams.set('page', String(page));
    built.searchParams.set('ordering', order);
    if (q) built.searchParams.set('search', q);
    requestUrl = built.toString();
  }

  const res = await axios.get(requestUrl, { headers: authHeaders() });
  const data = res.data || {};
  const results = normalizeList(data);
  const count = Number(data.count ?? results.length) || 0;
  const pageSizeNum = Number(pageSize) || PATIENT_SEARCH_PAGE_SIZE;
  const current_page = Math.max(1, Number(data.current_page ?? page) || 1);
  const total_pages =
    Number(data.total_pages) > 0
      ? Number(data.total_pages)
      : Math.max(1, Math.ceil(count / pageSizeNum) || 1);

  let next = resolveCareApiPageUrl(data.next);
  if (!next && !q && current_page < total_pages) {
    const built = new URL(`${base}/api/billing/patients/`);
    built.searchParams.set('page_size', String(pageSizeNum));
    built.searchParams.set('page', String(current_page + 1));
    built.searchParams.set('ordering', order);
    next = built.toString();
  }
  if (current_page >= total_pages) next = null;
  // Search mode: page 1 only — no infinite scroll
  if (q) next = null;

  return {
    results,
    count,
    next,
    previous: resolveCareApiPageUrl(data.previous),
    current_page,
    total_pages,
  };
}

const fileNameFromUrl = (url) => {
  if (!url) return 'document';
  try {
    const path = new URL(String(url)).pathname;
    const base = path.split('/').filter(Boolean).pop() || 'document';
    return decodeURIComponent(base);
  } catch {
    const parts = String(url).split('/').filter(Boolean);
    return parts.pop() || 'document';
  }
};

const VIDEO_EXT_MIME = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
  m4v: 'video/x-m4v',
  ogv: 'video/ogg',
  wmv: 'video/x-ms-wmv',
  '3gp': 'video/3gpp',
  '3g2': 'video/3gpp2',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
};

const mimeFromFileName = (fileName) => {
  const ext = String(fileName || '')
    .match(/\.([a-z0-9]+)$/i)?.[1]
    ?.toLowerCase();
  if (!ext) return '';
  if (ext === 'pdf') return 'application/pdf';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'heif', 'avif'].includes(ext)) {
    return `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  }
  if (VIDEO_EXT_MIME[ext]) return VIDEO_EXT_MIME[ext];
  if (ext === 'csv') return 'text/csv';
  if (ext === 'xls') return 'application/vnd.ms-excel';
  if (ext === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return '';
};

const fileUrlFromApiItem = (item) => {
  if (!item) return '';
  if (typeof item === 'string') return String(item).trim();
  return String(item.file || item.url || item.file_url || '').trim();
};

const pagesFromApiRow = (row) => {
  const rawFiles = row?.files;
  if (Array.isArray(rawFiles) && rawFiles.length > 0) {
    return rawFiles
      .map((item, index) => {
        const dataUrl = fileUrlFromApiItem(item);
        if (!dataUrl) return null;
        const fileName = fileNameFromUrl(dataUrl);
        const fileId = item && typeof item === 'object' && item.id != null ? item.id : null;
        return {
          id: fileId != null ? `file-${fileId}` : `api-page-${row?.id}-${index}`,
          fileId,
          dataUrl,
          fileName,
          mimeType: mimeFromFileName(fileName),
        };
      })
      .filter(Boolean);
  }
  const fileUrl = String(row?.file || '').trim();
  if (!fileUrl) return [];
  const fileName = fileNameFromUrl(fileUrl);
  return [{ id: `api-page-${row?.id}`, fileId: null, dataUrl: fileUrl, fileName, mimeType: mimeFromFileName(fileName) }];
};

/** GET /api/billing/patients/{id}/documents/ — paginated patient file list. */
export function mapPatientDocumentFromApi(row) {
  const pages = pagesFromApiRow(row);
  const fileUrl = pages[0]?.dataUrl || String(row?.file || '').trim();
  const patientName =
    String(row?.patient_name || row?.patient_full_name || '').trim() ||
    [row?.patient_first_name, row?.patient_last_name].filter(Boolean).join(' ').trim() ||
    '';
  return {
    source: 'api',
    id: row?.id,
    patient: row?.patient,
    patientName,
    title: String(row?.name || row?.title || '').trim() || 'Document',
    documentType: String(row?.document_type || row?.documentType || '').trim(),
    fileUrl,
    uploadedBy: row?.uploaded_by,
    uploadedByName: String(row?.uploaded_by_name || '').trim(),
    remarks: String(row?.remarks || '').trim(),
    createdAt: row?.created_at,
    updatedAt: row?.updated_at,
    pages,
  };
}

/** Max combined upload size per document request (files + form fields). */
export const PATIENT_DOCUMENT_MAX_UPLOAD_MB = 5;
export const PATIENT_DOCUMENT_MAX_UPLOAD_BYTES = PATIENT_DOCUMENT_MAX_UPLOAD_MB * 1024 * 1024;

/** Rough multipart size (file bytes + boundaries + title/remarks fields). */
export const estimateDocumentUploadBytes = (files, { title = '', remarks = '' } = {}) => {
  const list = Array.isArray(files) ? files : [];
  const fileBytes = list.reduce((sum, f) => sum + (f?.size || 0), 0);
  const fieldBytes = String(title).length + String(remarks).length;
  return fileBytes + fieldBytes + list.length * 600 + 1200;
};

export function formatPatientDocumentUploadError(error) {
  const status = error?.response?.status;
  if (status === 413) {
    return `Upload too large — maximum ${PATIENT_DOCUMENT_MAX_UPLOAD_MB} MB total per upload. Compress the file or remove attachments.`;
  }
  if (!error?.response && String(error?.message || '').toLowerCase() === 'network error') {
    return `Upload failed. Keep the total upload under ${PATIENT_DOCUMENT_MAX_UPLOAD_MB} MB or check your connection.`;
  }
  const data = error?.response?.data;
  if (typeof data === 'string' && data.trim()) return data.trim();
  if (data?.detail) {
    const detail = String(data.detail);
    if (/unsupported media type/i.test(detail)) return 'Could not save this document. Try again.';
    return detail;
  }
  if (data?.message) return String(data.message);
  if (error?.message) return error.message;
  return 'Could not upload document.';
}

/** GET /api/billing/patient-documents/{patientDocumentId}/ */
export async function fetchPatientDocument(documentId) {
  const base = getBase();
  if (!base) throw new Error('Set VITE_BASEURL_CARE to load this document.');
  const docId = String(documentId ?? '').trim();
  if (!docId) throw new Error('Document is required.');
  const url = `${base}/api/billing/patient-documents/${encodeURIComponent(docId)}/`;
  try {
    const res = await axios.get(url, { headers: authHeaders() });
    const row = res.data?.id != null ? res.data : res.data?.data ?? res.data;
    if (!row || row.id == null) throw new Error('Could not load this document.');
    return mapPatientDocumentFromApi(row);
  } catch (error) {
    if (error?.message === 'Could not load this document.' || error?.message === 'Document is required.') throw error;
    const status = error?.response?.status;
    if (status === 401 || status === 403) throw new Error('You do not have permission to open this document.');
    if (status === 404) throw new Error('This document was not found.');
    throw new Error('Could not load this document. Try again.');
  }
}

export async function fetchPatientDocuments(
  patientPk,
  {
    page = 1,
    pageSize = PATIENT_DOCUMENTS_PAGE_SIZE,
    url: pageUrl,
    titleSearch,
    from,
    to,
    ordering = '-created_at',
    filters,
  } = {}
) {
  const base = getBase();
  if (!base) throw new Error('Set VITE_BASEURL_CARE to load patient documents.');
  const merged = {
    patient: patientPk,
    titleIcontains: titleSearch,
    from,
    to,
    page,
    pageSize,
    ordering,
    ...(filters && typeof filters === 'object' ? filters : {}),
  };
  const id = String(merged.patient ?? '').trim();
  const title = String(merged.titleIcontains ?? merged.title ?? '').trim();
  const hasDates = Boolean(String(merged.from || '').trim() || String(merged.to || '').trim());
  if (!id && !title && !hasDates && !String(pageUrl || '').trim()) {
    throw new Error('Patient or search filters are required.');
  }

  let requestUrl = String(pageUrl || '').trim();
  if (!requestUrl) {
    requestUrl = buildPatientDocumentsPageUrl(id, page, merged.pageSize, title, {
      from: merged.from,
      to: merged.to,
      ordering: merged.ordering,
    });
  } else {
    requestUrl = normalizePatientDocumentsPageUrl(pageUrl, id, title) || requestUrl;
  }

  const res = await axios.get(requestUrl, { headers: authHeaders() });
  const data = res.data || {};
  let results = normalizeList(data).map(mapPatientDocumentFromApi);
  let pagination = resolvePatientDocumentsPagination(data, {
    page,
    pageSize: merged.pageSize === 'all' || merged.pageSize === 'All' ? results.length || 1 : merged.pageSize,
    patientId: id,
    titleSearch: title,
  });

  // Size=All: if we guessed 10000 before knowing count, refetch once with exact count
  if (
    (merged.pageSize === 'all' || merged.pageSize === 'All') &&
    pagination.count > 0 &&
    results.length < pagination.count &&
    pagination.count < 10000
  ) {
    const exactUrl = buildPatientDocumentsPageUrl(id, 1, pagination.count, title, {
      from: merged.from,
      to: merged.to,
      ordering: merged.ordering,
    });
    const res2 = await axios.get(exactUrl, { headers: authHeaders() });
    const data2 = res2.data || {};
    results = normalizeList(data2).map(mapPatientDocumentFromApi);
    pagination = resolvePatientDocumentsPagination(data2, {
      page: 1,
      pageSize: pagination.count,
      patientId: id,
      titleSearch: title,
    });
  }

  return { results, ...pagination };
}

/**
 * POST patient documents.
 *
 * Backend has changed: `patient` is now passed in multipart form-data (not in the URL path).
 *
 * New:
 *   POST {VITE_BASEURL_CARE}/api/billing/patient-documents/
 *   multipart: patient, title, remarks, files (repeat key per file)
 */
export async function createPatientDocument(patientPk, { title, remarks = '', files, file }) {
  const base = getBase();
  if (!base) throw new Error('Set VITE_BASEURL_CARE to upload patient documents.');
  const patientId = String(patientPk ?? '').trim();
  if (!patientId) throw new Error('Patient is required.');
  const trimmedTitle = String(title || '').trim();
  if (!trimmedTitle) throw new Error('Document title is required.');

  const fileList = [];
  if (Array.isArray(files)) {
    for (const f of files) {
      if (f instanceof File) fileList.push(f);
    }
  } else if (file instanceof File) {
    fileList.push(file);
  }
  if (!fileList.length) throw new Error('At least one file is required.');

  const formData = new FormData();
  // Backend expects patient id in form-data.
  formData.append('patient', patientId);
  formData.append('title', trimmedTitle);
  const remarkText = String(remarks || '').trim();
  if (remarkText) formData.append('remarks', remarkText);
  for (const f of fileList) formData.append('files', f);

  const fileBytes = fileList.reduce((sum, f) => sum + (f?.size || 0), 0);
  if (fileBytes > PATIENT_DOCUMENT_MAX_UPLOAD_BYTES) {
    const err = new Error(formatPatientDocumentUploadError({ response: { status: 413 } }));
    err.code = 'UPLOAD_TOO_LARGE';
    throw err;
  }

  const urlNew = `${base}/api/billing/patient-documents/`;
  const token = getToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let res;
  try {
    res = await axios.post(urlNew, formData, { headers });
  } catch (error) {
    const wrapped = new Error(formatPatientDocumentUploadError(error));
    wrapped.cause = error;
    wrapped.response = error?.response;
    throw wrapped;
  }
  const row = res.data?.id != null ? res.data : res.data?.data ?? res.data;
  return mapPatientDocumentFromApi(row);
}

const fileStillOnDocument = (doc, fileId, fileUrl) =>
  (doc?.pages || []).some((page) => {
    if (fileId != null && page?.fileId != null && String(page.fileId) === String(fileId)) return true;
    return Boolean(fileUrl) && String(page?.dataUrl || '') === String(fileUrl);
  });

const patchRemoveDocumentFile = async (url, headers, { patientId, title, remarks, field, value }) => {
  const formData = new FormData();
  if (patientId) formData.append('patient', patientId);
  if (title) {
    formData.append('title', title);
    formData.append('name', title);
  }
  if (remarks !== undefined) formData.append('remarks', String(remarks || '').trim());
  formData.append(field, value);
  return axios.patch(url, formData, { headers });
};

/** Remove one uploaded file from a patient document. Keeps the document and the other files. */
export async function removePatientDocumentFile(patientPk, documentId, { fileId, fileUrl, title, remarks } = {}) {
  const base = getBase();
  if (!base) throw new Error('Set VITE_BASEURL_CARE to update patient documents.');
  const docId = String(documentId ?? '').trim();
  if (!docId) throw new Error('Document is required.');

  const current = await fetchPatientDocument(docId);
  const pages = Array.isArray(current.pages) ? current.pages : [];
  if (pages.length <= 1) {
    throw new Error('Keep at least one file, or remove the whole document.');
  }

  const match =
    pages.find((page) => fileId != null && page.fileId != null && String(page.fileId) === String(fileId)) ||
    pages.find((page) => fileUrl && String(page.dataUrl || '') === String(fileUrl));
  if (!match) throw new Error('This file was not found on the document.');
  const targetId = match.fileId;
  if (targetId == null || targetId === '') {
    throw new Error('This file cannot be removed on its own.');
  }

  const url = `${base}/api/billing/patient-documents/${encodeURIComponent(docId)}/`;
  const token = getToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const patientId = String(patientPk ?? current.patient ?? '').trim();
  const attempts = [
    { field: 'remove_files', value: String(targetId) },
    { field: 'delete_files', value: String(targetId) },
  ];

  let lastError = null;
  for (const attempt of attempts) {
    try {
      await patchRemoveDocumentFile(url, headers, {
        patientId,
        title: title || current.title,
        remarks: remarks !== undefined ? remarks : current.remarks,
        field: attempt.field,
        value: attempt.value,
      });
    } catch (error) {
      lastError = error;
      const status = error?.response?.status;
      if (status === 401 || status === 403) throw new Error('You do not have permission to remove this file.');
      if (status === 404) throw new Error('This document was not found.');
      continue;
    }

    let after;
    try {
      after = await fetchPatientDocument(docId);
    } catch (error) {
      if (error?.message === 'This document was not found.') {
        throw new Error('Could not remove this file. The document is no longer available.');
      }
      throw error;
    }
    if (!fileStillOnDocument(after, targetId, match.dataUrl)) return after;
    if ((after.pages || []).length < pages.length - 1) {
      throw new Error('Could not remove this file. Try again.');
    }
  }

  if (lastError?.response?.status === 401 || lastError?.response?.status === 403) {
    throw new Error('You do not have permission to remove this file.');
  }
  throw new Error('Could not remove this file. Try again.');
}

/** PATCH /api/billing/patient-documents/{recordId}/ — title, remarks, files when replacing attachments */
export async function updatePatientDocument(
  patientPk,
  documentId,
  { title, name, remarks, files, file } = {}
) {
  const base = getBase();
  if (!base) throw new Error('Set VITE_BASEURL_CARE to update patient documents.');
  const docId = String(documentId ?? '').trim();
  if (!docId) throw new Error('Document is required.');

  const trimmedTitle = String(title ?? name ?? '').trim();
  if (!trimmedTitle) throw new Error('Document title is required.');
  const trimmedRemarks = remarks !== undefined ? String(remarks || '').trim() : undefined;

  const fileList = [];
  if (Array.isArray(files)) {
    for (const f of files) {
      if (f instanceof File) fileList.push(f);
    }
  } else if (file instanceof File) {
    fileList.push(file);
  }

  const url = `${base}/api/billing/patient-documents/${encodeURIComponent(docId)}/`;
  const token = getToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (fileList.length) {
    const fileBytes = fileList.reduce((sum, f) => sum + (f?.size || 0), 0);
    if (fileBytes > PATIENT_DOCUMENT_MAX_UPLOAD_BYTES) {
      const err = new Error(formatPatientDocumentUploadError({ response: { status: 413 } }));
      err.code = 'UPLOAD_TOO_LARGE';
      throw err;
    }
  }
  const formData = new FormData();
  const patientId = String(patientPk ?? '').trim();
  if (patientId) formData.append('patient', patientId);
  formData.append('title', trimmedTitle);
  formData.append('name', trimmedTitle);
  if (trimmedRemarks !== undefined) formData.append('remarks', trimmedRemarks);
  for (const f of fileList) formData.append('files', f);

  let res;
  try {
    res = await axios.patch(url, formData, { headers });
  } catch (error) {
    const wrapped = new Error(formatPatientDocumentUploadError(error));
    wrapped.cause = error;
    wrapped.response = error?.response;
    throw wrapped;
  }
  const row = res.data?.id != null ? res.data : res.data?.data ?? res.data;
  return mapPatientDocumentFromApi(row);
}

/**
 * DELETE patient document.
 * Prefer DELETE /api/billing/patient-documents/{id}/?patient=
 * Fallback: DELETE /api/billing/patients/{patient}/documents/{id}/
 */
export async function deletePatientDocumentFromApi(patientPk, documentId) {
  const base = getBase();
  if (!base) throw new Error('Set VITE_BASEURL_CARE to delete patient documents.');
  const patientId = String(patientPk ?? '').trim();
  const docId = String(documentId ?? '').trim();
  if (!patientId || !docId) throw new Error('Patient and document are required.');

  const urlNewBase = `${base}/api/billing/patient-documents/${encodeURIComponent(docId)}/`;
  const urlNew = `${urlNewBase}?patient=${encodeURIComponent(patientId)}`;
  const urlOld = `${base}/api/billing/patients/${encodeURIComponent(patientId)}/documents/${encodeURIComponent(docId)}/`;

  try {
    await axios.delete(urlNew, { headers: authHeaders() });
  } catch (error) {
    await axios.delete(urlOld, { headers: authHeaders() });
  }
}

export function formatPatientLabel(p) {
  const first = String(p?.first_name ?? '').trim();
  const last = String(p?.last_name ?? '').trim();
  const name = [first, last].filter(Boolean).join(' ').trim() || String(p?.full_name || '').trim() || 'Patient';
  const pid = p?.patient_id ?? p?.id ?? '';
  return pid ? `${name} (ID: ${pid})` : name;
}

export async function listPatientErmRecords(patientPk) {
  if (recordsMode() === 'local') {
    const map = readLocalMap();
    const key = String(patientPk);
    return Array.isArray(map[key]) ? map[key] : [];
  }
  const res = await axios.get(recordsUrl(patientPk), { headers: authHeaders() });
  return normalizeList(res.data);
}

export async function createPatientErmRecord(patientPk, payload) {
  const body = {
    title: String(payload?.title || '').trim(),
    category: payload?.category || '',
    template_id: payload?.template_id || null,
    fields: Array.isArray(payload?.fields) ? payload.fields : [],
    field_values:
      payload?.field_values && typeof payload.field_values === 'object' ? payload.field_values : {},
    note: payload?.note != null ? String(payload.note) : '',
  };
  if (!body.title) throw new Error('Title is required.');

  if (recordsMode() === 'local') {
    const map = readLocalMap();
    const key = String(patientPk);
    const list = Array.isArray(map[key]) ? [...map[key]] : [];
    const row = {
      id: genLocalId(),
      patient: patientPk,
      ...body,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    list.unshift(row);
    map[key] = list;
    writeLocalMap(map);
    return row;
  }

  const res = await axios.post(recordsUrl(patientPk), body, { headers: authHeaders() });
  return res.data;
}

export async function updatePatientErmRecord(patientPk, recordId, { field_values: fieldValues } = {}) {
  if (fieldValues == null || typeof fieldValues !== 'object') {
    throw new Error('field_values object is required.');
  }

  if (recordsMode() === 'local') {
    const map = readLocalMap();
    const key = String(patientPk);
    const list = Array.isArray(map[key]) ? map[key] : [];
    const next = list.map((r) => {
      if (String(r.id) !== String(recordId)) return r;
      return {
        ...r,
        field_values: { ...fieldValues },
        updated_at: new Date().toISOString(),
      };
    });
    if (!next.some((r) => String(r.id) === String(recordId))) {
      throw new Error('Record not found for this patient.');
    }
    map[key] = next;
    writeLocalMap(map);
    return next.find((r) => String(r.id) === String(recordId));
  }

  const res = await axios.patch(
    `${recordsUrl(patientPk)}${encodeURIComponent(recordId)}/`,
    { field_values: fieldValues },
    { headers: authHeaders() }
  );
  return res.data;
}

export async function deletePatientErmRecord(patientPk, recordId) {
  if (recordsMode() === 'local') {
    const map = readLocalMap();
    const key = String(patientPk);
    const list = Array.isArray(map[key]) ? map[key].filter((r) => String(r.id) !== String(recordId)) : [];
    map[key] = list;
    writeLocalMap(map);
    return;
  }
  await axios.delete(`${recordsUrl(patientPk)}${encodeURIComponent(recordId)}/`, { headers: authHeaders() });
}

export function ermRecordsStorageHint() {
  return recordsMode() === 'api'
    ? `Using API: ${getBase()}/erm/patients/{id}/records/`
    : `Using browser storage (${ERM_PATIENT_RECORDS_LOCAL_KEY}). Set VITE_ERM_RECORDS_MODE=api after the backend is ready.`;
}
