import React, { useState, useEffect, useMemo, useRef, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  FiPlus,
  FiX,
  FiMapPin,
  FiPhone,
  FiBriefcase,
  FiGlobe,
  FiEdit2,
  FiTrash2,
  FiLoader,
  FiChevronLeft,
  FiChevronRight,
  FiImage,
  FiColumns,
  FiDownload,
  FiMoreVertical,
  FiSearch,
  FiFilter,
} from 'react-icons/fi';
import * as XLSX from 'xlsx';
import AlertModal from '../AlertModal';
import { compressFileForUpload } from '../../utils/compressUploadFiles';

const SERVICE_TYPE_OPTIONS = ['OPD', 'IN_HOUSE', 'CLIENT_SIDE'];

const ITEMS_PER_PAGE = 10; // Matches API page size

function servicesListUrl({ page = 1, search = '', status = 'all', serviceType = '', ordering = '' } = {}) {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('page_size', String(ITEMS_PER_PAGE));
  const q = String(search || '').trim();
  if (q) params.set('search', q);
  if (status === 'active') params.set('is_active', 'true');
  if (status === 'inactive') params.set('is_active', 'false');
  if (serviceType) params.set('service_type', serviceType);
  if (ordering) params.set('ordering', ordering);
  return `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/services/?${params.toString()}`;
}

function servicesPageFromUrl(pageUrl, fallback = 1) {
  if (!pageUrl) return fallback;
  try {
    const page = new URL(pageUrl, import.meta.env.VITE_BASEURL_CARE).searchParams.get('page');
    const n = Number(page);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  } catch {
    return fallback;
  }
}

function servicesPaginationFrom(data, listLength, page) {
  const count = data?.count ?? listLength;
  return {
    next: data?.next || null,
    previous: data?.previous || null,
    count,
    total_pages: data?.total_pages ?? Math.max(1, Math.ceil(count / ITEMS_PER_PAGE) || 1),
    current_page: data?.current_page ?? page,
  };
}

const SERVICE_COLUMNS = [
  { id: 'photo', label: 'Photo', locked: true },
  { id: 'name', label: 'Name', locked: true },
  { id: 'locality_type', label: 'Locality type' },
  { id: 'venues', label: 'Venues' },
  { id: 'location', label: 'Location' },
  { id: 'contact', label: 'Contact' },
  { id: 'website', label: 'Website' },
  { id: 'tags', label: 'Tags' },
  { id: 'active', label: 'Active' },
  { id: 'actions', label: 'Actions', locked: true },
];

const SERVICE_COL_VIS_KEY = 'serviceDashboard_columnVisibility';
const SERVICE_COL_ORDER_KEY = 'serviceDashboard_columnOrder';

const DEFAULT_SERVICE_COL_VIS = Object.fromEntries(SERVICE_COLUMNS.map((c) => [c.id, true]));
const DEFAULT_SERVICE_COL_ORDER = SERVICE_COLUMNS.map((c) => c.id);

const parseServiceIsActive = (value) => {
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  return Boolean(value);
};

const serviceLocation = (sp) => {
  const place = String(sp?.place || '').trim();
  if (place) return place;
  const parts = [sp?.address, sp?.city].filter(Boolean).map((s) => String(s).trim());
  return parts.length ? parts.join(', ') : '—';
};

const serviceLocalityType = (sp) => {
  const raw = sp?.service_type || sp?.locality_type || sp?.location_type || '';
  return String(raw || '—').replace(/_/g, ' ');
};

const serviceVenueIds = (sp) => {
  const raw = sp?.venue ?? sp?.venues ?? [];
  if (!Array.isArray(raw)) return raw != null && raw !== '' ? [raw] : [];
  return raw
    .map((v) => (typeof v === 'object' ? v.id ?? v.pk : v))
    .filter((id) => id != null && id !== '');
};

const serviceVenueLabels = (sp, venueLookup) => {
  const ids = serviceVenueIds(sp);
  if (!ids.length) {
    if (Array.isArray(sp?.venues) && sp.venues.some((v) => typeof v === 'object' && v?.name)) {
      return sp.venues.map((v) => v.name).filter(Boolean).join(', ') || '—';
    }
    return '—';
  }
  return (
    ids
      .map((id) => venueLookup.get(String(id)) || `Venue ${id}`)
      .join(', ') || '—'
  );
};

const serviceTags = (sp) => {
  if (Array.isArray(sp?.tags) && sp.tags.length > 0) return sp.tags;
  if (Array.isArray(sp?.services) && sp.services.length > 0) return sp.services;
  return [];
};

/** Collect photo URLs from `photos[]` and optional `logo`. */
const servicePhotoUrls = (sp) => {
  const urls = [];
  const photos = Array.isArray(sp?.photos) ? sp.photos : [];
  photos.forEach((p) => {
    const url =
      typeof p === 'string'
        ? p.trim()
        : String(p?.image || p?.url || '').trim();
    if (url && !urls.includes(url)) urls.push(url);
  });
  const logo = sp?.logo;
  if (typeof logo === 'string' && logo.trim() && !urls.includes(logo.trim())) {
    urls.unshift(logo.trim());
  } else if (logo && typeof logo === 'object') {
    const logoUrl = String(logo.image || logo.url || '').trim();
    if (logoUrl && !urls.includes(logoUrl)) urls.unshift(logoUrl);
  }
  return urls;
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ServicePhotoCarousel = ({ urls, name, onOpen }) => {
  const [index, setIndex] = useState(0);
  const [imgError, setImgError] = useState(false);
  const urlKey = Array.isArray(urls) ? urls.join('|') : '';
  const count = urls.length;
  const safeIndex = count ? Math.min(index, count - 1) : 0;
  const current = count ? urls[safeIndex] : null;

  useEffect(() => {
    setIndex(0);
    setImgError(false);
  }, [urlKey]);

  if (!count) {
    return (
      <div
        className="inline-flex h-14 w-14 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-400"
        role="img"
        aria-label={`${name}: no photos`}
      >
        <FiImage className="h-5 w-5" aria-hidden />
      </div>
    );
  }

  const go = (dir, e) => {
    e.stopPropagation();
    setImgError(false);
    setIndex((i) => (i + dir + count) % count);
  };

  return (
    <div className="flex w-[4.5rem] flex-col items-center gap-1">
      <button
        type="button"
        onClick={() => onOpen?.(safeIndex)}
        className="group relative block aspect-square h-14 w-14 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 active:scale-[0.98]"
        aria-label={`Open photos for ${name}, photo ${safeIndex + 1} of ${count}`}
      >
        {!imgError ? (
          <img
            src={current}
            alt=""
            className="h-full w-full object-cover transition-opacity duration-150 group-hover:opacity-90"
            loading="lazy"
            decoding="async"
            onError={() => setImgError(true)}
          />
        ) : (
          <span className="inline-flex h-full w-full items-center justify-center text-slate-400">
            <FiImage className="h-5 w-5" aria-hidden />
          </span>
        )}
        {count > 1 ? (
          <span className="absolute bottom-0.5 right-0.5 rounded-md bg-slate-900/75 px-1 py-px text-[10px] font-semibold tabular-nums text-white">
            {safeIndex + 1}/{count}
          </span>
        ) : null}
      </button>
      {count > 1 ? (
        <div className="flex items-center gap-1" role="group" aria-label={`${name} photo controls`}>
          <button
            type="button"
            onClick={(e) => go(-1, e)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 active:scale-[0.98] sm:h-7 sm:w-7"
            aria-label={`Previous photo for ${name}`}
          >
            <FiChevronLeft className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={(e) => go(1, e)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 active:scale-[0.98] sm:h-7 sm:w-7"
            aria-label={`Next photo for ${name}`}
          >
            <FiChevronRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
};

const ServicePhotoLightbox = ({ urls, name, startIndex = 0, onClose }) => {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const restoreFocusRef = useRef(null);
  const [index, setIndex] = useState(startIndex);
  const count = urls.length;

  useEffect(() => {
    setIndex(Math.min(Math.max(0, startIndex), Math.max(count - 1, 0)));
  }, [startIndex, count]);

  useEffect(() => {
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
        return;
      }
      if (e.key === 'ArrowLeft' && count > 1) {
        e.preventDefault();
        setIndex((i) => (i - 1 + count) % count);
        return;
      }
      if (e.key === 'ArrowRight' && count > 1) {
        e.preventDefault();
        setIndex((i) => (i + 1) % count);
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const nodes = Array.from(panelRef.current.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        (el) => el instanceof HTMLElement && !el.hasAttribute('disabled')
      );
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      const prev = restoreFocusRef.current;
      if (prev && typeof prev.focus === 'function') {
        prev.focus();
      }
    };
  }, [onClose, count]);

  if (!count || typeof document === 'undefined') return null;

  const current = urls[index];

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4"
      role="presentation"
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/60 transition-opacity duration-200"
        aria-label="Close photo viewer"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="relative z-10 flex max-h-[min(90dvh,900px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-md motion-safe:animate-[fadeScaleIn_0.22s_ease-out]"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-sm font-semibold text-slate-900">
              {name}
            </h2>
            <p id={descId} className="text-xs text-slate-500" aria-live="polite">
              Photo {index + 1} of {count}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 active:scale-[0.98]"
            aria-label="Close photo viewer"
          >
            <FiX className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="relative flex min-h-[min(50dvh,420px)] flex-1 items-center justify-center bg-slate-950 px-14 py-6 sm:min-h-[min(60dvh,560px)] sm:px-16">
          {count > 1 ? (
            <button
              type="button"
              onClick={() => setIndex((i) => (i - 1 + count) % count)}
              className="absolute left-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-slate-500 bg-slate-900/85 text-white hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 active:scale-[0.98] sm:left-3"
              aria-label="Previous photo"
            >
              <FiChevronLeft className="h-5 w-5" aria-hidden />
            </button>
          ) : null}
          <img
            key={current}
            src={current}
            alt={`${name} photo ${index + 1} of ${count}`}
            className="max-h-[min(65dvh,640px)] max-w-full object-contain"
            decoding="async"
          />
          {count > 1 ? (
            <button
              type="button"
              onClick={() => setIndex((i) => (i + 1) % count)}
              className="absolute right-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-slate-500 bg-slate-900/85 text-white hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 active:scale-[0.98] sm:right-3"
              aria-label="Next photo"
            >
              <FiChevronRight className="h-5 w-5" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
};

const ServiceDashboard = () => {
  const navigate = useNavigate();
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [adminServices, setAdminServices] = useState([]);
  const [isLoadingServices, setIsLoadingServices] = useState(false);
  const [servicesError, setServicesError] = useState('');
  const [isLoadingServiceDetails, setIsLoadingServiceDetails] = useState(false);
  const [isAddingService, setIsAddingService] = useState(false);
  const [isUpdatingService, setIsUpdatingService] = useState(false);
  const [isDeletingService, setIsDeletingService] = useState(false);
  const [togglingActiveId, setTogglingActiveId] = useState(null);
  const [isLoadingAPI, setIsLoadingAPI] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('');
  const [isCompressingPhotos, setIsCompressingPhotos] = useState(false);
  const [isCompressingLogo, setIsCompressingLogo] = useState(false);
  const [photoLightbox, setPhotoLightbox] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    contact: '',
    email: '',
    address: '',
    city: '',
    services: '',
    service_type: '',
    venue: [],
    is_active: true,
    photos: [],
    logo: null,
    website: '',
    description: '',
    quick_info: {
      starting_price_from: '',
      response_time: '',
      advance_booking: '',
      cancellation: ''
    }
  });

  const [locations, setLocations] = useState([]);
  const [isLoadingLocations, setIsLoadingLocations] = useState(false);
  const [serviceSearch, setServiceSearch] = useState('');
  const [serviceStatus, setServiceStatus] = useState('all');
  const [serviceTypeFilter, setServiceTypeFilter] = useState('');
  const [serviceOrdering, setServiceOrdering] = useState('');
  const [nameSortOpen, setNameSortOpen] = useState(false);
  const [nameSortMenu, setNameSortMenu] = useState({ top: 0, left: 0 });
  const nameSortRef = useRef(null);
  const nameSortMenuRef = useRef(null);
  const [servicesPagination, setServicesPagination] = useState({
    next: null,
    previous: null,
    count: 0,
    total_pages: 1,
    current_page: 1,
  });
  const [alertState, setAlertState] = useState({ open: false, type: 'info', message: '' });
  const showAlert = useCallback((message, type = 'info') => {
    setAlertState({ open: true, type, message: String(message) });
  }, []);
  const closeAlert = useCallback(() => setAlertState(prev => ({ ...prev, open: false })), []);

  const [showColumnChooser, setShowColumnChooser] = useState(false);
  const [draggedColumn, setDraggedColumn] = useState(null);
  const [columnVisibility, setColumnVisibility] = useState(() => {
    try {
      const saved = localStorage.getItem(SERVICE_COL_VIS_KEY);
      if (saved) return { ...DEFAULT_SERVICE_COL_VIS, ...JSON.parse(saved) };
    } catch {
      /* ignore */
    }
    return { ...DEFAULT_SERVICE_COL_VIS };
  });
  const [columnOrder, setColumnOrder] = useState(() => {
    try {
      const saved = localStorage.getItem(SERVICE_COL_ORDER_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length) {
          const missing = DEFAULT_SERVICE_COL_ORDER.filter((id) => !parsed.includes(id));
          return [...parsed.filter((id) => DEFAULT_SERVICE_COL_ORDER.includes(id)), ...missing];
        }
      }
    } catch {
      /* ignore */
    }
    return [...DEFAULT_SERVICE_COL_ORDER];
  });

  useEffect(() => {
    try {
      localStorage.setItem(SERVICE_COL_VIS_KEY, JSON.stringify(columnVisibility));
    } catch {
      /* ignore */
    }
  }, [columnVisibility]);

  useEffect(() => {
    try {
      localStorage.setItem(SERVICE_COL_ORDER_KEY, JSON.stringify(columnOrder));
    } catch {
      /* ignore */
    }
  }, [columnOrder]);

  const visibleColumns = useMemo(
    () =>
      columnOrder
        .filter((id) => columnVisibility[id] !== false)
        .map((id) => SERVICE_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, columnVisibility]
  );

  const venueLookup = useMemo(() => {
    const map = new Map();
    (locations || []).forEach((v) => {
      if (v?.id != null) map.set(String(v.id), v.name || `Venue ${v.id}`);
    });
    return map;
  }, [locations]);

  const handleHeaderDragStart = (e, index) => {
    setDraggedColumn(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleHeaderDragOver = (e, index) => {
    e.preventDefault();
    if (draggedColumn == null || draggedColumn === index) return;
    const visibleIds = visibleColumns.map((c) => c.id);
    const draggedId = visibleIds[draggedColumn];
    const targetId = visibleIds[index];
    if (!draggedId || !targetId) return;
    const next = [...columnOrder];
    const from = next.indexOf(draggedId);
    const to = next.indexOf(targetId);
    if (from < 0 || to < 0) return;
    next.splice(from, 1);
    next.splice(to, 0, draggedId);
    setColumnOrder(next);
    setDraggedColumn(index);
  };

  const handleHeaderDragEnd = () => setDraggedColumn(null);

  const exportServicesExcel = () => {
    const rows = adminServices.map((sp) => ({
      Name: sp.name || '',
      'Locality type': serviceLocalityType(sp),
      Venues: serviceVenueLabels(sp, venueLookup),
      Location: serviceLocation(sp),
      Contact: sp.contact || '',
      Website: sp.website || '',
      Tags: serviceTags(sp).join(', '),
      Active: parseServiceIsActive(sp.is_active) ? 'Yes' : 'No',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Services');
    XLSX.writeFile(wb, `services-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  useEffect(() => {
    if (!nameSortOpen) return undefined;
    const close = (event) => {
      const inButton = nameSortRef.current && nameSortRef.current.contains(event.target);
      const inMenu = nameSortMenuRef.current && nameSortMenuRef.current.contains(event.target);
      if (!inButton && !inMenu) setNameSortOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setNameSortOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [nameSortOpen]);

  // Use ref and AbortController to prevent double API calls (React StrictMode in development)
  const abortControllerRef = useRef(null);
  const isFetchingRef = useRef(false);

  // Load admin services from API
  useEffect(() => {
    // Cancel any existing request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    // Prevent double fetch - if already fetching, return
    if (isFetchingRef.current) {
      return;
    }
    isFetchingRef.current = true;

    // Create AbortController to cancel request if component unmounts or remounts
    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    // Call loadServices with abort signal
    const loadServicesWithSignal = async () => {
      const accessToken = localStorage.getItem('access_token');
      if (!accessToken) {
        setServicesError('Authorization token missing. Please log in again.');
        return;
      }

      if (signal.aborted) return;

      setIsLoadingServices(true);
      setIsLoadingAPI(true);
      setLoadingMessage('Loading services...');
      setServicesError('');

      try {
        const url = servicesListUrl();
        if (signal.aborted) return;
        const response = await axios.get(url, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: signal
        });
        if (signal.aborted) return;
        const data = response.data;
        const list = Array.isArray(data) ? data : (data?.results || data?.data || []);
        setAdminServices(list);
        setServicesPagination(servicesPaginationFrom(data, list.length, 1));
        isFetchingRef.current = false;
      } catch (error) {
        // Don't log or handle errors if request was aborted
        if (axios.isCancel(error) || signal.aborted) {
          return;
        }
        const errorMessage = error.response?.data?.message || 
                            error.response?.data?.detail || 
                            error.message || 
                            'Failed to fetch services.';
        setServicesError(errorMessage);
        setAdminServices([]);
        isFetchingRef.current = false;
      } finally {
        if (!signal.aborted) {
          setIsLoadingServices(false);
          setIsLoadingAPI(false);
          setLoadingMessage('');
        }
      }
    };

    loadServicesWithSignal();

    // Cleanup function
    return () => {
      isFetchingRef.current = false;
      // Abort any pending requests
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const loadServices = async (pageUrl = null, filters = {}) => {
    const accessToken = localStorage.getItem('access_token');
    if (!accessToken) {
      setServicesError('Authorization token missing. Please log in again.');
      return;
    }

    setIsLoadingServices(true);
    setIsLoadingAPI(true);
    setLoadingMessage(pageUrl ? 'Loading page...' : 'Loading services...');
    setServicesError('');

    const page = pageUrl ? servicesPageFromUrl(pageUrl, servicesPagination.current_page || 1) : 1;
    const url =
      pageUrl ||
      servicesListUrl({
        page,
        search: filters.search ?? serviceSearch,
        status: filters.status ?? serviceStatus,
        serviceType: filters.serviceType ?? serviceTypeFilter,
        ordering: filters.ordering ?? serviceOrdering,
      });
    try {
      const response = await axios.get(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const data = response.data;
      const list = Array.isArray(data) ? data : (data?.results || data?.data || []);
      setAdminServices(list);
      setServicesPagination(servicesPaginationFrom(data, list.length, page));
    } catch (error) {
      const errorMessage = error.response?.data?.message || 
                          error.response?.data?.detail || 
                          error.message || 
                          'Failed to fetch services.';
      setServicesError(errorMessage);
      setAdminServices([]);
    } finally {
      setIsLoadingServices(false);
      setIsLoadingAPI(false);
      setLoadingMessage('');
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      contact: '',
      email: '',
      address: '',
      city: '',
      services: '',
      service_type: '',
      venue: [],
      is_active: true,
      photos: [],
      logo: null,
      website: '',
      description: '',
      quick_info: {
        starting_price_from: '',
        response_time: '',
        advance_booking: '',
        cancellation: ''
      }
    });
  };

  // Load locations (venues) from booking API for dropdown
  useEffect(() => {
    const loadLocations = async () => {
      const accessToken = localStorage.getItem('access_token');
      if (!accessToken) return;
      setIsLoadingLocations(true);
      try {
        const allResults = [];
        let url = `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/`;
        while (url) {
          const response = await axios.get(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          const data = response.data;
          const list = data.results || [];
          allResults.push(...list);
          url = data.next || null;
        }
        setLocations(allResults);
      } catch (err) {
        console.error('Failed to fetch locations:', err);
        setLocations([]);
      } finally {
        setIsLoadingLocations(false);
      }
    };
    loadLocations();
  }, []);

  // Compress images when added; compressed files are sent on save
  const handlePhotoChange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    e.target.value = '';

    setIsCompressingPhotos(true);
    try {
      const compressedFiles = [];
      for (const raw of files) {
        try {
          const result = await compressFileForUpload(raw, { maxDimension: 1920 });
          compressedFiles.push(result?.file || raw);
        } catch {
          compressedFiles.push(raw);
        }
      }
      if (compressedFiles.length) {
        setFormData((prev) => ({
          ...prev,
          photos: [...prev.photos, ...compressedFiles],
        }));
      }
    } finally {
      setIsCompressingPhotos(false);
    }
  };

  const handleRemovePhoto = (index) => {
    setFormData((prev) => ({
      ...prev,
      photos: prev.photos.filter((_, i) => i !== index),
    }));
  };

  const handleLogoChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      setFormData((prev) => ({ ...prev, logo: null }));
      return;
    }

    setIsCompressingLogo(true);
    try {
      const result = await compressFileForUpload(file, { maxDimension: 1920 });
      setFormData((prev) => ({ ...prev, logo: result?.file || file }));
    } catch {
      setFormData((prev) => ({ ...prev, logo: file }));
    } finally {
      setIsCompressingLogo(false);
    }
  };

  // Get preview URLs for photos (either File objects or string URLs)
  const getPhotoPreviews = useMemo(() => {
    return formData.photos.map(photo => {
      if (photo instanceof File) {
        return URL.createObjectURL(photo);
      }
      if (typeof photo === 'string') {
        return photo;
      }
      return null;
    }).filter(Boolean);
  }, [formData.photos]);

  // Get preview URL for logo (either File object or string URL)
  const getLogoPreview = useMemo(() => {
    if (!formData.logo) return null;
    if (formData.logo instanceof File) {
      return URL.createObjectURL(formData.logo);
    }
    if (typeof formData.logo === 'string') {
      return formData.logo;
    }
    return null;
  }, [formData.logo]);

  // Cleanup object URLs when they change
  useEffect(() => {
    return () => {
      // Revoke URLs created for File objects in getPhotoPreviews
      formData.photos.forEach(photo => {
        if (photo instanceof File) {
          // Note: URLs are created in getPhotoPreviews useMemo, but we need to revoke them
          // Since useMemo creates new URLs on each change, we revoke old ones here
        }
      });
      if (getLogoPreview && formData.logo instanceof File) {
        URL.revokeObjectURL(getLogoPreview);
      }
    };
  }, [formData.photos, getLogoPreview, formData.logo]);

  const handleAddService = async () => {
    const missingFields = [];
    if (!formData.name || !formData.name.trim()) missingFields.push('Service Name');
    if (!formData.contact || !formData.contact.trim()) missingFields.push('Contact Number');
    if (!formData.address || !formData.address.trim()) missingFields.push('Address');
    if (!formData.city || !formData.city.trim()) missingFields.push('City');
    if (!formData.services || !formData.services.trim()) missingFields.push('Services/Tags');

    if (missingFields.length > 0) {
      showAlert(`Please fill in the following required fields:\n\n${missingFields.join('\n')}`, 'warning');
      return;
    }

    const accessToken = localStorage.getItem('access_token');
    if (!accessToken) {
      showAlert('Authorization token missing. Please log in again.', 'error');
      return;
    }

    setIsAddingService(true);
    setIsLoadingAPI(true);
    setLoadingMessage('Adding service...');

    try {
      // Create FormData object
      const formDataToSend = new FormData();
      
      // Add text fields
      formDataToSend.append('name', formData.name);
      formDataToSend.append('contact', formData.contact);
      if (formData.email) {
        formDataToSend.append('email', formData.email);
      }
      formDataToSend.append('address', formData.address);
      formDataToSend.append('city', formData.city);
      // Convert services string to tags array and send as JSON
      const tagsArray = formData.services.split(',').map(s => s.trim()).filter(s => s);
      formDataToSend.append('tags', JSON.stringify(tagsArray));
      if (formData.service_type) {
        formDataToSend.append('service_type', formData.service_type);
      }
      if (formData.website) {
        formDataToSend.append('website', formData.website);
      }
      if (formData.description) {
        formDataToSend.append('description', formData.description);
      }
      if (formData.service_type !== 'CLIENT_SIDE' && formData.venue && formData.venue.length > 0) {
        formData.venue.forEach((id) => formDataToSend.append('venue', Number(id)));
      }

      // Add file fields (photos and logo)
      if (formData.photos && formData.photos.length > 0) {
        formData.photos.forEach((photo) => {
          if (photo instanceof File) {
            formDataToSend.append('photos', photo);
          }
        });
      }
      if (formData.logo && formData.logo instanceof File) {
        formDataToSend.append('logo', formData.logo);
      }

      // Add quick_info as JSON string or individual fields
      if (formData.quick_info) {
        if (formData.quick_info.starting_price_from) {
          formDataToSend.append('starting_price_from', formData.quick_info.starting_price_from);
        }
        if (formData.quick_info.response_time) {
          formDataToSend.append('response_time', formData.quick_info.response_time);
        }
        if (formData.quick_info.advance_booking) {
          formDataToSend.append('advance_booking', formData.quick_info.advance_booking);
        }
        if (formData.quick_info.cancellation) {
          formDataToSend.append('cancellation', formData.quick_info.cancellation);
        }
      }

      // Make API POST request
      const response = await axios.post(
        `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/services/`,
        formDataToSend,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      // Handle successful response
      if (response.data) {
        showAlert('Service added successfully!', 'success');
        resetForm();
        setShowAddModal(false);
        await loadServices(); // Reload to update the list
      }
    } catch (error) {
      const errorMessage = error.response?.data?.message || 
                          error.response?.data?.detail || 
                          error.message || 
                          'Failed to add service. Please try again.';
      showAlert(errorMessage, 'error');
    } finally {
      setIsAddingService(false);
      setIsLoadingAPI(false);
      setLoadingMessage('');
    }
  };

  const handleEditService = async (service) => {
    if (!service || !service.id) {
      showAlert('Service ID is missing. Cannot edit.', 'warning');
      return;
    }

    const accessToken = localStorage.getItem('access_token');
    if (!accessToken) {
      showAlert('Authorization token missing. Please log in again.', 'error');
      return;
    }

    setIsLoadingServiceDetails(true);
    setIsLoadingAPI(true);
    setLoadingMessage('Loading service details...');
    setShowEditModal(true);
    setEditingService(service); // Set temporarily for loading state

    try {
      // Fetch the specific service details from API
      const response = await axios.get(
        `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/services/${service.id}/`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      const serviceData = response.data;

      // Parse place into address and city if needed
      let address = serviceData.address || '';
      let city = serviceData.city || '';
      if (!address && !city && serviceData.place) {
        const parts = serviceData.place.split(',').map(s => s.trim());
        if (parts.length >= 2) {
          address = parts.slice(0, -1).join(', ');
          city = parts[parts.length - 1];
        } else {
          address = serviceData.place;
        }
      }
      
      // Get all photos from photos array - photos is array of objects with image field
      const photosArray = (serviceData.photos && Array.isArray(serviceData.photos) && serviceData.photos.length > 0)
        ? serviceData.photos.map(p => p.image || p).filter(Boolean)
        : [];

      // Get tags or services
      const tagsOrServices = Array.isArray(serviceData.tags) && serviceData.tags.length > 0
        ? serviceData.tags
        : (Array.isArray(serviceData.services) ? serviceData.services : []);

      setFormData({
        name: serviceData.name || '',
        contact: serviceData.contact || '',
        email: serviceData.email || '',
        address: address,
        city: city,
        services: tagsOrServices.join(', '),
        service_type: serviceData.service_type || '',
        venue: Array.isArray(serviceData.venue) ? serviceData.venue.map(Number) : (serviceData.venue != null ? [Number(serviceData.venue)] : (serviceData.location != null ? [Number(serviceData.location)] : [])),
        is_active: serviceData.is_active !== undefined ? Boolean(serviceData.is_active) : true,
        photos: photosArray,
        logo: serviceData.logo || null,
        website: serviceData.website || '',
        description: serviceData.description || '',
        quick_info: serviceData.quick_info && typeof serviceData.quick_info === 'object' ? {
          starting_price_from: serviceData.quick_info.starting_price_from || '',
          response_time: serviceData.quick_info.response_time || '',
          advance_booking: serviceData.quick_info.advance_booking || '',
          cancellation: serviceData.quick_info.cancellation || ''
        } : {
          starting_price_from: serviceData.starting_price_from || '',
          response_time: serviceData.response_time || '',
          advance_booking: serviceData.advance_booking || '',
          cancellation: serviceData.cancellation || ''
        }
      });

      setEditingService(serviceData); // Set the fetched service data
    } catch (error) {
      const errorMessage = error.response?.data?.message || 
                          error.response?.data?.detail || 
                          error.message || 
                          'Failed to fetch service details.';
      showAlert(errorMessage, 'error');
      setShowEditModal(false);
      setEditingService(null);
    } finally {
      setIsLoadingServiceDetails(false);
      setIsLoadingAPI(false);
      setLoadingMessage('');
    }
  };

  const handleUpdateService = async () => {
    const missingFields = [];
    if (!formData.name || !formData.name.trim()) missingFields.push('Service Name');
    if (!formData.contact || !formData.contact.trim()) missingFields.push('Contact Number');
    if (!formData.address || !formData.address.trim()) missingFields.push('Address');
    if (!formData.city || !formData.city.trim()) missingFields.push('City');
    if (!formData.services || !formData.services.trim()) missingFields.push('Services/Tags');

    if (missingFields.length > 0) {
      showAlert(`Please fill in the following required fields:\n\n${missingFields.join('\n')}`, 'warning');
      return;
    }

    if (!editingService || !editingService.id) {
      showAlert('Service ID is missing. Cannot update.', 'warning');
      return;
    }

    const accessToken = localStorage.getItem('access_token');
    if (!accessToken) {
      showAlert('Authorization token missing. Please log in again.', 'error');
      return;
    }

    setIsUpdatingService(true);
    setIsLoadingAPI(true);
    setLoadingMessage('Updating service...');

    try {
      // Create FormData object
      const formDataToSend = new FormData();
      
      // Add text fields
      formDataToSend.append('name', formData.name);
      formDataToSend.append('contact', formData.contact);
      if (formData.email) {
        formDataToSend.append('email', formData.email);
      }
      formDataToSend.append('address', formData.address);
      formDataToSend.append('city', formData.city);
      // Convert services string to tags array and send as JSON
      const tagsArray = formData.services.split(',').map(s => s.trim()).filter(s => s);
      formDataToSend.append('tags', JSON.stringify(tagsArray));
      if (formData.service_type) {
        formDataToSend.append('service_type', formData.service_type);
      }
      if (formData.website) {
        formDataToSend.append('website', formData.website);
      }
      if (formData.description) {
        formDataToSend.append('description', formData.description);
      }
      if (formData.service_type !== 'CLIENT_SIDE' && formData.venue && formData.venue.length > 0) {
        formData.venue.forEach((id) => formDataToSend.append('venue', Number(id)));
      }
      formDataToSend.append('is_active', formData.is_active);

      // Add file fields (photos and logo) - only if new files are selected
      if (formData.photos && formData.photos.length > 0) {
        formData.photos.forEach((photo) => {
          if (photo instanceof File) {
            formDataToSend.append('photos', photo); // Use 'photos' (plural) for API
          }
        });
      }
      if (formData.logo && formData.logo instanceof File) {
        formDataToSend.append('logo', formData.logo);
      }

      // Add quick_info fields
      if (formData.quick_info) {
        if (formData.quick_info.starting_price_from) {
          formDataToSend.append('starting_price_from', formData.quick_info.starting_price_from);
        }
        if (formData.quick_info.response_time) {
          formDataToSend.append('response_time', formData.quick_info.response_time);
        }
        if (formData.quick_info.advance_booking) {
          formDataToSend.append('advance_booking', formData.quick_info.advance_booking);
        }
        if (formData.quick_info.cancellation) {
          formDataToSend.append('cancellation', formData.quick_info.cancellation);
        }
      }

      // Make API PUT request
      const response = await axios.put(
        `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/services/${editingService.id}/`,
        formDataToSend,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      // Handle successful response
      if (response.data) {
        showAlert('Service updated successfully!', 'success');
        resetForm();
        setShowEditModal(false);
        setEditingService(null);
        await loadServices(); // Reload to update the list
      }
    } catch (error) {
      const errorMessage = error.response?.data?.message || 
                          error.response?.data?.detail || 
                          error.message || 
                          'Failed to update service. Please try again.';
      showAlert(errorMessage, 'error');
    } finally {
      setIsUpdatingService(false);
      setIsLoadingAPI(false);
      setLoadingMessage('');
    }
  };

  const handleToggleServiceActive = async (sp) => {
    const serviceId = sp?.id;
    if (!serviceId || togglingActiveId != null) return;

    const accessToken = localStorage.getItem('access_token');
    if (!accessToken) {
      showAlert('Authorization token missing. Please log in again.', 'error');
      return;
    }

    const wasActive = parseServiceIsActive(sp.is_active);
    const nextActive = !wasActive;

    setTogglingActiveId(serviceId);
    setAdminServices((prev) =>
      prev.map((s) => (s.id === serviceId ? { ...s, is_active: nextActive } : s))
    );

    try {
      await axios.patch(
        `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/services/${serviceId}/`,
        { is_active: nextActive },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
        }
      );
    } catch (error) {
      setAdminServices((prev) =>
        prev.map((s) => (s.id === serviceId ? { ...s, is_active: wasActive } : s))
      );
      const errorMessage =
        error.response?.data?.message ||
        error.response?.data?.detail ||
        error.message ||
        'Failed to update service status.';
      showAlert(errorMessage, 'error');
    } finally {
      setTogglingActiveId(null);
    }
  };

  const handleDeleteService = async (serviceId) => {
    if (!window.confirm('Are you sure you want to delete this service?')) {
      return;
    }

    const accessToken = localStorage.getItem('access_token');
    if (!accessToken) {
      showAlert('Authorization token missing. Please log in again.', 'error');
      return;
    }

    setIsDeletingService(true);
    setIsLoadingAPI(true);
    setLoadingMessage('Deleting service...');

    try {
      await axios.delete(
        `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/services/${serviceId}/`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      showAlert('Service deleted successfully!', 'success');
      await loadServices(); // Reload to update the list
    } catch (error) {
      const errorMessage = error.response?.data?.message || 
                          error.response?.data?.detail || 
                          error.message || 
                          'Failed to delete service. Please try again.';
      showAlert(errorMessage, 'error');
    } finally {
      setIsDeletingService(false);
      setIsLoadingAPI(false);
      setLoadingMessage('');
    }
  };

  // Server-side pagination: adminServices is the current page only

  return (
    <>
    <div className="py-3 px-1 relative">
      {/* Global Loading Overlay */}
      {isLoadingAPI && (
        <div className="fixed inset-0 z-100 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-lg p-6 shadow-xl flex flex-col items-center gap-4 min-w-[200px]">
            <div className="relative">
              <div className="w-12 h-12 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin"></div>
            </div>
            <p className="text-gray-700 font-medium">{loadingMessage || 'Loading...'}</p>
          </div>
        </div>
      )}
      
      <div className="max-w-7xl mx-auto">
        <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              type="search"
              value={serviceSearch}
              onChange={(e) => setServiceSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  loadServices(null, { search: serviceSearch });
                }
              }}
              placeholder="Search services..."
              className="h-10 w-full rounded-lg border border-slate-300 bg-white py-0 pl-8 pr-3 text-base text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 sm:text-sm"
              aria-label="Search services"
            />
          </div>
          <label className="flex h-10 items-center gap-1.5 text-xs text-slate-600">
            Status
            <select
              value={serviceStatus}
              onChange={(e) => {
                const next = e.target.value;
                setServiceStatus(next);
                loadServices(null, { status: next });
              }}
              className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              aria-label="Filter services by status"
            >
              <option value="all">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <label className="flex h-10 items-center gap-1.5 text-xs text-slate-600">
            Type
            <select
              value={serviceTypeFilter}
              onChange={(e) => {
                const next = e.target.value;
                setServiceTypeFilter(next);
                loadServices(null, { serviceType: next });
              }}
              className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              aria-label="Filter services by type"
            >
              <option value="">All</option>
              {SERVICE_TYPE_OPTIONS.map((type) => (
                <option key={type} value={type}>
                  {type.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </label>
          {serviceSearch || serviceStatus !== 'all' || serviceTypeFilter || serviceOrdering ? (
            <button
              type="button"
              onClick={() => {
                setServiceSearch('');
                setServiceStatus('all');
                setServiceTypeFilter('');
                setServiceOrdering('');
                loadServices(null, { search: '', status: 'all', serviceType: '', ordering: '' });
              }}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Clear
            </button>
          ) : null}
        </div>
        <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setShowColumnChooser(true)}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FiColumns className="h-4 w-4" aria-hidden />
            Column Chooser
          </button>
          <button
            type="button"
            onClick={exportServicesExcel}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 text-sm font-semibold text-white hover:bg-emerald-800"
          >
            <FiDownload className="h-3.5 w-3.5" aria-hidden />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-green-600 px-4 text-sm font-semibold text-white shadow hover:bg-green-700"
          >
            <FiPlus className="h-4 w-4" aria-hidden />
            Add Service
          </button>
        </div>

        <div className="flex flex-col gap-2">
          {isLoadingServices ? (
            <div className="bg-white rounded-lg p-8 text-center text-gray-600">Loading services...</div>
          ) : servicesError ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-8 text-center text-rose-700">
              {servicesError}
            </div>
          ) : adminServices.length > 0 ? (
              <div className="min-w-0 max-w-full overflow-x-auto rounded-lg bg-white shadow-sm ring-1 ring-gray-200">
                <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-700">
                      {visibleColumns.map((col, index) => (
                        <th
                          key={col.id}
                          draggable
                          onDragStart={(e) => handleHeaderDragStart(e, index)}
                          onDragOver={(e) => handleHeaderDragOver(e, index)}
                          onDragEnd={handleHeaderDragEnd}
                          className={`cursor-grab select-none px-3 py-2.5 active:cursor-grabbing ${
                            col.id === 'actions' || col.id === 'active' ? 'text-center' : ''
                          } ${col.id === 'actions' ? 'text-right' : ''} ${
                            draggedColumn === index ? 'bg-indigo-50 opacity-70' : ''
                          }`}
                          title="Drag to reorder"
                        >
                          <span
                            className={`inline-flex items-center gap-1 ${
                              col.id === 'actions' || col.id === 'active' ? 'justify-center' : ''
                            } ${col.id === 'actions' ? 'w-full justify-end' : ''}`}
                          >
                            <FiMoreVertical className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                            {col.id === 'name' ? (
                              <span className="relative inline-flex items-center gap-1" ref={nameSortRef}>
                                <span>{col.label}</span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setNameSortMenu({ top: rect.bottom + 4, left: rect.left });
                                    setNameSortOpen((open) => !open);
                                  }}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  className={`inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                                    serviceOrdering ? 'text-indigo-700' : 'text-slate-500'
                                  }`}
                                  aria-label="Sort services by name"
                                  aria-expanded={nameSortOpen}
                                  aria-haspopup="menu"
                                >
                                  <FiFilter className="h-4 w-4" aria-hidden />
                                </button>
                                {nameSortOpen
                                  ? createPortal(
                                      <span
                                        ref={nameSortMenuRef}
                                        className="fixed z-[80] min-w-[7.5rem] rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                                        style={{ top: nameSortMenu.top, left: nameSortMenu.left }}
                                        role="menu"
                                        aria-label="Name sort"
                                      >
                                        {[
                                          { id: 'name', label: 'A to Z' },
                                          { id: '-name', label: 'Z to A' },
                                        ].map((opt) => (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={serviceOrdering === opt.id}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setServiceOrdering(opt.id);
                                              setNameSortOpen(false);
                                              loadServices(null, { ordering: opt.id });
                                            }}
                                            className={`flex w-full rounded px-2 py-1.5 text-left text-xs font-medium normal-case tracking-normal ${
                                              serviceOrdering === opt.id
                                                ? 'bg-indigo-50 text-indigo-700'
                                                : 'text-slate-700 hover:bg-slate-50'
                                            }`}
                                          >
                                            {opt.label}
                                          </button>
                                        ))}
                                      </span>,
                                      document.body
                                    )
                                  : null}
                              </span>
                            ) : (
                              <span>{col.label}</span>
                            )}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {adminServices.map((sp) => {
                      const tags = serviceTags(sp);
                      const isActive = parseServiceIsActive(sp.is_active);
                      const isToggling = togglingActiveId === sp.id;
                      const photoUrls = servicePhotoUrls(sp);
                      const cellMap = {
                        photo: (
                          <ServicePhotoCarousel
                            urls={photoUrls}
                            name={sp.name || 'Service'}
                            onOpen={(startIndex) =>
                              setPhotoLightbox({
                                urls: photoUrls,
                                name: sp.name || 'Service',
                                startIndex,
                              })
                            }
                          />
                        ),
                        name: (
                          <span className="line-clamp-2 font-semibold text-gray-900">{sp.name}</span>
                        ),
                        locality_type: (
                          <span className="uppercase tracking-wide text-gray-700">
                            {serviceLocalityType(sp)}
                          </span>
                        ),
                        venues: (
                          <span className="line-clamp-2 text-gray-700" title={serviceVenueLabels(sp, venueLookup)}>
                            {serviceVenueLabels(sp, venueLookup)}
                          </span>
                        ),
                        location: (
                          <div className="flex max-w-[200px] items-start gap-1">
                            <FiMapPin className="mt-0.5 h-3 w-3 shrink-0 text-gray-500" aria-hidden />
                            <span className="line-clamp-2">{serviceLocation(sp)}</span>
                          </div>
                        ),
                        contact: (
                          <div className="flex items-center gap-1">
                            <FiPhone className="h-3 w-3 shrink-0 text-gray-500" aria-hidden />
                            <span>{sp.contact || 'N/A'}</span>
                          </div>
                        ),
                        website:
                          sp.website && String(sp.website).trim() !== '' ? (
                            <a
                              href={sp.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 font-medium text-blue-600 hover:text-blue-800"
                              title={sp.website}
                            >
                              <FiGlobe className="h-3 w-3 shrink-0" aria-hidden />
                              Link
                            </a>
                          ) : (
                            <span className="text-gray-400">—</span>
                          ),
                        tags: (
                          <div className="flex items-start gap-1">
                            <FiBriefcase className="mt-0.5 h-3 w-3 shrink-0 text-gray-500" aria-hidden />
                            <div className="flex flex-wrap gap-0.5">
                              {tags.length > 0 ? (
                                tags.slice(0, 3).map((s, idx) => (
                                  <span
                                    key={idx}
                                    className="rounded-full bg-gray-50 px-1 py-0.5 text-[9px] text-gray-700 ring-1 ring-gray-200"
                                  >
                                    {s}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[10px] italic text-gray-400">No tags</span>
                              )}
                            </div>
                          </div>
                        ),
                        active: (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isActive}
                            aria-label={`${isActive ? 'Deactivate' : 'Activate'} ${sp.name}`}
                            disabled={isToggling || isDeletingService}
                            onClick={() => handleToggleServiceActive(sp)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                              isActive ? 'bg-green-500' : 'bg-gray-300'
                            }`}
                          >
                            <span
                              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                                isActive ? 'translate-x-5' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                        ),
                        actions: (
                          <div className="inline-flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleEditService(sp)}
                              className="rounded p-1 text-gray-600 transition-colors hover:bg-blue-50 hover:text-blue-600"
                              title="Edit Service"
                              aria-label={`Edit ${sp.name}`}
                            >
                              <FiEdit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteService(sp.id)}
                              disabled={isDeletingService}
                              className={`rounded p-1 text-gray-600 transition-colors hover:bg-red-50 hover:text-red-600 ${
                                isDeletingService ? 'cursor-not-allowed opacity-50' : ''
                              }`}
                              title={isDeletingService ? 'Deleting...' : 'Delete Service'}
                              aria-label={`Delete ${sp.name}`}
                            >
                              <FiTrash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ),
                      };

                      return (
                        <tr key={sp.id} className="transition-colors hover:bg-gray-50/80">
                          {visibleColumns.map((col) => (
                            <td
                              key={col.id}
                              className={`px-3 py-2 align-middle ${
                                col.id === 'active' ? 'text-center' : ''
                              } ${col.id === 'actions' ? 'text-right' : ''}`}
                            >
                              {cellMap[col.id]}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-lg bg-white p-8 text-center text-gray-600">
                {serviceSearch || serviceStatus !== 'all' || serviceTypeFilter
                  ? 'No matching services. Try a different search or filter.'
                  : 'No services found.'}
              </div>
            )}
        </div>
        {adminServices.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-4">
            <div className="text-sm text-gray-600">
              Showing{' '}
              <span className="font-semibold">
                {(servicesPagination.current_page - 1) * ITEMS_PER_PAGE + 1}-
                {(servicesPagination.current_page - 1) * ITEMS_PER_PAGE + adminServices.length}
              </span>{' '}
              of <span className="font-semibold">{servicesPagination.count}</span> services
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => loadServices(servicesPagination.previous)}
                disabled={!servicesPagination.previous}
                className={`px-4 py-2 rounded-lg border text-sm font-semibold transition-colors ${
                  !servicesPagination.previous
                    ? 'border-gray-200 text-gray-400 cursor-not-allowed'
                    : 'border-gray-300 text-gray-700 hover:bg-gray-50'
                }`}
              >
                Previous
              </button>
              <span className="text-sm font-semibold text-gray-700">
                Page {servicesPagination.current_page} of {servicesPagination.total_pages}
              </span>
              <button
                onClick={() => loadServices(servicesPagination.next)}
                disabled={!servicesPagination.next}
                className={`px-4 py-2 rounded-lg border text-sm font-semibold transition-colors ${
                  !servicesPagination.next
                    ? 'border-gray-200 text-gray-400 cursor-not-allowed'
                    : 'border-gray-300 text-gray-700 hover:bg-gray-50'
                }`}
              >
                Next
              </button>
            </div>
          </div>
        )}

        {/* Edit Service Modal */}
        {showEditModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-4">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => { setShowEditModal(false); resetForm(); setEditingService(null); setIsLoadingServiceDetails(false); }} />
            <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl">
              <div className="flex justify-between items-center p-6 border-b border-gray-200">
                <h2 className="text-xl font-semibold text-gray-900">Edit Service</h2>
                <button
                  onClick={() => { setShowEditModal(false); resetForm(); setEditingService(null); setIsLoadingServiceDetails(false); }}
                  className="text-gray-400 hover:text-gray-600 transition-colors duration-200"
                >
                  <FiX className="h-6 w-6" />
                </button>
              </div>
              
              {isLoadingServiceDetails ? (
                <div className="p-12 text-center">
                  <div className="text-gray-600 text-lg">Loading service details...</div>
                </div>
              ) : (
                <>
              <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Service Name *</label>
                    <input
                      type="text"
                      value={formData.name}
                      onChange={(e) => setFormData({...formData, name: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="Enter service name"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Contact Number *</label>
                    <input
                      type="tel"
                      value={formData.contact}
                      onChange={(e) => setFormData({...formData, contact: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="+91 98765 43210"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({...formData, email: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="example@email.com"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Address *</label>
                    <input
                      type="text"
                      value={formData.address}
                      onChange={(e) => setFormData({...formData, address: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="Street address"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">City *</label>
                    <input
                      type="text"
                      value={formData.city}
                      onChange={(e) => setFormData({...formData, city: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="City, State"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Service Type</label>
                    <select
                      value={formData.service_type}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        setFormData({
                          ...formData,
                          service_type: nextType,
                          venue: nextType === 'CLIENT_SIDE' ? [] : formData.venue,
                        });
                      }}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    >
                      <option value="">Select Service Type</option>
                      {SERVICE_TYPE_OPTIONS.map((type) => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                  </div>

                  {formData.service_type !== 'CLIENT_SIDE' && (
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Venues (optional, select multiple)</label>
                    {isLoadingLocations ? (
                      <p className="text-sm text-gray-500 py-2">Loading venues...</p>
                    ) : (
                      <div className="border border-gray-300 rounded-lg p-3 max-h-48 overflow-y-auto bg-gray-50">
                        {locations.length === 0 ? (
                          <p className="text-sm text-gray-500">No venues available</p>
                        ) : (
                          <div className="space-y-2">
                            {locations.map((loc) => {
                              const venueId = Number(loc.id);
                              const checked = formData.venue.includes(venueId);
                              return (
                                <label
                                  key={loc.id}
                                  className={`flex items-center gap-3 px-3 py-2 rounded-md cursor-pointer hover:bg-gray-100 ${checked ? 'bg-blue-50' : ''}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked
                                        ? formData.venue.filter((id) => id !== venueId)
                                        : [...formData.venue, venueId];
                                      setFormData({ ...formData, venue: next });
                                    }}
                                    className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                  />
                                  <span className="text-sm text-gray-800">
                                    {loc.name || loc.location?.locality || 'Venue'}{loc.location?.locality ? ` (${loc.location.locality})` : ''}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    {formData.venue.length > 0 && (
                      <p className="text-xs text-gray-600 mt-1">{formData.venue.length} venue(s) selected</p>
                    )}
                  </div>
                  )}
                  
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Photos (Multiple)</label>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={isCompressingPhotos}
                      onChange={handlePhotoChange}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      {isCompressingPhotos ? (
                        <span className="inline-flex items-center gap-1.5 text-indigo-700">
                          <FiLoader className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                          Compressing photos…
                        </span>
                      ) : (
                        'Photos are compressed before upload. Existing photos stay below.'
                      )}
                    </p>
                    {formData.photos.length > 0 && (
                      <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {formData.photos.map((photo, index) => {
                          const previewUrl = photo instanceof File 
                            ? URL.createObjectURL(photo) 
                            : photo;
                          return (
                            <div key={index} className="relative group">
                              <img
                                src={previewUrl}
                                alt={`Photo ${index + 1}`}
                                className="w-full h-32 object-cover rounded-lg border border-gray-300"
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleRemovePhoto(index)}
                                disabled={isCompressingPhotos}
                                className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-50"
                                title="Remove photo"
                              >
                                <FiX className="w-3 h-3" />
                              </button>
                              {photo instanceof File && (
                                <p className="text-xs text-gray-500 mt-1 truncate" title={photo.name}>
                                  {photo.name}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Logo</label>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isCompressingLogo}
                      onChange={handleLogoChange}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    {isCompressingLogo ? (
                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-indigo-700">
                        <FiLoader className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                        Compressing logo…
                      </p>
                    ) : null}
                    {getLogoPreview && (
                      <div className="mt-2">
                        <img
                          src={getLogoPreview}
                          alt="Logo preview"
                          className="w-32 h-32 object-contain rounded-lg border border-gray-300 bg-gray-50"
                          onError={(e) => {
                            e.target.style.display = 'none';
                          }}
                        />
                        {formData.logo instanceof File && (
                          <p className="text-xs text-gray-500 mt-1">Selected: {formData.logo.name}</p>
                        )}
                      </div>
                    )}
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Website URL</label>
                    <input
                      type="url"
                      value={formData.website}
                      onChange={(e) => setFormData({...formData, website: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="https://example.com"
                    />
                  </div>
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                  <textarea
                    value={formData.description}
                    onChange={(e) => setFormData({...formData, description: e.target.value})}
                    rows="4"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="Enter service description"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Services/Tags *</label>
                  <input
                    type="text"
                    value={formData.services}
                    onChange={(e) => setFormData({...formData, services: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="Home Care, Nursing Care, Physiotherapy, Medical Equipment (comma separated)"
                  />
                  <p className="text-xs text-gray-500 mt-1">Separate multiple services with commas</p>
                </div>

                {editingService && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Active</label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.is_active}
                        onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                        className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-sm text-gray-700">Service is active</span>
                    </label>
                  </div>
                )}
                
                <div className="border-t pt-4">
                  <label className="block text-sm font-medium text-gray-700 mb-3">Quick Info</label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Starting Price From</label>
                      <input
                        type="text"
                        value={formData.quick_info.starting_price_from}
                        onChange={(e) => setFormData({
                          ...formData,
                          quick_info: { ...formData.quick_info, starting_price_from: e.target.value }
                        })}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        placeholder="e.g., ₹5000"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Response Time</label>
                      <input
                        type="text"
                        value={formData.quick_info.response_time}
                        onChange={(e) => setFormData({
                          ...formData,
                          quick_info: { ...formData.quick_info, response_time: e.target.value }
                        })}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        placeholder="e.g., 24 hours"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Advance Booking</label>
                      <input
                        type="text"
                        value={formData.quick_info.advance_booking}
                        onChange={(e) => setFormData({
                          ...formData,
                          quick_info: { ...formData.quick_info, advance_booking: e.target.value }
                        })}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        placeholder="e.g., 7 days"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Cancellation</label>
                      <input
                        type="text"
                        value={formData.quick_info.cancellation}
                        onChange={(e) => setFormData({
                          ...formData,
                          quick_info: { ...formData.quick_info, cancellation: e.target.value }
                        })}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        placeholder="e.g., Free cancellation"
                      />
                    </div>
                  </div>
                </div>
              </div>
              
              <div className="flex justify-end gap-3 p-6 border-t border-gray-200">
                <button
                  onClick={() => { setShowEditModal(false); resetForm(); setEditingService(null); setIsLoadingServiceDetails(false); }}
                  className="px-4 py-2 text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors duration-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleUpdateService}
                  disabled={isLoadingServiceDetails || isUpdatingService || isCompressingPhotos || isCompressingLogo}
                  className={`px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  {isUpdatingService ? 'Updating...' : isCompressingPhotos || isCompressingLogo ? 'Compressing…' : 'Update Service'}
                </button>
              </div>
              </>
              )}
            </div>
          </div>
        )}

        {/* Add Service Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-4">
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={() => { setShowAddModal(false); resetForm(); }} />
            <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl">
              <div className="flex justify-between items-center p-6 border-b border-gray-200">
                <h2 className="text-xl font-semibold text-gray-900">Add New Service</h2>
                <button
                  onClick={() => { setShowAddModal(false); resetForm(); }}
                  className="text-gray-400 hover:text-gray-600 transition-colors duration-200"
                >
                  <FiX className="h-6 w-6" />
                </button>
              </div>
              
              <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Service Name *</label>
                    <input
                      type="text"
                      value={formData.name}
                      onChange={(e) => setFormData({...formData, name: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="Enter service name"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Contact Number *</label>
                    <input
                      type="tel"
                      value={formData.contact}
                      onChange={(e) => setFormData({...formData, contact: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="+91 98765 43210"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({...formData, email: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="example@email.com"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Address *</label>
                    <input
                      type="text"
                      value={formData.address}
                      onChange={(e) => setFormData({...formData, address: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="Street address"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">City *</label>
                    <input
                      type="text"
                      value={formData.city}
                      onChange={(e) => setFormData({...formData, city: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="City, State"
                    />
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Service Type</label>
                    <select
                      value={formData.service_type}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        setFormData({
                          ...formData,
                          service_type: nextType,
                          venue: nextType === 'CLIENT_SIDE' ? [] : formData.venue,
                        });
                      }}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    >
                      <option value="">Select Service Type</option>
                      {SERVICE_TYPE_OPTIONS.map((type) => (
                        <option key={type} value={type}>{type}</option>
                      ))}
                    </select>
                  </div>

                  {formData.service_type !== 'CLIENT_SIDE' && (
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Venues (optional, select multiple)</label>
                    {isLoadingLocations ? (
                      <p className="text-sm text-gray-500 py-2">Loading venues...</p>
                    ) : (
                      <div className="border border-gray-300 rounded-lg p-3 max-h-48 overflow-y-auto bg-gray-50">
                        {locations.length === 0 ? (
                          <p className="text-sm text-gray-500">No venues available</p>
                        ) : (
                          <div className="space-y-2">
                            {locations.map((loc) => {
                              const venueId = Number(loc.id);
                              const checked = formData.venue.includes(venueId);
                              return (
                                <label
                                  key={loc.id}
                                  className={`flex items-center gap-3 px-3 py-2 rounded-md cursor-pointer hover:bg-gray-100 ${checked ? 'bg-blue-50' : ''}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const next = checked
                                        ? formData.venue.filter((id) => id !== venueId)
                                        : [...formData.venue, venueId];
                                      setFormData({ ...formData, venue: next });
                                    }}
                                    className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                  />
                                  <span className="text-sm text-gray-800">
                                    {loc.name || loc.location?.locality || 'Venue'}{loc.location?.locality ? ` (${loc.location.locality})` : ''}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    {formData.venue.length > 0 && (
                      <p className="text-xs text-gray-600 mt-1">{formData.venue.length} venue(s) selected</p>
                    )}
                  </div>
                  )}
                  
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Photos (Multiple)</label>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={isCompressingPhotos}
                      onChange={handlePhotoChange}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <p className="text-xs text-gray-500 mt-1">
                      {isCompressingPhotos ? (
                        <span className="inline-flex items-center gap-1.5 text-indigo-700">
                          <FiLoader className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                          Compressing photos…
                        </span>
                      ) : (
                        'Photos are compressed before upload. You can select multiple at once.'
                      )}
                    </p>
                    {formData.photos.length > 0 && (
                      <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {formData.photos.map((photo, index) => {
                          const previewUrl = photo instanceof File 
                            ? URL.createObjectURL(photo) 
                            : photo;
                          return (
                            <div key={index} className="relative group">
                              <img
                                src={previewUrl}
                                alt={`Photo ${index + 1}`}
                                className="w-full h-32 object-cover rounded-lg border border-gray-300"
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleRemovePhoto(index)}
                                disabled={isCompressingPhotos}
                                className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-50"
                                title="Remove photo"
                              >
                                <FiX className="w-3 h-3" />
                              </button>
                              {photo instanceof File && (
                                <p className="text-xs text-gray-500 mt-1 truncate" title={photo.name}>
                                  {photo.name}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Logo</label>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isCompressingLogo}
                      onChange={handleLogoChange}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    {isCompressingLogo ? (
                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-indigo-700">
                        <FiLoader className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                        Compressing logo…
                      </p>
                    ) : null}
                    {getLogoPreview && (
                      <div className="mt-2">
                        <img
                          src={getLogoPreview}
                          alt="Logo preview"
                          className="w-32 h-32 object-contain rounded-lg border border-gray-300 bg-gray-50"
                          onError={(e) => {
                            e.target.style.display = 'none';
                          }}
                        />
                        {formData.logo instanceof File && (
                          <p className="text-xs text-gray-500 mt-1">Selected: {formData.logo.name}</p>
                        )}
                      </div>
                    )}
                  </div>
                  
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Website URL</label>
                    <input
                      type="url"
                      value={formData.website}
                      onChange={(e) => setFormData({...formData, website: e.target.value})}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                      placeholder="https://example.com"
                    />
                  </div>
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                  <textarea
                    value={formData.description}
                    onChange={(e) => setFormData({...formData, description: e.target.value})}
                    rows="4"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="Enter service description"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Services/Tags *</label>
                  <input
                    type="text"
                    value={formData.services}
                    onChange={(e) => setFormData({...formData, services: e.target.value})}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                    placeholder="Home Care, Nursing Care, Physiotherapy, Medical Equipment (comma separated)"
                  />
                  <p className="text-xs text-gray-500 mt-1">Separate multiple services with commas</p>
                </div>

                {editingService && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">Active</label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formData.is_active}
                        onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                        className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-sm text-gray-700">Service is active</span>
                    </label>
                  </div>
                )}
                
                <div className="border-t pt-4">
                  <label className="block text-sm font-medium text-gray-700 mb-3">Quick Info</label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Starting Price From</label>
                      <input
                        type="text"
                        value={formData.quick_info.starting_price_from}
                        onChange={(e) => setFormData({
                          ...formData,
                          quick_info: { ...formData.quick_info, starting_price_from: e.target.value }
                        })}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        placeholder="e.g., ₹5000"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Response Time</label>
                      <input
                        type="text"
                        value={formData.quick_info.response_time}
                        onChange={(e) => setFormData({
                          ...formData,
                          quick_info: { ...formData.quick_info, response_time: e.target.value }
                        })}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        placeholder="e.g., 24 hours"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Advance Booking</label>
                      <input
                        type="text"
                        value={formData.quick_info.advance_booking}
                        onChange={(e) => setFormData({
                          ...formData,
                          quick_info: { ...formData.quick_info, advance_booking: e.target.value }
                        })}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        placeholder="e.g., 7 days"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">Cancellation</label>
                      <input
                        type="text"
                        value={formData.quick_info.cancellation}
                        onChange={(e) => setFormData({
                          ...formData,
                          quick_info: { ...formData.quick_info, cancellation: e.target.value }
                        })}
                        className="w-full px-3 py-2 border border-gray-300 rounded-lg text-black focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                        placeholder="e.g., Free cancellation"
                      />
                    </div>
                  </div>
                </div>
              </div>
              
              <div className="flex justify-end gap-3 p-6 border-t border-gray-200">
                <button
                  onClick={() => { setShowAddModal(false); resetForm(); }}
                  className="px-4 py-2 text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors duration-200"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddService}
                  disabled={isAddingService || isCompressingPhotos || isCompressingLogo}
                  className={`px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  {isAddingService ? 'Adding...' : isCompressingPhotos || isCompressingLogo ? 'Compressing…' : 'Add Service'}
                </button>
              </div>
            </div>
        </div>
        )}
    </div>
  </div>
  {showColumnChooser ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="service-column-chooser-title"
        className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-lg bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 id="service-column-chooser-title" className="text-base font-semibold text-slate-900">
            Column Chooser
          </h2>
          <button
            type="button"
            onClick={() => setShowColumnChooser(false)}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <FiX className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2">
          <p className="px-2 py-1 text-[11px] text-slate-500">
            Toggle columns. Drag table headers to reorder.
          </p>
          {SERVICE_COLUMNS.map((col) => (
            <label
              key={col.id}
              className="flex items-center gap-3 rounded-md px-2 py-2 text-sm text-slate-800 hover:bg-slate-50"
            >
              <input
                type="checkbox"
                checked={columnVisibility[col.id] !== false}
                disabled={col.locked}
                onChange={() =>
                  setColumnVisibility((prev) => ({
                    ...prev,
                    [col.id]: prev[col.id] === false,
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>
                {col.label}
                {col.locked ? <span className="ml-1 text-[10px] text-slate-400">(required)</span> : null}
              </span>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button
            type="button"
            onClick={() => {
              setColumnVisibility({ ...DEFAULT_SERVICE_COL_VIS });
              setColumnOrder([...DEFAULT_SERVICE_COL_ORDER]);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => setShowColumnChooser(false)}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  ) : null}
  {photoLightbox?.urls?.length ? (
    <ServicePhotoLightbox
      urls={photoLightbox.urls}
      name={photoLightbox.name}
      startIndex={photoLightbox.startIndex || 0}
      onClose={() => setPhotoLightbox(null)}
    />
  ) : null}
  <AlertModal open={alertState.open} type={alertState.type} message={alertState.message} onClose={closeAlert} />
  </>
);
};

export default ServiceDashboard;
