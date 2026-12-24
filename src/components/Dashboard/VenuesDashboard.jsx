import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { FaMapMarkerAlt, FaParking, FaMotorcycle, FaCarAlt, FaPlus, FaEdit, FaTrash, FaBed, FaBuilding } from 'react-icons/fa';
import { FiChevronDown, FiChevronUp, FiColumns, FiDownload, FiEdit2, FiEye, FiEyeOff, FiMoreVertical, FiPlus, FiRefreshCw, FiSearch, FiTrash2, FiX } from 'react-icons/fi';
import { TiTick, TiTimes } from 'react-icons/ti';
import { IoIosPerson, IoIosPeople } from 'react-icons/io';
import { IoClose } from 'react-icons/io5';
import { MdTableRestaurant } from 'react-icons/md';
import { MdTableBar } from 'react-icons/md';
import * as XLSX from 'xlsx';
import classroomTable from '../../assets/class.svg';
import { hasOwnerPrivileges } from '../../utils/authRoles';
import rectTable from '../../assets/6-table.svg';
import roundTable from '../../assets/circular.svg';
import theaterTable from '../../assets/theater.svg';
import dining from '../../assets/dining.svg';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { setVenues as setVenuesRedux, setLoading, setError } from '../../store/slices/venuesSlice.js';
import AlertModal from '../AlertModal';
import { compressFileForUpload } from '../../utils/compressUploadFiles';
import { btnGhost, btnPrimary, btnSecondary, fieldClass, tableHeadClass, tableWrapClass } from '../../utils/ui';
import PageHeader from '../wix-ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../wix-ui/PageState';

const VENUE_COLUMNS = [
  { id: 'venue', label: 'Venue', locked: true },
  { id: 'type', label: 'Type' },
  { id: 'locality', label: 'Locality' },
  { id: 'capacity', label: 'Capacity' },
  { id: 'occupancy', label: 'Occupancy' },
  { id: 'facilities', label: 'Facilities' },
  { id: 'status', label: 'Status' },
  { id: 'actions', label: 'Actions', locked: true },
];

const DEFAULT_VISIBLE_COLS = Object.fromEntries(VENUE_COLUMNS.map((c) => [c.id, true]));
const DEFAULT_VENUE_COL_ORDER = VENUE_COLUMNS.map((c) => c.id);
const VENUE_COL_VIS_KEY = 'venuesDashboard_columnVisibility';
const VENUE_COL_ORDER_KEY = 'venuesDashboard_columnOrder';

const OCCUPANCY_TYPES = [
  'SINGLE',
  'TWIN_SHARING',
  'TRIPLE',
  'QUADRUPLE',
  'MULTIPLE_SHARING',
];

const OCCUPANCY_ALIASES = {
  DOUBLE: 'TWIN_SHARING',
  DOUBLE_SHARING: 'TWIN_SHARING',
};

function canonicalOccupancyType(type) {
  const key = String(type || '').trim().toUpperCase();
  return OCCUPANCY_ALIASES[key] || key;
}

function occupancyLabel(type) {
  return String(type || '')
    .split('_')
    .filter(Boolean)
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ');
}

function readOccupancyTypes(raw) {
  const source = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? [raw]
      : [];
  const rows = [];
  const seen = new Set();
  source.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    Object.entries(item).forEach(([type, value]) => {
      const key = canonicalOccupancyType(type);
      if (!key || seen.has(key)) return;
      seen.add(key);
      rows.push({ type: key, value: value == null || value === '' ? '' : String(value) });
    });
  });
  return rows;
}

function occupancyPayload(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row?.type)
    .map((row) => {
      const n = Number(row.value);
      return { [canonicalOccupancyType(row.type)]: Number.isFinite(n) ? n : 0 };
    });
}

function occupancyTotal(rows) {
  return (Array.isArray(rows) ? rows : []).reduce((sum, row) => {
    const n = Number(row?.value);
    return sum + (Number.isFinite(n) ? n : 0);
  }, 0);
}

function occupancyText(venue) {
  const rows = readOccupancyTypes(venue?.occupancy_types || venue?.occupancyTypes);
  if (!rows.length) return '—';
  return rows
    .map((row) => `${occupancyLabel(row.type)} ${row.value === '' ? '—' : row.value}`)
    .join(' · ');
}

function OccupancyTypesField({ value, onChange }) {
  const rows = Array.isArray(value) ? value : [];
  const extras = rows.map((row) => row.type).filter((type) => type && !OCCUPANCY_TYPES.includes(type));
  const options = [...OCCUPANCY_TYPES, ...extras];
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 block text-sm font-medium text-gray-700">Occupancy types</legend>
      <div className="flex flex-col gap-1.5">
        {options.map((type) => {
          const row = rows.find((item) => item.type === type);
          const checked = Boolean(row);
          return (
            <div key={type} className="flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-gray-700 sm:min-h-0">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    onChange(
                      checked
                        ? rows.filter((item) => item.type !== type)
                        : [...rows, { type, value: '' }]
                    );
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                {occupancyLabel(type)}
              </label>
              {checked ? (
                <input
                  type="number"
                  min="0"
                  value={row.value}
                  onChange={(e) =>
                    onChange(rows.map((item) => (item.type === type ? { ...item, value: e.target.value } : item)))
                  }
                  className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-base text-slate-900 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 sm:text-xs"
                  aria-label={`${occupancyLabel(type)} value`}
                  placeholder="Value"
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function venueFacilitiesText(venue) {
  const floors = Number(venue.floors) || 0;
  const bike = Number(venue.bikeParking) || 0;
  const car = Number(venue.carParking) || 0;
  return `Floors ${floors} - Park 2W ${bike} - 4W ${car}`;
}

function venueTypeLabel(venue, venueTypeMap) {
  const fromMap = venue?.id != null ? venueTypeMap.get(String(venue.id)) : '';
  const raw =
    venue.location_type ||
    venue.locality_type ||
    venue.venueType ||
    venue.venue_type ||
    fromMap ||
    '';
  return String(raw || '—').replace(/_/g, ' ').toUpperCase();
}

function venueThumb(venue) {
  const list = venue.photos?.length ? venue.photos : venue.imgList || [];
  return list[0] || '';
}

function venuePagination(data, page, pageSize = 0) {
  const count = Number(data?.count) || 0;
  const results = Array.isArray(data?.results) ? data.results : [];
  const size =
    data?.next && results.length
      ? results.length
      : !data?.previous && results.length
        ? results.length
        : pageSize || results.length || 1;
  const totalPages = Number(data?.total_pages) || Math.max(1, Math.ceil(count / size) || 1);
  return {
    count,
    total_pages: totalPages,
    current_page: Number(data?.current_page) || page,
    next: data?.next || null,
    previous: data?.previous || null,
    page_size: size,
  };
}

function venueListParams(page, { search, status, locality, ordering } = {}) {
  const params = { page };
  const q = String(search || '').trim();
  if (q) params.search = q;
  if (status === 'active') params.is_active = true;
  if (status === 'inactive') params.is_active = false;
  const loc = String(locality || '').trim();
  if (loc) params.locality = loc;
  if (ordering) params.ordering = ordering;
  return params;
}

const seatingIcon = type => {
  switch(type) {
    case 'rectangular': return <img src={rectTable} alt="Rectangular table" className="h-4 w-4 inline-block align-sub" />
    case 'round': return <img src={roundTable} alt="Round table" className="h-4 w-4 inline-block align-sub" />
    case 'theater': return <img src={theaterTable} alt="Theater table" className="h-4 w-4 inline-block align-sub" />
    case 'classroom': return <img src={classroomTable} alt="Classroom table" className="h-4 w-4 inline-block align-sub" />
    case 'banquet': return <MdTableRestaurant className="w-4 h-4 text-blue-600 inline-block align-sub" />
    case 'dining': return <img src={dining} alt='Dining' className='h-4 w-4 inline-block align-sub'/>;
    case 'cocktail': return <MdTableBar className="w-4 h-4 text-gray-600 inline-block align-sub" />;
    default: return <div className="w-4 h-4 border rounded bg-gray-200 inline-block" />
  }
}

// Helper function to format amenity names (replace underscores with spaces and title case)
const formatAmenityName = (amenity) => {
  if (!amenity || typeof amenity !== 'string') return amenity;
  return amenity
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

const seatingOptions = [
  { type: 'Rectangular Table', icon: 'rectangular' },
  { type: 'Round Table', icon: 'round' },
  { type: 'Theater Style', icon: 'theater' },
  { type: 'Banquet', icon: 'banquet' },
  { type: 'Dining Style', icon: 'dining' },
  { type: 'Classroom', icon: 'classroom' },
  { type: 'Cocktail', icon: 'cocktail' },
];

const normalizeVenue = (venue) => {
  // Map seating_arrangement array of strings to objects with type and icon
  const mapSeatingType = (type) => {
    // If it's already an object with type and icon, return it as-is
    if (typeof type === 'object' && type !== null) {
      if (type.type && type.icon) {
        return type
      }
      // If it has type but no icon, extract the type string
      if (type.type) {
        type = type.type
      } else {
        // If it's an object without expected structure, try to convert to string
        type = String(type)
      }
    }
    
    // Ensure type is a string at this point
    if (typeof type !== 'string') {
      type = String(type || 'theater')
    }
    
    const seatingMap = {
      'conference': { type: 'Conference', icon: 'theater' },
      'banquet': { type: 'Banquet', icon: 'round' },
      'classroom': { type: 'Classroom', icon: 'classroom' },
      'round': { type: 'Round Table', icon: 'round' },
      'rectangular': { type: 'Rectangular Table', icon: 'rectangular' },
      'theater': { type: 'Theater Style', icon: 'theater' },
      'dining': { type: 'Dining Style', icon: 'dining' },
      'u-shape': { type: 'U-shape', icon: 'rectangular' },
      'cocktail': { type: 'Cocktail', icon: 'cocktail' },
    }
    const lowerType = type.toLowerCase().replace(/[-_\s]/g, '')
    // Handle variations
    if (lowerType.includes('banquet') || lowerType.includes('round')) return { type: type, icon: 'round' }
    if (lowerType.includes('conference') || lowerType.includes('theater')) return { type: type, icon: 'theater' }
    if (lowerType.includes('classroom')) return { type: type, icon: 'classroom' }
    if (lowerType.includes('rectangular')) return { type: type, icon: 'rectangular' }
    if (lowerType.includes('dining')) return { type: type, icon: 'dining' }
    if (lowerType.includes('ushape') || lowerType.includes('u-shape')) return { type: type, icon: 'rectangular' }
    return seatingMap[lowerType] || { type: type, icon: 'theater' }
  }

  // Helper to build photo URL
  const getPhotoUrl = (photo) => {
    if (typeof photo === 'string') {
      // If it's already a full URL, return it
      if (photo.startsWith('http://') || photo.startsWith('https://')) {
        return photo
      }
      // If it's a relative path, might need backend URL prefix
      // For now, return empty or the path as-is (backend might serve it)
      return photo || ''
    }
    if (photo && typeof photo === 'object') {
      // Try url first, then image field
      if (photo.url) {
        return photo.url.startsWith('http://') || photo.url.startsWith('https://') 
          ? photo.url 
          : photo.url
      }
      if (photo.image) {
        const img = photo.image
        // If image contains a full URL (embedded in path), extract it
        if (img.includes('http://') || img.includes('https://')) {
          const urlMatch = img.match(/https?:\/\/[^\s]+/)
          if (urlMatch) return urlMatch[0]
        }
        // If it's a full URL, return it
        if (img.startsWith('http://') || img.startsWith('https://')) {
          return img
        }
        // Otherwise, return the path as-is (backend should handle serving)
        return img
      }
    }
    return ''
  }

  return {
    ...venue,
    // Location mapping - handle new API structure with address_line1, building_name, etc.
    locality: venue.location?.locality || venue.location?.address_line1 || venue.location?.address_line_1 || venue.location?.city || venue.locality || '',
    location_type: venue.location_type || venue.location?.location_type || venue.locality_type || '',
    location: venue.location?.city || venue.location || '',
    address: venue.location?.full_address 
      || (venue.location?.building_name && venue.location?.address_line1 
        ? `${venue.location.building_name}, ${venue.location.address_line1}${venue.location.address_line2 ? ', ' + venue.location.address_line2 : ''}`
        : '')
      || venue.location?.address_line1 
      || venue.location?.address_line_1 
      || venue.address || '',
    city: venue.location?.city || venue.city || '',
    state: venue.location?.state || venue.state || '',
    postalCode: venue.location?.postal_code || venue.postalCode || venue.postal_code || '',
    buildingName: venue.location?.building_name || venue.buildingName || venue.building_name || '',
    addressLine1: venue.location?.address_line1 || venue.addressLine1 || venue.address_line1 || '',
    addressLine2: venue.location?.address_line2 || venue.addressLine2 || venue.address_line2 || '',
    
    // Parking mapping - handle both singular (car/bike) and plural (cars/bikes) keys
    parking_slots: venue.parking_slots || venue.parking || { car: 0, bike: 0, cars: 0, bikes: 0 },
    parking: venue.parking_slots || venue.parking || { car: 0, bike: 0, cars: 0, bikes: 0 },
    // Keep carParking and bikeParking for backward compatibility
    carParking: (venue.parking_slots?.car || venue.parking_slots?.cars || venue.parking?.car || venue.parking?.cars || venue.carParking || venue.car_parking || 0),
    bikeParking: (venue.parking_slots?.bike || venue.parking_slots?.bikes || venue.parking?.bike || venue.parking?.bikes || venue.bikeParking || venue.bike_parking || 0),
    
    // Permissions mapping
    externalDecorationAllowed: venue.external_decorators_allow !== undefined 
      ? venue.external_decorators_allow 
      : (venue.externalDecorationAllowed !== undefined ? venue.externalDecorationAllowed : false),
    externalCatererAllowed: venue.external_caterers_allow !== undefined 
      ? venue.external_caterers_allow 
      : (venue.externalCatererAllowed !== undefined ? venue.externalCatererAllowed : false),
    
    // Status mapping
    enabled: venue.is_active !== undefined ? venue.is_active : (venue.enabled !== undefined ? venue.enabled : true),
    
    // Seating arrangements - convert string array to object array
    seatingArrangements: venue.seating_arrangement && Array.isArray(venue.seating_arrangement)
      ? venue.seating_arrangement.map(mapSeatingType)
      : (venue.seatingArrangements || []),
    
    // Photos mapping - prioritize photos field, then photos_links, photos_data
    photos: (() => {
      // First check if photos exists and is an array
      if (venue.photos && Array.isArray(venue.photos) && venue.photos.length > 0) {
        return venue.photos.map(getPhotoUrl).filter(url => url);
      }
      // Then check photos_links
      if (venue.photos_links && Array.isArray(venue.photos_links) && venue.photos_links.length > 0) {
        return venue.photos_links.map(getPhotoUrl).filter(url => url);
      }
      // Then check photos_data
      if (venue.photos_data && Array.isArray(venue.photos_data) && venue.photos_data.length > 0) {
        return venue.photos_data.map(getPhotoUrl).filter(url => url);
      }
      // Fallback to imgList or empty array
      return venue.imgList || [];
    })(),
    imgList: (() => {
      // First check if photos exists and is an array
      if (venue.photos && Array.isArray(venue.photos) && venue.photos.length > 0) {
        return venue.photos.map(getPhotoUrl).filter(url => url);
      }
      // Then check photos_links
      if (venue.photos_links && Array.isArray(venue.photos_links) && venue.photos_links.length > 0) {
        return venue.photos_links.map(getPhotoUrl).filter(url => url);
      }
      // Then check photos_data
      if (venue.photos_data && Array.isArray(venue.photos_data) && venue.photos_data.length > 0) {
        return venue.photos_data.map(getPhotoUrl).filter(url => url);
      }
      // Fallback to imgList or empty array
      return venue.imgList || [];
    })(),
    
    // Price mapping - handle string to number conversion
    price: venue.price_per_event ? parseFloat(venue.price_per_event) : (venue.price || 0),
    
    // Capacity
    capacity: venue.capacity || 0,
    occupancy_types: Array.isArray(venue.occupancy_types) ? venue.occupancy_types : [],
    occupancyTypes: readOccupancyTypes(venue.occupancy_types),
    
    // Rooms and Floors
    rooms: venue.rooms || 0,
    floors: venue.floors || 0,
    
    // Amenities - ensure it's always an array
    amenities: Array.isArray(venue.amenities) 
      ? venue.amenities 
      : (venue.amenities && typeof venue.amenities === 'object' 
          ? Object.values(venue.amenities).filter(Boolean) 
          : []),
    
    // Keep original fields for backward compatibility
  }
}

const VenuesDashboard = () => {
  const navigate = useNavigate()
  const dispatch = useDispatch()
  const [authUser, setAuthUser] = useState(null);
  const [venues, setVenues] = useState([]);
  const [selectedSeating, setSelectedSeating] = useState([]);
  const [isLoadingVenues, setIsLoadingVenues] = useState(true);
  const [isSavingVenue, setIsSavingVenue] = useState(false);
  const [alertState, setAlertState] = useState({ open: false, type: 'info', message: '' });
  const showAlert = useCallback((message, type = 'info') => {
    setAlertState({ open: true, type, message: String(message) });
  }, []);
  const closeAlert = useCallback(() => setAlertState(prev => ({ ...prev, open: false })), []);
  const [pagination, setPagination] = useState({
    count: 0,
    total_pages: 1,
    current_page: 1,
    next: null,
    previous: null,
    page_size: 0,
  });
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showAmenitiesModal, setShowAmenitiesModal] = useState(false);
  const [selectedVenueForEdit, setSelectedVenueForEdit] = useState(null);
  const [selectedVenueForDelete, setSelectedVenueForDelete] = useState(null);
  const [selectedVenueAmenities, setSelectedVenueAmenities] = useState([]);
  const [venueFormData, setVenueFormData] = useState({
    name: '',
    description: '',
    capacity: '',
    occupancyTypes: [],
    locality: '',
    locality_type: '',
    city: '',
    state: '',
    country: 'India',
    postal_code: '',
    venueType: 'Medi care',
    address_line_1: '',
    address_line_2: '',
    buildingName: '',
    rooms: '',
    floors: '',
    carParking: '',
    bikeParking: '',
    externalDecorationAllowed: false,
    externalCatererAllowed: false,
    amenities: [],
    seatingArrangements: [],
    new_photos: [],
    halls: [],
    enabled: true
  });

  // Track object URLs for cleanup
  const [photoObjectUrls, setPhotoObjectUrls] = useState(new Map());
  const [isCompressingPhotos, setIsCompressingPhotos] = useState(false);
  // Carousel: current photo index per venue (venueId -> index)
  const [venuePhotoIndex, setVenuePhotoIndex] = useState({});
  const [showImageViewer, setShowImageViewer] = useState(false);
  const [imageViewerPhotos, setImageViewerPhotos] = useState([]);
  const [imageViewerIndex, setImageViewerIndex] = useState(0);
  const [imageViewerTitle, setImageViewerTitle] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [localityFilter, setLocalityFilter] = useState('');
  const [ordering, setOrdering] = useState('');
  const [togglingVenueId, setTogglingVenueId] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [showColumnChooser, setShowColumnChooser] = useState(false);
  const [draggedColumn, setDraggedColumn] = useState(null);
  const [visibleCols, setVisibleCols] = useState(() => {
    try {
      const saved = localStorage.getItem(VENUE_COL_VIS_KEY);
      if (saved) return { ...DEFAULT_VISIBLE_COLS, ...JSON.parse(saved) };
    } catch {
      /* ignore */
    }
    return { ...DEFAULT_VISIBLE_COLS };
  });
  const [columnOrder, setColumnOrder] = useState(() => {
    try {
      const saved = localStorage.getItem(VENUE_COL_ORDER_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length) {
          const missing = DEFAULT_VENUE_COL_ORDER.filter((id) => !parsed.includes(id));
          return [...parsed.filter((id) => DEFAULT_VENUE_COL_ORDER.includes(id)), ...missing];
        }
      }
    } catch {
      /* ignore */
    }
    return [...DEFAULT_VENUE_COL_ORDER];
  });
  const [listError, setListError] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(VENUE_COL_VIS_KEY, JSON.stringify(visibleCols));
    } catch {
      /* ignore */
    }
  }, [visibleCols]);

  useEffect(() => {
    try {
      localStorage.setItem(VENUE_COL_ORDER_KEY, JSON.stringify(columnOrder));
    } catch {
      /* ignore */
    }
  }, [columnOrder]);

  const visibleColumns = useMemo(
    () =>
      columnOrder
        .filter((id) => visibleCols[id] !== false)
        .map((id) => VENUE_COLUMNS.find((c) => c.id === id))
        .filter(Boolean),
    [columnOrder, visibleCols]
  );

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

  // Track venueType locally (not sent to API) - keyed by venue ID (as string)
  // Initialize from localStorage
  const [venueTypeMap, setVenueTypeMap] = useState(() => {
    try {
      const stored = localStorage.getItem('venueTypeMap');
      if (stored) {
        const parsed = JSON.parse(stored);
        // Ensure all keys are strings for consistency
        const map = new Map();
        Object.entries(parsed).forEach(([key, value]) => {
          map.set(String(key), value);
        });
        return map;
      }
    } catch (error) {
      console.error('Error loading venueTypeMap from localStorage:', error);
    }
    return new Map();
  });

  useEffect(() => {
    const checkAuthStatus = () => {
      try {
        const raw = localStorage.getItem('authUser');
        if (raw) {
          const parsed = JSON.parse(raw);
          setAuthUser(parsed);
        } else {
          setAuthUser(null);
        }
      } catch (error) {
        console.error('Error parsing authUser from localStorage:', error);
        setAuthUser(null);
      }
    };

    checkAuthStatus();

    const handleAuthChange = () => checkAuthStatus();
    window.addEventListener('auth-changed', handleAuthChange);
    window.addEventListener('storage', handleAuthChange);

    return () => {
      window.removeEventListener('auth-changed', handleAuthChange);
      window.removeEventListener('storage', handleAuthChange);
    };
  }, []);

  // Save venueTypeMap to localStorage whenever it changes
  useEffect(() => {
    try {
      const mapObject = Object.fromEntries(venueTypeMap);
      localStorage.setItem('venueTypeMap', JSON.stringify(mapObject));
    } catch (error) {
      console.error('Error saving venueTypeMap to localStorage:', error);
    }
  }, [venueTypeMap]);

  // Use ref and AbortController to prevent double API calls (React StrictMode in development)
  const abortControllerRef = useRef(null);
  const isFetchingRef = useRef(false);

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

    let retryTimeout = null;
    let isMounted = true;
    const MAX_RETRIES = 5; // Maximum number of retry attempts

    const fetchVenues = async (retryCount = 0, page = 1) => {
      if (!isMounted || signal.aborted) return;

      const access = localStorage.getItem("access_token");
      const userType = localStorage.getItem("user_type");

      const config = access
        ? { 
            headers: { Authorization: `Bearer ${access}` },
            signal: signal,
            params: { page },
          }
        : { signal: signal, params: { page } };
     
      try {
        setIsLoadingVenues(true);
        dispatch(setLoading(true));
        const response = await axios.get(`${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/`, config);
        
        // Extract venues from response.data.results
        const venuesData = response.data?.results || response.data || [];
        
        // Extract pagination info
        if (response.data) {
          setPagination((prev) => venuePagination(response.data, page, prev.page_size));
        }
        
        // Check if we got valid data
        const hasValidData = Array.isArray(venuesData) && venuesData.length > 0;
        
        if (hasValidData) {
          const normalizedVenues = venuesData.map(normalizeVenue);
          
          if (isMounted) {
            setVenues(normalizedVenues);
            // Store venues in Redux
            dispatch(setVenuesRedux(normalizedVenues));
            
            // Initialize selected seating for each venue
            setSelectedSeating(normalizedVenues.map(v => 
              v.seatingArrangements && v.seatingArrangements.length > 0 
                ? v.seatingArrangements[0] 
                : seatingOptions[0]
            ));
            
            // Extract unique venue types if available
            const uniqueTypes = [...new Set(normalizedVenues.map(v => v.venueType || v.venue_type).filter(Boolean))];
            if (uniqueTypes.length > 0) {
              setVenueTypes(uniqueTypes.sort());
            }
            
            setIsLoadingVenues(false);
            isFetchingRef.current = false;
            return; // Success, stop retrying
          }
        }
        
        // If we got an empty array or data length <= 0, show "No venues found" immediately
        // (No need to retry if API responded successfully but with empty data)
        if (isMounted) {
          setVenues([]);
          dispatch(setVenuesRedux([]));
          // Still update pagination info even if no venues
          if (response.data) {
            setPagination((prev) => venuePagination(response.data, page, prev.page_size));
          }
          setIsLoadingVenues(false);
          isFetchingRef.current = false;
        }
      } catch (error) {
        // Don't log or handle errors if request was aborted
        if (axios.isCancel(error) || signal.aborted) {
          return;
        }
        console.error("Error fetching venues:", error);
        if (isMounted && !signal.aborted) {
          // Retry on error, but only up to MAX_RETRIES
          if (retryCount < MAX_RETRIES) {
            retryTimeout = setTimeout(() => {
              if (isMounted && !signal.aborted) {
                fetchVenues(retryCount + 1, page);
              }
            }, 2000); // Retry after 2 seconds
          } else {
            // Max retries reached, show "No venues found"
            setVenues([]);
            dispatch(setVenuesRedux([]));
            dispatch(setError(error.message || 'Failed to fetch venues'));
            setIsLoadingVenues(false);
            isFetchingRef.current = false;
          }
        }
      }
    };
    
    fetchVenues();
    
    // Cleanup function
    return () => {
      isMounted = false;
      isFetchingRef.current = false;
      // Abort any pending requests
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      if (retryTimeout) {
        clearTimeout(retryTimeout);
      }
    };
  }, [])

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      photoObjectUrls.forEach(url => {
        URL.revokeObjectURL(url);
      });
    };
  }, [photoObjectUrls]);

  const canManageVenues = useMemo(() => hasOwnerPrivileges(authUser), [authUser]);

  const filteredVenues = venues;

  const shownColCount = useMemo(
    () => VENUE_COLUMNS.filter((c) => visibleCols[c.id] !== false).length,
    [visibleCols]
  );

  const exportVenuesExcel = useCallback(() => {
    const rows = filteredVenues.map((v) => ({
      Name: v.name || '',
      Building: v.buildingName || '',
      Type: venueTypeLabel(v, venueTypeMap),
      Locality: v.locality || '',
      Capacity: v.capacity ?? '',
      Occupancy: occupancyText(v),
      Facilities: venueFacilitiesText(v),
      Status: v.enabled === false ? 'Inactive' : 'Active',
      City: v.city || '',
      State: v.state || '',
    }));
    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Venues');
    XLSX.writeFile(book, `venues-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }, [filteredVenues, venueTypeMap]);

  // Helper function to check if a venue is Medi care (formerly Senior Care)
  const isSeniorCareVenue = (venue) => {
    if (!venue || !venue.id) return false;
    
    // Check venueType from venue object
    if (venue.venueType === 'Medi care' || venue.venue_type === 'Medi care' || 
        venue.venueType === 'Senior Care' || venue.venue_type === 'Senior Care') {
      return true;
    }
    
    // Check venueTypeMap - use string ID for consistency (all IDs stored as strings)
    const venueIdString = String(venue.id);
    const storedType = venueTypeMap.get(venueIdString);
    return storedType === 'Medi care' || storedType === 'Senior Care';
  };

  const [venueTypes, setVenueTypes] = useState([]);
  const venueImages = useMemo(
    () => [
      'https://images.unsplash.com/photo-1519167758481-83f550bb49b3?q=80&w=1600&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1484154218962-a197022b5858?q=80&w=1600&auto=format&fit=crop',
      'https://images.unsplash.com/photo-1526228076630-7f2c2c2a34f6?q=80&w=1600&auto=format&fit=crop',
    ],
    []
  );


  const handleFormInputChange = (field, value) => {
    setVenueFormData(prev => ({
      ...prev,
      [field]: value,
      ...(field === 'occupancyTypes' ? { capacity: String(occupancyTotal(value)) } : {}),
    }));
  };

  const clearVenuePhotoPreviews = useCallback(() => {
    setPhotoObjectUrls((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      return new Map();
    });
  }, []);

  const rebuildPhotoPreviewUrls = useCallback((photos) => {
    setPhotoObjectUrls((prev) => {
      prev.forEach((url) => URL.revokeObjectURL(url));
      const next = new Map();
      (photos || []).forEach((photo, index) => {
        if (photo instanceof File) {
          next.set(index, URL.createObjectURL(photo));
        }
      });
      return next;
    });
  }, []);

  const handleAddVenue = () => {
    setSelectedVenueForEdit(null); // Clear selected venue to ensure we're in "add" mode
    setVenueFormData({
      name: '',
      description: '',
      capacity: '',
      occupancyTypes: [],
      locality: '',
      locality_type: '',
      city: '',
      state: '',
      country: 'India',
      postal_code: '',
      venueType: 'Medi care',
      address_line_1: '',
      address_line_2: '',
      buildingName: '',
      rooms: '',
      floors: '',
      carParking: '',
      bikeParking: '',
      externalDecorationAllowed: false,
      externalCatererAllowed: false,
      amenities: [],
      seatingArrangements: [],
      new_photos: [],
      halls: [],
      enabled: true
    });
    clearVenuePhotoPreviews();
    setShowAddModal(true);
  };

  const handleEditVenue = async (venue) => {
    if (!venue.id) {
      showAlert('Venue ID is missing. Cannot edit this venue.', 'warning');
      return;
    }

    try {
      const access = localStorage.getItem("access_token");
      const config = access
        ? { 
            headers: { 
              Authorization: `Bearer ${access}`,
              'Content-Type': 'application/json'
            } 
          }
        : { headers: { 'Content-Type': 'application/json' } };

      // Fetch venue details from API
      const response = await axios.get(
        `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/${venue.id}/`,
        config
      );

      const venueData = response.data;
      
      // Normalize the venue data
      const normalizedVenue = normalizeVenue(venueData);
      
      setSelectedVenueForEdit(normalizedVenue);
      // Get venueType from local map if available, otherwise from normalized venue
      // Try both string and number ID formats
      const venueId = normalizedVenue.id;
      const storedVenueType = venueTypeMap.get(String(venueId)) || 
                              venueTypeMap.get(venueId) || 
                              normalizedVenue.venueType || 
                              normalizedVenue.venue_type || 
                              '';
      setVenueFormData({
        name: normalizedVenue.name || '',
        description: normalizedVenue.description || '',
        occupancyTypes: readOccupancyTypes(normalizedVenue.occupancy_types || venueData.occupancy_types),
        capacity: String(occupancyTotal(readOccupancyTypes(normalizedVenue.occupancy_types || venueData.occupancy_types))),
        locality: normalizedVenue.locality || normalizedVenue.location?.locality || '',
        locality_type: normalizedVenue.location_type || normalizedVenue.locality_type || '',
        city: normalizedVenue.city || normalizedVenue.location?.city || '',
        state: normalizedVenue.state || normalizedVenue.location?.state || '',
        country: normalizedVenue.country || normalizedVenue.location?.country || 'India',
        postal_code: normalizedVenue.postalCode || normalizedVenue.postal_code || normalizedVenue.location?.postal_code || '',
        venueType: storedVenueType || 'Medi care',
        address_line_1: normalizedVenue.addressLine1 || normalizedVenue.address_line_1 || normalizedVenue.location?.address_line1 || normalizedVenue.address || '',
        address_line_2: normalizedVenue.addressLine2 || normalizedVenue.address_line_2 || normalizedVenue.location?.address_line2 || '',
        buildingName: normalizedVenue.buildingName || normalizedVenue.location?.building_name || normalizedVenue.building_name || '',
        rooms: (normalizedVenue.rooms || 0).toString(),
        floors: (normalizedVenue.floors || 0).toString(),
        carParking: (normalizedVenue.carParking || 0).toString(),
        bikeParking: (normalizedVenue.bikeParking || 0).toString(),
        externalDecorationAllowed: normalizedVenue.externalDecorationAllowed !== undefined ? normalizedVenue.externalDecorationAllowed : (normalizedVenue.features?.externalDecorator || normalizedVenue.external_decorators_allow || false),
        externalCatererAllowed: normalizedVenue.externalCatererAllowed !== undefined ? normalizedVenue.externalCatererAllowed : (normalizedVenue.features?.externalCaterer || normalizedVenue.external_caterers_allow || false),
        amenities: normalizedVenue.amenities || [],
        seatingArrangements: normalizedVenue.seatingArrangements || [],
        new_photos: normalizedVenue.photos && normalizedVenue.photos.length > 0 ? normalizedVenue.photos : (normalizedVenue.imgList && normalizedVenue.imgList.length > 0 ? normalizedVenue.imgList : []),
        halls: (normalizedVenue.halls || []).map(h => ({
          name: h.name || '',
          capacity: (h.capacity ?? '').toString()
        })),
        enabled: normalizedVenue.enabled !== undefined ? normalizedVenue.enabled : (normalizedVenue.status === 'Active')
      });
      setShowEditModal(true);
    } catch (error) {
      let errorMessage = 'Failed to fetch venue details';
      if (error.response?.data) {
        if (error.response.data.detail) {
          errorMessage = error.response.data.detail;
        } else if (error.response.data.message) {
          errorMessage = error.response.data.message;
        } else if (typeof error.response.data === 'string') {
          errorMessage = error.response.data;
        }
      } else if (error.message) {
        errorMessage = error.message;
      }
      
      showAlert(`Error: ${errorMessage}`, 'error');
    }
  };

  const handleDeleteVenue = (venue) => {
    setSelectedVenueForDelete(venue);
    setShowDeleteModal(true);
  };

  const confirmDeleteVenue = async () => {
    if (!selectedVenueForDelete || !selectedVenueForDelete.id) {
      showAlert('Venue ID is missing. Cannot delete this venue.', 'warning');
      return;
    }

    const access = localStorage.getItem("access_token");
    const config = access
      ? { 
          headers: { 
            Authorization: `Bearer ${access}`,
            'Content-Type': 'application/json'
          } 
        }
      : { headers: { 'Content-Type': 'application/json' } };

    try {
      // Make DELETE API call
      await axios.delete(
        `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/${selectedVenueForDelete.id}/`,
        config
      );

      // Remove venueType from localStorage map if it exists
      if (selectedVenueForDelete.id) {
        const venueIdString = String(selectedVenueForDelete.id);
        setVenueTypeMap(prev => {
          const newMap = new Map(prev);
          newMap.delete(venueIdString);
          return newMap;
        });
      }

      // Update venues list
      const updatedVenues = venues.filter(v => v.id !== selectedVenueForDelete.id);
      setVenues(updatedVenues);
      // Update Redux store
      dispatch(setVenuesRedux(updatedVenues));
      
      // Update selected seating
      setSelectedSeating(prev => prev.filter((_, i) => venues.findIndex(v => v.id !== selectedVenueForDelete.id) !== i));
      
      // Close modal and clear selection
      setShowDeleteModal(false);
      setSelectedVenueForDelete(null);
      
      showAlert('Venue deleted successfully!', 'success');
    } catch (error) {
      let errorMessage = 'Failed to delete venue';
      if (error.response?.data) {
        if (error.response.data.detail) {
          errorMessage = error.response.data.detail;
        } else if (error.response.data.message) {
          errorMessage = error.response.data.message;
        } else if (typeof error.response.data === 'string') {
          errorMessage = error.response.data;
        } else if (error.response.data.error) {
          errorMessage = error.response.data.error;
        }
      } else if (error.message) {
        errorMessage = error.message;
      }
      
      showAlert(`Error: ${errorMessage}`, 'error');
    }
  };

  // Helper function to convert seating arrangement type to API format
  const convertSeatingTypeToAPI = (type) => {
    if (typeof type === 'string') {
      let converted = type.toLowerCase().trim();
      
      // Map common variations to API format
      const typeMap = {
        'round table': 'round_table',
        'rectangular table': 'rectangular_table',
        'theater style': 'theater',
        'theater': 'theater',
        'classroom style': 'classroom',
        'classroom': 'classroom',
        'dining style': 'dining',
        'dining': 'dining',
        'banquet': 'banquet',
        'cocktail': 'cocktail'
      };
      
      // Check if we have a direct mapping
      if (typeMap[converted]) {
        return typeMap[converted];
      }
      
      // Otherwise, convert to snake_case
      return converted
        .replace(/\s+/g, '_')
        .replace(/_style/gi, '')
        .trim();
    }
    return type;
  };

  // Helper function to convert amenities to API format (lowercase with underscores)
  const convertAmenitiesToAPI = (amenities) => {
    return amenities.map(amenity => {
      if (typeof amenity === 'string') {
        return amenity.toLowerCase().replace(/\s+/g, '_');
      }
      return amenity;
    });
  };

  const saveVenue = async () => {
    if (!venueFormData.name) {
      showAlert('Please fill in the venue name.', 'warning')
      return
    }

    const occupancyRows = Array.isArray(venueFormData.occupancyTypes) ? venueFormData.occupancyTypes : [];
    if (occupancyRows.some((row) => row?.type && (row.value === '' || !Number.isFinite(Number(row.value)) || Number(row.value) < 0))) {
      showAlert('Enter a value of 0 or more for each selected occupancy type.', 'warning')
      return
    }
    if (!occupancyRows.length || occupancyTotal(occupancyRows) <= 0) {
      showAlert('Select occupancy types and enter counts. Capacity is the total of those counts.', 'warning')
      return
    }

    // Validate required location fields - all location fields are mandatory
    if (!venueFormData.buildingName?.trim() || 
        !venueFormData.address_line_1?.trim() || 
        !venueFormData.address_line_2?.trim() || 
        !venueFormData.locality?.trim() || 
        !venueFormData.locality_type ||
        !venueFormData.city?.trim() || 
        !venueFormData.state?.trim() || 
        !venueFormData.postal_code?.trim()) {
      showAlert('Please fill in all location fields: Building Name, Address Line 1, Address Line 2, Locality, Locality Type, City, State, and Postal Code', 'warning')
      return
    }

    if (isSavingVenue) {
      return;
    }

    setIsSavingVenue(true);
    const access = localStorage.getItem("access_token");
    
    try {
      const amenities = (Array.isArray(venueFormData.amenities) && venueFormData.amenities.length > 0)
        ? convertAmenitiesToAPI(venueFormData.amenities)
        : (selectedVenueForEdit?.amenities ? convertAmenitiesToAPI(Array.isArray(selectedVenueForEdit.amenities) ? selectedVenueForEdit.amenities : []) : []);

      const capacityValue = occupancyTotal(venueFormData.occupancyTypes);

      // Separate File objects from URL strings in photos
      const photoFiles = venueFormData.new_photos.filter(photo => photo instanceof File);

      // Create FormData for multipart/form-data
      const formData = new FormData();

      // Add all text/number fields to FormData
      formData.append('name', venueFormData.name);
      formData.append('description', venueFormData.description || `A beautiful venue for ${venueFormData.venueType || 'events'}`);
      formData.append('capacity', capacityValue);
      formData.append('floors', venueFormData.floors === '' ? 0 : (isNaN(parseInt(venueFormData.floors)) ? 0 : parseInt(venueFormData.floors)));
      formData.append('is_active', venueFormData.enabled !== false);

      // Append location fields at root level (not nested under location object)
      formData.append('building_name', (venueFormData.buildingName || '').trim());
      formData.append('address_line1', (venueFormData.address_line_1 || venueFormData.address || '').trim());
      formData.append('address_line2', (venueFormData.address_line_2 || '').trim());
      formData.append('locality', (venueFormData.locality || '').trim());
      formData.append('location_type', venueFormData.locality_type);
      formData.append('city', (venueFormData.city || '').trim());
      formData.append('state', (venueFormData.state || '').trim());
      formData.append('postal_code', (venueFormData.postal_code || '').trim());

      // Add nested objects - send as individual fields with dot notation for better backend compatibility
      formData.append('parking_slots', JSON.stringify({
        car: parseInt(venueFormData.carParking) || 0,
        bike: parseInt(venueFormData.bikeParking) || 0
      }));

      // Add arrays as JSON strings
      formData.append('amenities', JSON.stringify(amenities));
      formData.append('occupancy_types', JSON.stringify(occupancyPayload(venueFormData.occupancyTypes)));

      // Add photo files to FormData
      photoFiles.forEach((photoFile, index) => {
        formData.append('photos', photoFile);
      });

      // Configure headers - let axios set Content-Type automatically for FormData (multipart/form-data)
      const config = access
        ? { 
            headers: { 
              Authorization: `Bearer ${access}`
              // Don't set Content-Type - let axios set it automatically with boundary for FormData
            } 
          }
        : { headers: {} };

      // Make API call - PATCH for update, POST for create
      let response;
      if (selectedVenueForEdit?.id) {
        // Update existing venue using PATCH
        response = await axios.patch(
          `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/${selectedVenueForEdit.id}/`,
          formData,
          config
        );
      } else {
        // Create new venue using POST
        response = await axios.post(
          `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/`,
          formData,
          config
        );
      }
      
      if (response.data) {
        // Save venueType to local map before refreshing
        // Use string IDs for consistency with localStorage
        if (venueFormData.venueType && selectedVenueForEdit?.id) {
          const venueId = String(selectedVenueForEdit.id);
          setVenueTypeMap(prev => {
            const newMap = new Map(prev);
            newMap.set(venueId, venueFormData.venueType);
            return newMap;
          });
        } else if (venueFormData.venueType && response.data.id) {
          // For new venues, save the venueType using the response ID
          const venueId = String(response.data.id);
          setVenueTypeMap(prev => {
            const newMap = new Map(prev);
            newMap.set(venueId, venueFormData.venueType);
            return newMap;
          });
        }
        
        // Refresh venues list to get updated data with current page
        // Use a separate config for GET request (doesn't need FormData headers)
        const getConfig = access
          ? {
              headers: { Authorization: `Bearer ${access}` },
              params: venueListParams(pagination.current_page || 1, {
                search: searchQuery,
                status: statusFilter,
                locality: localityFilter,
                ordering,
              }),
            }
          : {
              params: venueListParams(pagination.current_page || 1, {
                search: searchQuery,
                status: statusFilter,
                locality: localityFilter,
                ordering,
              }),
            };
        const venuesResponse = await axios.get(`${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/`, getConfig);
        const venuesData = venuesResponse.data?.results || venuesResponse.data || [];
        
        // Update pagination info
        if (venuesResponse.data) {
          setPagination((prev) =>
            venuePagination(
              venuesResponse.data,
              pagination.current_page || 1,
              prev.page_size
            )
          );
        }
        
        const normalizedVenues = venuesData.map(normalizeVenue);
        setVenues(normalizedVenues);
        // Update Redux store with refreshed venues
        dispatch(setVenuesRedux(normalizedVenues));
        
        // Update selected seating
        setSelectedSeating(normalizedVenues.map(v => 
          v.seatingArrangements && v.seatingArrangements.length > 0 
            ? v.seatingArrangements[0] 
            : seatingOptions[0]
        ));
        
        showAlert(selectedVenueForEdit ? 'Venue updated successfully!' : 'Venue created successfully!', 'success');
      }

      setShowAddModal(false);
      setShowEditModal(false);
      setSelectedVenueForEdit(null);
      clearVenuePhotoPreviews();
    } catch (error) {
      let errorMessage = 'Failed to save venue';
      if (error.response?.data) {
        if (error.response.data.detail) {
          errorMessage = error.response.data.detail;
        } else if (error.response.data.message) {
          errorMessage = error.response.data.message;
        } else if (typeof error.response.data === 'string') {
          errorMessage = error.response.data;
        } else if (error.response.data.error) {
          errorMessage = error.response.data.error;
        }
      } else if (error.message) {
        errorMessage = error.message;
      }
      
      showAlert(`Error: ${errorMessage}`, 'error');
    } finally {
      setIsSavingVenue(false);
    }
  }

  // Halls management
  const addHall = () => {
    setVenueFormData(prev => ({
      ...prev,
      halls: [...(prev.halls || []), { name: '', capacity: '' }]
    }));
  };

  const updateHallField = (index, field, value) => {
    setVenueFormData(prev => ({
      ...prev,
      halls: prev.halls.map((h, i) => i === index ? { ...h, [field]: value } : h)
    }));
  };

  const removeHall = (index) => {
    setVenueFormData(prev => ({
      ...prev,
      halls: prev.halls.filter((_, i) => i !== index)
    }));
  };

  // Photo management — compress images when added; compressed files are sent on save
  const handlePhotoFileChange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    e.target.value = '';

    setIsCompressingPhotos(true);
    try {
      const compressedFiles = [];
      for (const raw of files) {
        try {
          const result = await compressFileForUpload(raw, { maxDimension: 1920 });
          compressedFiles.push(result.file);
        } catch {
          compressedFiles.push(raw);
        }
      }

      setVenueFormData((prev) => {
        const nextPhotos = [...prev.new_photos, ...compressedFiles];
        const startIndex = prev.new_photos.length;
        setPhotoObjectUrls((old) => {
          const next = new Map(old);
          compressedFiles.forEach((file, i) => {
            if (file instanceof File) {
              next.set(startIndex + i, URL.createObjectURL(file));
            }
          });
          return next;
        });
        return { ...prev, new_photos: nextPhotos };
      });
    } finally {
      setIsCompressingPhotos(false);
    }
  };

  const removePhotoFromVenue = (index) => {
    setVenueFormData((prev) => {
      const nextPhotos = prev.new_photos.filter((_, i) => i !== index);
      rebuildPhotoPreviewUrls(nextPhotos);
      return { ...prev, new_photos: nextPhotos };
    });
  };

  const getPhotoPreviewUrl = (photo, index) => {
    if (photo instanceof File) {
      return photoObjectUrls.get(index) || '';
    }
    return photo || '';
  };

  // Open amenities modal
  const openAmenitiesModal = (amenities) => {
    setSelectedVenueAmenities(amenities || []);
    setShowAmenitiesModal(true);
  };

  const openImageViewer = (photos, startIndex = 0, title = 'Venue') => {
    const validPhotos = Array.isArray(photos) ? photos.filter(Boolean) : [];
    if (validPhotos.length === 0) return;
    setImageViewerPhotos(validPhotos);
    setImageViewerIndex(Math.min(Math.max(startIndex, 0), validPhotos.length - 1));
    setImageViewerTitle(title || 'Venue');
    setShowImageViewer(true);
  };

  const closeImageViewer = () => {
    setShowImageViewer(false);
    setImageViewerPhotos([]);
    setImageViewerIndex(0);
  };

  const showPrevImage = () => {
    setImageViewerIndex((prev) => (prev <= 0 ? imageViewerPhotos.length - 1 : prev - 1));
  };

  const showNextImage = () => {
    setImageViewerIndex((prev) => (prev >= imageViewerPhotos.length - 1 ? 0 : prev + 1));
  };

  useEffect(() => {
    if (!showImageViewer) return;

    const handleImageViewerKeys = (event) => {
      if (event.key === 'Escape') {
        setShowImageViewer(false);
        return;
      }

      if (imageViewerPhotos.length <= 1) return;
      if (event.key === 'ArrowLeft') {
        setImageViewerIndex((prev) => (prev <= 0 ? imageViewerPhotos.length - 1 : prev - 1));
      } else if (event.key === 'ArrowRight') {
        setImageViewerIndex((prev) => (prev >= imageViewerPhotos.length - 1 ? 0 : prev + 1));
      }
    };

    window.addEventListener('keydown', handleImageViewerKeys);
    return () => window.removeEventListener('keydown', handleImageViewerKeys);
  }, [showImageViewer, imageViewerPhotos.length]);

  const fetchVenuesPage = useCallback(
    (page = 1, overrides = {}) => {
      const access = localStorage.getItem('access_token');
      const params = venueListParams(page, {
        search: overrides.search ?? searchQuery,
        status: overrides.status ?? statusFilter,
        locality: overrides.locality ?? localityFilter,
        ordering: overrides.ordering ?? ordering,
      });
      const config = access
        ? { headers: { Authorization: `Bearer ${access}` }, params }
        : { params };

      setIsLoadingVenues(true);
      setListError('');
      axios
        .get(`${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/`, config)
        .then((response) => {
          const venuesData = response.data?.results || response.data || [];
          if (response.data) {
            setPagination((prev) => venuePagination(response.data, page, prev.page_size));
          }
          const normalizedVenues = venuesData.map(normalizeVenue);
          setVenues(normalizedVenues);
          dispatch(setVenuesRedux(normalizedVenues));
          setSelectedSeating(
            normalizedVenues.map((v) =>
              v.seatingArrangements && v.seatingArrangements.length > 0
                ? v.seatingArrangements[0]
                : seatingOptions[0]
            )
          );
          setIsLoadingVenues(false);
        })
        .catch((error) => {
          console.error('Error fetching venues:', error);
          setIsLoadingVenues(false);
          setListError('Could not load venues. Please try again.');
          dispatch(setError(error.message || 'Failed to fetch venues'));
        });
    },
    [dispatch, searchQuery, statusFilter, localityFilter, ordering]
  );

  const handleToggleVenueActive = async (venue) => {
    if (!venue?.id || togglingVenueId != null) return;
    const access = localStorage.getItem('access_token');
    if (!access) {
      showAlert('Authorization token missing. Please log in again.', 'error');
      return;
    }
    const wasActive = venue.enabled !== false;
    const nextActive = !wasActive;
    setTogglingVenueId(venue.id);
    setVenues((prev) =>
      prev.map((item) =>
        item.id === venue.id ? { ...item, enabled: nextActive, is_active: nextActive } : item
      )
    );
    try {
      const formData = new FormData();
      formData.append('is_active', nextActive);
      await axios.patch(
        `${import.meta.env.VITE_BASEURL_CARE}/api/catalog/venues/${venue.id}/`,
        formData,
        { headers: { Authorization: `Bearer ${access}` } }
      );
      if (statusFilter !== 'all') fetchVenuesPage(pagination.current_page || 1);
    } catch {
      setVenues((prev) =>
        prev.map((item) =>
          item.id === venue.id ? { ...item, enabled: wasActive, is_active: wasActive } : item
        )
      );
      showAlert('Could not update venue status.', 'error');
    } finally {
      setTogglingVenueId(null);
    }
  };

  const toggleSort = (field) => {
    const next = ordering === field ? `-${field}` : ordering === `-${field}` ? '' : field;
    setOrdering(next);
    fetchVenuesPage(1, { ordering: next });
  };

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage === pagination.current_page) return;
    if (newPage > pagination.current_page && !pagination.next) return;
    if (newPage < pagination.current_page && !pagination.previous) return;
    fetchVenuesPage(newPage);
  };

  const iconBtnClass =
    'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-stone-300 bg-white text-stone-700 transition-colors hover:bg-stone-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 disabled:opacity-50';

  return (
    <>
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        eyebrow="Organization"
        eyebrowClassName="text-[11px] font-bold uppercase tracking-wide text-amber-700"
        title="Venues"
        description="Clinics and care venues for your organization."
      />

      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-2">
        {canManageVenues ? (
          <button
            type="button"
            onClick={handleAddVenue}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1f2937] px-3.5 text-sm font-semibold text-white hover:bg-[#111827] focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500/40"
          >
            <FiPlus className="h-4 w-4" aria-hidden />
            Add venue
          </button>
        ) : null}
        <div className="relative min-w-0 flex-1">
          <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" aria-hidden />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                fetchVenuesPage(1, searchQuery);
              }
            }}
            placeholder="Search venues..."
            className={`${fieldClass} h-10 py-0 pl-8`}
            aria-label="Search venues"
          />
        </div>
        <label className="flex h-10 shrink-0 items-center gap-1.5 text-xs text-slate-600">
          Status
          <select
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value;
              setStatusFilter(next);
              fetchVenuesPage(1, { status: next });
            }}
            className="h-10 rounded-lg border border-stone-300 bg-white px-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            aria-label="Filter venues by status"
          >
            <option value="all">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <input
          type="search"
          value={localityFilter}
          onChange={(e) => setLocalityFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              fetchVenuesPage(1, { locality: localityFilter });
            }
          }}
          placeholder="Locality"
          className={`${fieldClass} h-10 w-full py-0 sm:w-36`}
          aria-label="Filter venues by locality"
        />
        {searchQuery || statusFilter !== 'all' || localityFilter || ordering ? (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
              setLocalityFilter('');
              setOrdering('');
              fetchVenuesPage(1, { search: '', status: 'all', locality: '', ordering: '' });
            }}
            className={btnGhost}
          >
            Clear
          </button>
        ) : null}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fetchVenuesPage(pagination.current_page || 1)}
            disabled={isLoadingVenues}
            className={iconBtnClass}
            aria-label="Refresh venues"
            title="Refresh"
          >
            <FiRefreshCw className={`h-4 w-4 ${isLoadingVenues ? 'animate-spin' : ''}`} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setShowColumnChooser(true)}
            className={iconBtnClass}
            aria-label="Column chooser"
            title="Column Chooser"
          >
            <FiColumns className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={exportVenuesExcel}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 text-sm font-semibold text-white hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
          >
            <FiDownload className="h-3.5 w-3.5" aria-hidden />
            Export Excel
          </button>
          <span className="whitespace-nowrap text-xs text-slate-500">
            {shownColCount} of {VENUE_COLUMNS.length} shown
          </span>
        </div>
      </div>

      {isLoadingVenues ? (
        <LoadingState label="Loading venues…" />
      ) : listError ? (
        <ErrorState message={listError} onRetry={() => fetchVenuesPage(pagination.current_page || 1)} />
      ) : filteredVenues.length === 0 ? (
        <EmptyState
          title={
            searchQuery.trim() || statusFilter !== 'all' || localityFilter.trim()
              ? 'No matching venues'
              : 'No venues found'
          }
          description={
            searchQuery.trim() || statusFilter !== 'all' || localityFilter.trim()
              ? 'Try a different search or filter.'
              : 'Add a venue to get started.'
          }
          actionLabel={
            canManageVenues && !searchQuery.trim() && statusFilter === 'all' && !localityFilter.trim()
              ? 'Add venue'
              : undefined
          }
          onAction={
            canManageVenues && !searchQuery.trim() && statusFilter === 'all' && !localityFilter.trim()
              ? handleAddVenue
              : undefined
          }
        />
      ) : (
        <div className={`${tableWrapClass} min-w-0 max-w-full overflow-x-auto`}>
          <table className="min-w-[600px] w-full text-left text-xs text-slate-700">
            <thead className={tableHeadClass}>
              <tr>
                {visibleColumns.map((col, index) => (
                  <th
                    key={col.id}
                    draggable
                    onDragStart={(e) => handleHeaderDragStart(e, index)}
                    onDragOver={(e) => handleHeaderDragOver(e, index)}
                    onDragEnd={handleHeaderDragEnd}
                    className={`cursor-grab select-none px-3 py-2.5 font-semibold uppercase tracking-wider active:cursor-grabbing ${
                      col.id === 'actions' ? 'text-right' : ''
                    } ${draggedColumn === index ? 'bg-indigo-50 opacity-70' : ''}`}
                    title="Drag to reorder"
                  >
                    <span className={`inline-flex items-center gap-1 ${col.id === 'actions' ? 'justify-end' : ''}`}>
                      <FiMoreVertical className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                      {col.id === 'venue' || col.id === 'capacity' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSort(col.id === 'venue' ? 'name' : 'capacity');
                          }}
                          className="inline-flex h-8 min-w-8 items-center gap-1 rounded-md px-1 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          aria-label={`Sort by ${col.label}`}
                        >
                          <span>{col.label}</span>
                          <span className="inline-flex h-7 w-7 items-center justify-center text-slate-600" aria-hidden>
                            {ordering === (col.id === 'venue' ? 'name' : 'capacity') ? (
                              <FiChevronUp className="h-4 w-4" />
                            ) : (
                              <FiChevronDown className={`h-4 w-4 ${ordering === (col.id === 'venue' ? '-name' : '-capacity') ? '' : 'text-slate-400'}`} />
                            )}
                          </span>
                        </button>
                      ) : (
                        <span>{col.label}</span>
                      )}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredVenues.map((venue, i) => {
                const thumb = venueThumb(venue);
                const photos = venue.photos?.length ? venue.photos : venue.imgList || [];
                const cellMap = {
                  venue: (
                    <div className="flex min-w-0 items-center gap-2.5">
                      {thumb ? (
                        <button
                          type="button"
                          className="relative h-10 w-10 shrink-0 overflow-visible rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          aria-label={`Preview photos for ${venue.name}`}
                          onMouseEnter={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setPhotoPreview({
                              src: thumb,
                              name: venue.name || 'Venue',
                              top: rect.bottom + 8,
                              left: Math.min(rect.left, window.innerWidth - 220),
                            });
                          }}
                          onMouseLeave={() => setPhotoPreview(null)}
                          onFocus={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setPhotoPreview({
                              src: thumb,
                              name: venue.name || 'Venue',
                              top: rect.bottom + 8,
                              left: Math.min(rect.left, window.innerWidth - 220),
                            });
                          }}
                          onBlur={() => setPhotoPreview(null)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPhotoPreview(null);
                            openImageViewer(
                              photos.length ? photos : [thumb].filter(Boolean),
                              0,
                              venue.name
                            );
                          }}
                        >
                          <img
                            src={thumb}
                            alt=""
                            className="h-10 w-10 rounded-md border border-stone-200 object-cover"
                          />
                        </button>
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-stone-200 bg-stone-50 text-stone-400">
                          <FaBuilding className="h-4 w-4" aria-hidden />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900" title={venue.name}>
                          {venue.name || '—'}
                        </div>
                        <div className="truncate text-[11px] text-slate-500" title={venue.buildingName || venue.city}>
                          {venue.buildingName || venue.city || '—'}
                        </div>
                      </div>
                    </div>
                  ),
                  type: (
                    <span className="whitespace-nowrap uppercase tracking-wide text-slate-600">
                      {venueTypeLabel(venue, venueTypeMap)}
                    </span>
                  ),
                  locality: (
                    <span className="block max-w-[10rem] truncate" title={venue.locality}>
                      {venue.locality || '—'}
                    </span>
                  ),
                  capacity: <span className="whitespace-nowrap">{venue.capacity ?? '—'}</span>,
                  occupancy: (
                    <span className="block max-w-[16rem] whitespace-normal break-words leading-snug" title={occupancyText(venue)}>
                      {occupancyText(venue)}
                    </span>
                  ),
                  facilities: (
                    <span
                      className="block max-w-[14rem] text-[11px] leading-snug text-slate-600"
                      title={venueFacilitiesText(venue)}
                    >
                      {venueFacilitiesText(venue)}
                    </span>
                  ),
                  status: (
                    <span
                      className={`inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                        venue.enabled === false
                          ? 'bg-slate-100 text-slate-600'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {venue.enabled === false ? 'Inactive' : 'Active'}
                    </span>
                  ),
                  actions: (
                    <div className="inline-flex items-center gap-0.5">
                      {canManageVenues ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditVenue(venue);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                          aria-label={`Edit ${venue.name}`}
                        >
                          <FiEdit2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                      {canManageVenues ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleVenueActive(venue);
                          }}
                          disabled={togglingVenueId === venue.id}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:opacity-50"
                          aria-label={`${venue.enabled === false ? 'Activate' : 'Deactivate'} ${venue.name}`}
                          title={venue.enabled === false ? 'Inactive' : 'Active'}
                        >
                          {venue.enabled === false ? (
                            <FiEyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <FiEye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : null}
                      {canManageVenues ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteVenue(venue);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                          aria-label={`Delete ${venue.name}`}
                        >
                          <FiTrash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ),
                };
                return (
                  <tr
                    key={venue.id || venue.name || i}
                    className="border-t border-stone-100 hover:bg-stone-50/80"
                  >
                    {visibleColumns.map((col) => (
                      <td
                        key={col.id}
                        className={`px-3 py-2.5 ${col.id === 'actions' ? 'text-right' : ''}`}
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
      )}

      {pagination.count > 0 && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-slate-500">
            Showing page {pagination.current_page} of {pagination.total_pages || 1} (
            {pagination.count} total venues)
          </p>
          {pagination.next || pagination.previous || pagination.total_pages > 1 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handlePageChange(pagination.current_page - 1)}
                disabled={!pagination.previous || isLoadingVenues}
                className={`${btnGhost} min-h-10 min-w-10`}
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => handlePageChange(pagination.current_page + 1)}
                disabled={!pagination.next || isLoadingVenues}
                className={`${btnGhost} min-h-10 min-w-10`}
              >
                Next
              </button>
            </div>
          ) : null}
        </div>
      )}

      {showColumnChooser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4 backdrop-blur-sm">
          <div className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-lg bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="venue-col-chooser-title">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <h3 id="venue-col-chooser-title" className="text-sm font-semibold text-slate-900">
                Column Chooser
              </h3>
              <button
                type="button"
                onClick={() => setShowColumnChooser(false)}
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
                aria-label="Close"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-3">
              <p className="mb-2 px-2 text-[11px] text-slate-400">
                Toggle visibility. Drag table headers to reorder.
              </p>
              {VENUE_COLUMNS.map((col) => (
                <label
                  key={col.id}
                  className="flex items-center gap-3 rounded-md px-2 py-2 text-sm text-slate-700 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 text-ink focus:ring-brand-600"
                    checked={visibleCols[col.id] !== false}
                    disabled={col.locked}
                    onChange={() => {
                      if (col.locked) return;
                      setVisibleCols((prev) => ({ ...prev, [col.id]: prev[col.id] === false }));
                    }}
                  />
                  <span>
                    {col.label}
                    {col.locked ? <span className="ml-1 text-[10px] text-slate-400">(locked)</span> : null}
                  </span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button
                type="button"
                className={btnSecondary}
                onClick={() => {
                  setVisibleCols({ ...DEFAULT_VISIBLE_COLS });
                  setColumnOrder([...DEFAULT_VENUE_COL_ORDER]);
                }}
              >
                Reset
              </button>
              <button type="button" className={btnPrimary} onClick={() => setShowColumnChooser(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Add Venue Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-gray-800">Add New Venue</h3>
              <button
                onClick={() => {
                clearVenuePhotoPreviews();
                setShowAddModal(false);
              }}
                className="text-gray-500 hover:text-gray-700"
              >
                <IoClose className="w-6 h-6" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Venue Name *</label>
                <input
                  type="text"
                  value={venueFormData.name}
                  onChange={(e) => handleFormInputChange('name', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter venue name"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <textarea
                  value={venueFormData.description}
                  onChange={(e) => handleFormInputChange('description', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter venue description"
                  rows="3"
                />
              </div>
              <OccupancyTypesField
                value={venueFormData.occupancyTypes}
                onChange={(next) => handleFormInputChange('occupancyTypes', next)}
              />
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Capacity</label>
                <input
                  type="number"
                  value={venueFormData.capacity}
                  readOnly
                  className="w-full cursor-not-allowed rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-black"
                  aria-describedby="venue-add-capacity-help"
                />
                <p id="venue-add-capacity-help" className="mt-1 text-xs text-slate-500">
                  Total of the occupancy counts.
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Building Name <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={venueFormData.buildingName}
                  onChange={(e) => handleFormInputChange('buildingName', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter building name"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Address Line 1 <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={venueFormData.address_line_1}
                  onChange={(e) => handleFormInputChange('address_line_1', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter address line 1"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Address Line 2 <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={venueFormData.address_line_2}
                  onChange={(e) => handleFormInputChange('address_line_2', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter address line 2"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Locality <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={venueFormData.locality}
                    onChange={(e) => handleFormInputChange('locality', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter locality"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Locality Type <span className="text-red-500">*</span></label>
                  <select
                    value={venueFormData.locality_type || ''}
                    onChange={(e) => handleFormInputChange('locality_type', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black bg-white"
                    required
                  >
                    <option value="">Select locality type</option>
                    <option value="OPD">OPD</option>
                    <option value="IN_HOUSE">IN HOUSE</option>
                    <option value="CLIENT_SIDE">CLIENT SIDE</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">City <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={venueFormData.city}
                    onChange={(e) => handleFormInputChange('city', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter city"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">State <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={venueFormData.state}
                    onChange={(e) => handleFormInputChange('state', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter state"
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Postal Code <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={venueFormData.postal_code}
                    onChange={(e) => handleFormInputChange('postal_code', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter postal code"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Country</label>
                  <input
                    type="text"
                    value={venueFormData.country}
                    onChange={(e) => handleFormInputChange('country', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter country"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Floors</label>
                <input
                  type="number"
                  value={venueFormData.floors}
                  onChange={(e) => handleFormInputChange('floors', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Floors"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Car Parking</label>
                  <input
                    type="number"
                    value={venueFormData.carParking}
                    onChange={(e) => handleFormInputChange('carParking', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Car spaces"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Bike Parking</label>
                  <input
                    type="number"
                    value={venueFormData.bikeParking}
                    onChange={(e) => handleFormInputChange('bikeParking', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Bike spaces"
                  />
                </div>
              </div>
              {/* Halls Management */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium text-gray-700">Halls (optional)</label>
                  <button
                    type="button"
                    onClick={addHall}
                    className="px-2 py-1 bg-green-600 text-white rounded text-xs hover:bg-green-700"
                  >
                    Add Hall
                  </button>
                </div>
                {(venueFormData.halls || []).length === 0 && (
                  <div className="text-xs text-gray-500">No halls added.</div>
                )}
                <div className="space-y-2">
                  {(venueFormData.halls || []).map((hall, index) => (
                    <div key={index} className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-5">
                        <label className="block text-xs text-gray-600 mb-1">Hall Name</label>
                        <input
                          type="text"
                          value={hall.name}
                          onChange={(e) => updateHallField(index, 'name', e.target.value)}
                          className="w-full px-3 py-2 border rounded-md text-black"
                          placeholder="e.g., Grand Ballroom"
                        />
                      </div>
                      <div className="col-span-6">
                        <label className="block text-xs text-gray-600 mb-1">Capacity</label>
                        <input
                          type="number"
                          value={hall.capacity}
                          onChange={(e) => updateHallField(index, 'capacity', e.target.value)}
                          className="w-full px-3 py-2 border rounded-md text-black"
                          placeholder="e.g., 200"
                        />
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeHall(index)}
                          className="px-2 py-2 bg-red-500 text-white rounded hover:bg-red-600"
                          title="Remove hall"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Photo Management */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Venue Photos</label>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      id="photo-file-input"
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={isCompressingPhotos}
                      onChange={handlePhotoFileChange}
                      className="flex-1 px-3 py-2 border rounded-md text-black file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 disabled:opacity-60"
                    />
                  </div>
                  {isCompressingPhotos && (
                    <p className="text-xs text-amber-700">Compressing photos…</p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {venueFormData.new_photos.map((photo, index) => (
                      <div key={`${photo instanceof File ? photo.name : photo}-${index}`} className="relative">
                        <img
                          src={getPhotoPreviewUrl(photo, index)}
                          alt={`Venue photo ${index + 1}`}
                          className="w-full h-20 object-cover rounded border"
                          onError={(e) => {
                            e.target.src = ''
                          }}
                        />
                        <div className="absolute bottom-1 left-1 right-8 bg-black/60 text-white text-xs px-1 py-0.5 rounded truncate">
                          {photo instanceof File ? photo.name : 'Photo'}
                        </div>
                        <button
                          type="button"
                          onClick={() => removePhotoFromVenue(index)}
                          aria-label={`Remove ${photo instanceof File ? photo.name : 'photo'}`}
                          className="absolute top-1 right-1 w-7 h-7 bg-red-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-red-700 z-10"
                        >
                          <IoClose className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Amenities */}
              {/* Amenities Management */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Amenities</label>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add amenity (press Enter)"
                      className="flex-1 px-3 py-2 border rounded-md text-black"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const amenity = e.target.value.trim();
                          if (amenity && Array.isArray(venueFormData.amenities) && !venueFormData.amenities.includes(amenity)) {
                            handleFormInputChange('amenities', [...venueFormData.amenities, amenity]);
                            e.target.value = '';
                          }
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        const input = e.target.previousElementSibling;
                        const amenity = input.value.trim();
                        if (amenity && !venueFormData.amenities.includes(amenity)) {
                          handleFormInputChange('amenities', [...venueFormData.amenities, amenity]);
                          input.value = '';
                        }
                      }}
                      className="px-3 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {Array.isArray(venueFormData.amenities) && venueFormData.amenities.map((amenity, index) => (
                      <span key={index} className="bg-gray-100 rounded px-3 py-1 text-xs font-medium text-gray-700 flex items-center gap-1">
                        {formatAmenityName(amenity)}
                        <button
                          type="button"
                          onClick={() => handleFormInputChange('amenities', (venueFormData.amenities || []).filter((_, i) => i !== index))}
                          className="text-red-600 hover:text-red-800"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              
              <div className="flex items-center">
                <input
                  type="checkbox"
                  checked={venueFormData.enabled}
                  onChange={(e) => handleFormInputChange('enabled', e.target.checked)}
                  className="mr-2"
                />
                <label className="text-sm font-medium text-gray-700">Enable this venue</label>
              </div>
              <div className="flex gap-3 justify-end pt-4">
                <button
                  onClick={() => {
                    clearVenuePhotoPreviews();
                    setShowAddModal(false);
                  }}
                  className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={saveVenue}
                  disabled={isSavingVenue || isCompressingPhotos}
                  className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {isSavingVenue ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      Saving...
                    </>
                  ) : (
                    'Add Venue'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Venue Modal */}
      {showEditModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-gray-800">Edit Venue</h3>
              <button
                onClick={() => {
                  clearVenuePhotoPreviews();
                  setShowEditModal(false);
                }}
                className="text-gray-500 hover:text-gray-700"
              >
                <IoClose className="w-6 h-6" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Venue Name *</label>
                <input
                  type="text"
                  value={venueFormData.name}
                  onChange={(e) => handleFormInputChange('name', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <textarea
                  value={venueFormData.description}
                  onChange={(e) => handleFormInputChange('description', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter venue description"
                  rows="3"
                />
              </div>
              <OccupancyTypesField
                value={venueFormData.occupancyTypes}
                onChange={(next) => handleFormInputChange('occupancyTypes', next)}
              />
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Capacity</label>
                <input
                  type="number"
                  value={venueFormData.capacity}
                  readOnly
                  className="w-full cursor-not-allowed rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-black"
                  aria-describedby="venue-edit-capacity-help"
                />
                <p id="venue-edit-capacity-help" className="mt-1 text-xs text-slate-500">
                  Total of the occupancy counts.
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Building Name <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={venueFormData.buildingName}
                  onChange={(e) => handleFormInputChange('buildingName', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter building name"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Address Line 1 <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={venueFormData.address_line_1}
                  onChange={(e) => handleFormInputChange('address_line_1', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter address line 1"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Address Line 2 <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={venueFormData.address_line_2}
                  onChange={(e) => handleFormInputChange('address_line_2', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                  placeholder="Enter address line 2"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Locality <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={venueFormData.locality}
                    onChange={(e) => handleFormInputChange('locality', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter locality"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Locality Type <span className="text-red-500">*</span></label>
                  <select
                    value={venueFormData.locality_type || ''}
                    onChange={(e) => handleFormInputChange('locality_type', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black bg-white"
                    required
                  >
                    <option value="">Select locality type</option>
                    <option value="OPD">OPD</option>
                    <option value="IN_HOUSE">IN HOUSE</option>
                    <option value="CLIENT_SIDE">CLIENT SIDE</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">City <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={venueFormData.city}
                    onChange={(e) => handleFormInputChange('city', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter city"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">State <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={venueFormData.state}
                    onChange={(e) => handleFormInputChange('state', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter state"
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Postal Code <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={venueFormData.postal_code}
                    onChange={(e) => handleFormInputChange('postal_code', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter postal code"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Country</label>
                  <input
                    type="text"
                    value={venueFormData.country}
                    onChange={(e) => handleFormInputChange('country', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                    placeholder="Enter country"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Floors</label>
                <input
                  type="number"
                  value={venueFormData.floors}
                  onChange={(e) => handleFormInputChange('floors', e.target.value)}
                  className="w-full px-3 py-2 border rounded-md text-black"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Car Parking</label>
                  <input
                    type="number"
                    value={venueFormData.carParking}
                    onChange={(e) => handleFormInputChange('carParking', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Bike Parking</label>
                  <input
                    type="number"
                    value={venueFormData.bikeParking}
                    onChange={(e) => handleFormInputChange('bikeParking', e.target.value)}
                    className="w-full px-3 py-2 border rounded-md text-black"
                  />
                </div>
              </div>
              {/* Halls Management */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium text-gray-700">Halls (optional)</label>
                  <button
                    type="button"
                    onClick={addHall}
                    className="px-2 py-1 bg-green-600 text-white rounded text-xs hover:bg-green-700"
                  >
                    Add Hall
                  </button>
                </div>
                {(venueFormData.halls || []).length === 0 && (
                  <div className="text-xs text-gray-500">No halls added.</div>
                )}
                <div className="space-y-2">
                  {(venueFormData.halls || []).map((hall, index) => (
                    <div key={index} className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-5">
                        <label className="block text-xs text-gray-600 mb-1">Hall Name</label>
                        <input
                          type="text"
                          value={hall.name}
                          onChange={(e) => updateHallField(index, 'name', e.target.value)}
                          className="w-full px-3 py-2 border rounded-md text-black"
                          placeholder="e.g., Grand Ballroom"
                        />
                      </div>
                      <div className="col-span-6">
                        <label className="block text-xs text-gray-600 mb-1">Capacity</label>
                        <input
                          type="number"
                          value={hall.capacity}
                          onChange={(e) => updateHallField(index, 'capacity', e.target.value)}
                          className="w-full px-3 py-2 border rounded-md text-black"
                          placeholder="e.g., 200"
                        />
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => removeHall(index)}
                          className="px-2 py-2 bg-red-500 text-white rounded hover:bg-red-600"
                          title="Remove hall"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Photo Management */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Venue Photos</label>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      id="photo-file-edit-input"
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={isCompressingPhotos}
                      onChange={handlePhotoFileChange}
                      className="flex-1 px-3 py-2 border rounded-md text-black file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 disabled:opacity-60"
                    />
                  </div>
                  {isCompressingPhotos && (
                    <p className="text-xs text-amber-700">Compressing photos…</p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {venueFormData.new_photos.map((photo, index) => (
                      <div key={`${photo instanceof File ? photo.name : photo}-${index}`} className="relative">
                        <img
                          src={getPhotoPreviewUrl(photo, index)}
                          alt={`Venue photo ${index + 1}`}
                          className="w-full h-20 object-cover rounded border"
                          onError={(e) => {
                            e.target.src = ''
                          }}
                        />
                        <div className="absolute bottom-1 left-1 right-8 bg-black/60 text-white text-xs px-1 py-0.5 rounded truncate">
                          {photo instanceof File ? photo.name : 'Photo'}
                        </div>
                        <button
                          type="button"
                          onClick={() => removePhotoFromVenue(index)}
                          aria-label={`Remove ${photo instanceof File ? photo.name : 'photo'}`}
                          className="absolute top-1 right-1 w-7 h-7 bg-red-600 text-white rounded-full flex items-center justify-center shadow-md hover:bg-red-700 z-10"
                        >
                          <IoClose className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Amenities */}
              {/* Amenities Management */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Amenities</label>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Add amenity (press Enter)"
                      className="flex-1 px-3 py-2 border rounded-md text-black"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const amenity = e.target.value.trim();
                          if (amenity && Array.isArray(venueFormData.amenities) && !venueFormData.amenities.includes(amenity)) {
                            handleFormInputChange('amenities', [...venueFormData.amenities, amenity]);
                            e.target.value = '';
                          }
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        const input = e.target.previousElementSibling;
                        const amenity = input.value.trim();
                        if (amenity && !venueFormData.amenities.includes(amenity)) {
                          handleFormInputChange('amenities', [...venueFormData.amenities, amenity]);
                          input.value = '';
                        }
                      }}
                      className="px-3 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {Array.isArray(venueFormData.amenities) && venueFormData.amenities.map((amenity, index) => (
                      <span key={index} className="bg-gray-100 rounded px-3 py-1 text-xs font-medium text-gray-700 flex items-center gap-1">
                        {formatAmenityName(amenity)}
                        <button
                          type="button"
                          onClick={() => handleFormInputChange('amenities', (venueFormData.amenities || []).filter((_, i) => i !== index))}
                          className="text-red-600 hover:text-red-800"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              
              <div className="flex items-center">
                <input
                  type="checkbox"
                  checked={venueFormData.enabled}
                  onChange={(e) => handleFormInputChange('enabled', e.target.checked)}
                  className="mr-2"
                />
                <label className="text-sm font-medium text-gray-700">Enable this venue</label>
              </div>
              <div className="flex gap-3 justify-end pt-4">
                <button
                  onClick={() => {
                    clearVenuePhotoPreviews();
                    setShowEditModal(false);
                  }}
                  className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={saveVenue}
                  disabled={isSavingVenue || isCompressingPhotos}
                  className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {isSavingVenue ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                      Saving...
                    </>
                  ) : (
                    'Save Changes'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteModal && selectedVenueForDelete && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-gray-800">Confirm Delete</h3>
              <button
                onClick={() => setShowDeleteModal(false)}
                className="text-gray-500 hover:text-gray-700"
              >
                <IoClose className="w-6 h-6" />
              </button>
            </div>
            <div className="mb-6">
              <p className="text-gray-600">
                Are you sure you want to delete <strong>"{selectedVenueForDelete?.name}"</strong>?
              </p>
              <p className="text-sm text-red-600 mt-2">This action cannot be undone.</p>
            </div>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteVenue}
                className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700"
              >
                Delete Venue
              </button>
            </div>
          </div>
        </div>
      )}

      {photoPreview?.src ? (
        <div
          className="pointer-events-none fixed z-[70] w-52 overflow-hidden rounded-lg border border-stone-200 bg-white shadow-md"
          style={{ top: photoPreview.top, left: photoPreview.left }}
          role="presentation"
        >
          <img src={photoPreview.src} alt="" className="h-36 w-full object-cover" />
          <p className="truncate px-2 py-1 text-xs text-slate-700">{photoPreview.name}</p>
        </div>
      ) : null}

      {showImageViewer && imageViewerPhotos.length > 0 && (
        <div
          className="fixed inset-0 bg-black/90 flex items-center justify-center z-[60] p-4"
          onClick={closeImageViewer}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              closeImageViewer();
            }}
            className="absolute top-4 right-4 text-white hover:text-gray-200"
            aria-label="Close image viewer"
          >
            <IoClose className="w-8 h-8" />
          </button>

          <div
            className="relative w-full max-w-5xl flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {imageViewerPhotos.length > 1 && (
              <button
                type="button"
                onClick={showPrevImage}
                className="absolute left-2 md:left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center text-2xl z-10"
                aria-label="Previous image"
              >
                ‹
              </button>
            )}

            <img
              src={imageViewerPhotos[imageViewerIndex]}
              alt={`${imageViewerTitle} photo ${imageViewerIndex + 1}`}
              className="w-full max-h-[82vh] object-contain rounded-lg"
            />

            {imageViewerPhotos.length > 1 && (
              <button
                type="button"
                onClick={showNextImage}
                className="absolute right-2 md:right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center text-2xl z-10"
                aria-label="Next image"
              >
                ›
              </button>
            )}

            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/70 text-white px-3 py-1 rounded text-sm">
              {imageViewerIndex + 1} / {imageViewerPhotos.length}
            </div>
          </div>
        </div>
      )}

      {/* Amenities Modal */}
      {showAmenitiesModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-lg w-full mx-4 max-h-96 overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-gray-800">All Amenities</h3>
              <button
                onClick={() => setShowAmenitiesModal(false)}
                className="text-gray-500 hover:text-gray-700"
              >
                <IoClose className="w-6 h-6" />
              </button>
            </div>
            <div className="space-y-2">
              {selectedVenueAmenities.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {selectedVenueAmenities.map((amenity, index) => (
                    <span
                      key={index}
                      className="bg-gray-100 rounded px-3 py-2 text-sm font-medium text-gray-700"
                    >
                      {formatAmenityName(amenity)}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-gray-500 text-center py-4">No amenities available.</p>
              )}
            </div>
            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setShowAmenitiesModal(false)}
                className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    <AlertModal open={alertState.open} type={alertState.type} message={alertState.message} onClose={closeAlert} />
    </>
  );
};

export default VenuesDashboard;
