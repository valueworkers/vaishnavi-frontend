export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MIN_ATTENDANCE_DATE = new Date(2025, 7, 1);

const STATUS_STYLES = {
  present: { short: 'P', badge: 'bg-emerald-100 text-emerald-800', active: 'bg-emerald-600 text-white', soft: 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100' },
  absent: { short: 'A', badge: 'bg-rose-100 text-rose-800', active: 'bg-rose-600 text-white', soft: 'bg-rose-50 text-rose-800 hover:bg-rose-100' },
  halfday: { short: 'HD', badge: 'bg-amber-100 text-amber-800', active: 'bg-amber-500 text-white', soft: 'bg-amber-50 text-amber-800 hover:bg-amber-100' },
  paidleave: { short: 'PL', badge: 'bg-blue-100 text-blue-800', active: 'bg-blue-600 text-white', soft: 'bg-blue-50 text-blue-800 hover:bg-blue-100' },
  unpaidleave: { short: 'UL', badge: 'bg-violet-100 text-violet-800', active: 'bg-violet-600 text-white', soft: 'bg-violet-50 text-violet-800 hover:bg-violet-100' },
  weeklyoff: { short: 'WO', badge: 'bg-slate-200 text-slate-800', active: 'bg-slate-600 text-white', soft: 'bg-slate-100 text-slate-800 hover:bg-slate-200' },
};
const FALLBACK_STYLE = { short: '', badge: 'bg-orange-100 text-orange-800', active: 'bg-orange-500 text-white', soft: 'bg-orange-50 text-orange-800 hover:bg-orange-100' };

export const getStatusStyle = (value) => STATUS_STYLES[value] || FALLBACK_STYLE;

export const formatDateKey = (date) => {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
};

export const parseDateKey = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const getMonthRange = (month) => {
  const y = month.getFullYear();
  const m = month.getMonth();
  return { start: formatDateKey(new Date(y, m, 1)), end: formatDateKey(new Date(y, m + 1, 0)) };
};

const isLastDayOfMonth = (today) =>
  today.getDate() === new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();

/** From Aug 2025; up to end of current month (end of next month on the last day of this month). */
export const isDateAllowedForAttendance = (date) => {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (target < MIN_ATTENDANCE_DATE) return false;
  const today = new Date();
  const monthsAhead = isLastDayOfMonth(today) ? 2 : 1;
  return target <= new Date(today.getFullYear(), today.getMonth() + monthsAhead, 0);
};

export const getDateRestrictionMessage = (date) => {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  if (target < MIN_ATTENDANCE_DATE) return 'Attendance can only be marked from August 2025 onwards.';
  return isLastDayOfMonth(new Date())
    ? 'Attendance can only be marked up to the end of next month.'
    : 'Attendance can only be marked up to the end of this month. Next month opens on the last day of this month.';
};

export const getAuthHeaders = () => {
  const token = localStorage.getItem('access_token');
  return token ? { Authorization: `Bearer ${token}` } : null;
};

export const getBaseUrl = () => `${import.meta.env.VITE_BASEURL_CARE || ''}`.replace(/\/$/, '');

export const getFriendlyError = (error, fallback) => {
  if (!error?.response) return 'Network problem. Check your connection and try again.';
  if (error.response.status === 401) return 'Your session has expired. Please log in again.';
  if (error.response.status === 403) return 'You do not have permission to do this.';
  return fallback;
};

export const extractArray = (payload) => {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.results)) return payload.results;
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.data?.results)) return payload.data.results;
  return [];
};

export const cleanUrl = (value) => (typeof value === 'string' && value.trim() ? value : null);
