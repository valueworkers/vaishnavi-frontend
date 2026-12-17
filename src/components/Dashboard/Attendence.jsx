import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import axios from 'axios';
import {
  FiChevronLeft,
  FiChevronRight,
  FiChevronDown,
  FiSearch,
  FiX,
  FiUsers,
  FiAlertCircle,
  FiCheckCircle,
  FiLock,
} from 'react-icons/fi';
import { hasOwnerPrivileges } from '../../utils/authRoles';
import { buildEmployeesListUrl, ensureEmployeesListUrl } from '../../utils/employeeListQuery';
import {
  WEEKDAYS,
  getStatusStyle as getStyle,
  formatDateKey,
  parseDateKey,
  getMonthRange,
  isDateAllowedForAttendance,
  getDateRestrictionMessage,
  getAuthHeaders,
  getBaseUrl,
  getFriendlyError,
  extractArray,
  cleanUrl,
} from '../../utils/attendanceHelpers';
import EmployeeStatusFilterButton from './EmployeeStatusFilterButton';

const DEFAULT_PHOTO = 'https://images.unsplash.com/photo-1511367461989-f85a21fda167?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mnx8cHJvZmlsZXxlbnwwfHwwfHx8MA%3D%3D';
const MAX_STATUS_PAGES = 10;

const mapStatusCodeToStatus = (code) => {
  if (!code) return '';
  const key = String(code).trim().toUpperCase();
  const codeMap = {
    P: 'present',
    PRESENT: 'present',
    A: 'absent',
    ABSENT: 'absent',
    HD: 'halfday',
    'HALF-DAY': 'halfday',
    PL: 'paidleave',
    'PAID-LEAVE': 'paidleave',
    UL: 'unpaidleave',
    'WEEKLY-OFF': 'weeklyoff',
  };
  return codeMap[key] || key.toLowerCase().replace(/[-\s]/g, '');
};

const isMainStatus = (item) => ['present', 'absent'].includes(mapStatusCodeToStatus(item.code));

const normalizeEmployee = (data) => {
  if (!data || data.id == null) return null;
  const fullName = [data.first_name, data.middle_name, data.last_name].filter(Boolean).join(' ');
  return {
    id: data.id,
    name: fullName || data.name || 'Unnamed employee',
    mobile: data.mobile_number || data.phone || '',
    photo: data.profile_pic || data.photo || DEFAULT_PHOTO,
    isDeleted: Boolean(data.is_deleted),
  };
};

const handlePhotoError = (e) => {
  if (e.currentTarget.src !== DEFAULT_PHOTO) e.currentTarget.src = DEFAULT_PHOTO;
};

const RetryBanner = ({ text, onRetry }) => (
  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
    <span>{text}</span>
    <button
      type="button"
      onClick={onRetry}
      className="rounded-md border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
    >
      Retry
    </button>
  </div>
);

const PAGER_BTN = 'inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50';
const MONTH_BTN = 'rounded-md p-2 text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50';
const SPINNER = 'h-3.5 w-3.5 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent';
const Attendence = () => {
  const [authUser, setAuthUser] = useState(null);

  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const [employees, setEmployees] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [nextUrl, setNextUrl] = useState(null);
  const [previousUrl, setPreviousUrl] = useState(null);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState(null);

  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => formatDateKey(new Date()));
  const [records, setRecords] = useState({});
  const [isLoadingRecords, setIsLoadingRecords] = useState(false);
  const [recordsError, setRecordsError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [attendanceStatuses, setAttendanceStatuses] = useState([]);
  const [isLoadingStatuses, setIsLoadingStatuses] = useState(false);
  const [statusesError, setStatusesError] = useState('');
  const [statusesReloadKey, setStatusesReloadKey] = useState(0);

  const [isMarking, setIsMarking] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const menuRef = useRef(null);
  const listRequestRef = useRef(0);
  const recordsRequestRef = useRef(0);
  const selectedIdRef = useRef(null);

  useEffect(() => {
    const readAuth = () => {
      try {
        const raw = localStorage.getItem('authUser');
        setAuthUser(raw ? JSON.parse(raw) : null);
      } catch {
        setAuthUser(null);
      }
    };
    readAuth();
    window.addEventListener('auth-changed', readAuth);
    window.addEventListener('storage', readAuth);
    return () => {
      window.removeEventListener('auth-changed', readAuth);
      window.removeEventListener('storage', readAuth);
    };
  }, []);

  const isOwner = useMemo(() => hasOwnerPrivileges(authUser), [authUser]);

  useEffect(() => {
    selectedIdRef.current = selectedEmployee?.id ?? null;
  }, [selectedEmployee]);

  useEffect(() => {
    if (!message.text) return undefined;
    const timer = setTimeout(() => setMessage({ type: '', text: '' }), message.type === 'error' ? 5000 : 3000);
    return () => clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    if (!isMenuOpen) return undefined;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setIsMenuOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isMenuOpen]);

  const loadEmployees = useCallback(async (pageUrl = null) => {
    const headers = getAuthHeaders();
    if (!headers) {
      setListError('Your session has expired. Please log in again.');
      return;
    }
    const requestId = ++listRequestRef.current;
    setIsLoadingList(true);
    setListError('');
    try {
      const apiUrl = pageUrl
        ? ensureEmployeesListUrl(pageUrl, '', '')
        : buildEmployeesListUrl(null, appliedSearch, '', statusFilter, '');
      const response = await axios.get(apiUrl, { headers });
      if (requestId !== listRequestRef.current) return;
      const list = extractArray(response.data).map(normalizeEmployee).filter(Boolean);
      setEmployees(list);
      setNextUrl(cleanUrl(response.data?.next));
      setPreviousUrl(cleanUrl(response.data?.previous));
      setTotalCount(response.data?.count ?? list.length);
      setSelectedEmployee(list[0] || null);
      setRecords({});
    } catch (error) {
      if (requestId !== listRequestRef.current) return;
      setEmployees([]);
      setNextUrl(null);
      setPreviousUrl(null);
      setTotalCount(0);
      setSelectedEmployee(null);
      setListError(getFriendlyError(error, 'We could not load employees. Please try again.'));
    } finally {
      if (requestId === listRequestRef.current) setIsLoadingList(false);
    }
  }, [appliedSearch, statusFilter]);

  useEffect(() => {
    if (isOwner) loadEmployees();
  }, [isOwner, loadEmployees]);

  useEffect(() => {
    if (!isOwner) return undefined;
    let cancelled = false;
    const loadStatuses = async () => {
      const headers = getAuthHeaders();
      if (!headers) {
        setStatusesError('Your session has expired. Please log in again.');
        return;
      }
      setIsLoadingStatuses(true);
      setStatusesError('');
      try {
        const all = [];
        const visited = new Set();
        let url = `${getBaseUrl()}/api/payroll/attendance-status/`;
        while (url && visited.size < MAX_STATUS_PAGES && !visited.has(url)) {
          visited.add(url);
          const response = await axios.get(url, { headers });
          all.push(...extractArray(response.data));
          url = cleanUrl(response.data?.next);
        }
        if (!cancelled) setAttendanceStatuses(all.filter((s) => s.is_active));
      } catch (error) {
        if (!cancelled) {
          setAttendanceStatuses([]);
          setStatusesError(getFriendlyError(error, 'We could not load attendance options. Please try again.'));
        }
      } finally {
        if (!cancelled) setIsLoadingStatuses(false);
      }
    };
    loadStatuses();
    return () => {
      cancelled = true;
    };
  }, [isOwner, statusesReloadKey]);

  const fetchUserAttendance = useCallback(async (userId, startDate, endDate) => {
    const headers = getAuthHeaders();
    if (!headers) throw new Error('missing-token');
    const response = await axios.get(`${getBaseUrl()}/api/payroll/attendance/`, {
      headers,
      params: { user_id: userId, start_date: startDate, end_date: endDate },
    });
    const mapped = {};
    extractArray(response.data).forEach((record) => {
      if (!record?.date) return;
      let value = '';
      if (record.status_code) {
        value = mapStatusCodeToStatus(record.status_code);
      } else if (record.status_label) {
        const match = attendanceStatuses.find(
          (s) => s.label && s.label.toLowerCase() === String(record.status_label).toLowerCase(),
        );
        value = match
          ? mapStatusCodeToStatus(match.code)
          : String(record.status_label).toLowerCase().replace(/[-\s]/g, '');
      }
      if (value) mapped[String(record.date).split('T')[0]] = value;
    });
    return mapped;
  }, [attendanceStatuses]);

  const monthKey = `${calendarMonth.getFullYear()}-${calendarMonth.getMonth()}`;
  const selectedEmployeeId = selectedEmployee?.id ?? null;

  useEffect(() => {
    if (!isOwner || selectedEmployeeId == null) {
      setRecords({});
      setRecordsError('');
      setIsLoadingRecords(false);
      return;
    }
    const requestId = ++recordsRequestRef.current;
    const { start, end } = getMonthRange(calendarMonth);
    setIsLoadingRecords(true);
    setRecordsError('');
    fetchUserAttendance(selectedEmployeeId, start, end)
      .then((mapped) => {
        if (requestId === recordsRequestRef.current) setRecords(mapped);
      })
      .catch((error) => {
        if (requestId !== recordsRequestRef.current) return;
        setRecords({});
        setRecordsError(getFriendlyError(error, 'We could not load attendance for this month. Please try again.'));
      })
      .finally(() => {
        if (requestId === recordsRequestRef.current) setIsLoadingRecords(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner, selectedEmployeeId, monthKey, reloadKey]);

  const postAttendance = async (userId, date, statusId) => {
    const headers = getAuthHeaders();
    if (!headers || !userId || !date || !statusId) return false;
    try {
      await axios.post(
        `${getBaseUrl()}/api/payroll/attendance/`,
        { user: userId, date, status: statusId },
        { headers: { ...headers, 'Content-Type': 'application/json' } },
      );
      return true;
    } catch {
      return false;
    }
  };

  const getStatusId = useCallback((statusValue) => {
    if (!statusValue) return null;
    const found = attendanceStatuses.find((s) => mapStatusCodeToStatus(s.code) === statusValue);
    return found ? found.id : null;
  }, [attendanceStatuses]);

  const markAttendance = async (dateKey, status) => {
    if (!selectedEmployee || isMarking) return;
    const date = parseDateKey(dateKey);
    if (!isDateAllowedForAttendance(date)) {
      setMessage({ type: 'error', text: getDateRestrictionMessage(date) });
      return;
    }
    const statusId = getStatusId(status);
    if (!statusId) {
      setMessage({ type: 'error', text: 'Attendance options are unavailable. Please reload and try again.' });
      return;
    }

    const employeeId = selectedEmployee.id;
    const previous = records[dateKey];
    setIsMarking(true);
    setMessage({ type: '', text: '' });
    setRecords((prev) => ({ ...prev, [dateKey]: status }));

    const success = await postAttendance(employeeId, dateKey, statusId);
    setIsMarking(false);
    if (selectedIdRef.current !== employeeId) return;

    if (success) {
      const label = attendanceStatuses.find((s) => mapStatusCodeToStatus(s.code) === status)?.label || status;
      setMessage({ type: 'success', text: `Attendance marked as ${label}.` });
    } else {
      setRecords((prev) => {
        const next = { ...prev };
        if (previous) next[dateKey] = previous;
        else delete next[dateKey];
        return next;
      });
      setMessage({ type: 'error', text: 'We could not save attendance. Please try again.' });
    }
  };

  const applySearch = () => setAppliedSearch(searchInput.trim());

  const clearSearch = () => {
    setSearchInput('');
    setAppliedSearch('');
  };

  const changeMonth = (direction) => {
    if (isMarking) return;
    setCalendarMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + direction, 1));
    setIsMenuOpen(false);
  };

  const selectEmployee = (employee) => {
    if (employee.id === selectedEmployeeId) return;
    setSelectedEmployee(employee);
    setIsMenuOpen(false);
  };

  const mainStatuses = useMemo(() => attendanceStatuses.filter(isMainStatus), [attendanceStatuses]);
  const otherStatuses = useMemo(() => attendanceStatuses.filter((s) => !isMainStatus(s)), [attendanceStatuses]);

  const summary = useMemo(() => {
    const counts = {};
    const prefix = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, '0')}-`;
    Object.entries(records).forEach(([key, value]) => {
      if (key.startsWith(prefix)) counts[value] = (counts[value] || 0) + 1;
    });
    return counts;
  }, [records, calendarMonth]);

  const calendarCells = useMemo(() => {
    const y = calendarMonth.getFullYear();
    const m = calendarMonth.getMonth();
    const cells = [];
    for (let i = 0; i < new Date(y, m, 1).getDay(); i += 1) cells.push({ key: `empty-${i}`, empty: true });
    const days = new Date(y, m + 1, 0).getDate();
    for (let day = 1; day <= days; day += 1) {
      const date = new Date(y, m, day);
      cells.push({ key: formatDateKey(date), day, date });
    }
    return cells;
  }, [calendarMonth]);

  const monthLabel = calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const todayKey = formatDateKey(new Date());
  const selectedDateObj = parseDateKey(selectedDate);
  const selectedDateLabel = selectedDateObj.toLocaleDateString('en-US', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const selectedAllowed = isDateAllowedForAttendance(selectedDateObj);
  const selectedStatus = records[selectedDate] || '';
  const selectedStatusLabel = attendanceStatuses.find((s) => mapStatusCodeToStatus(s.code) === selectedStatus)?.label
    || selectedStatus;
  const actionsDisabled = !selectedEmployee || !selectedAllowed || isMarking || isLoadingStatuses || isLoadingRecords;

  if (!isOwner) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <FiLock className="h-6 w-6" aria-hidden />
        </div>
        <h2 className="text-base font-semibold text-slate-900">Owner access only</h2>
        <p className="mt-1 text-sm text-slate-600">
          {authUser
            ? 'Only owners can view and mark attendance.'
            : 'Please log in as an owner to view attendance.'}
        </p>
      </div>
    );
  }

  const emptyListText = appliedSearch
    ? 'No employees match your search. Try a different name or number.'
    : 'No employees found for this status.';

  return (
    <div className="w-full min-w-0 max-w-full overflow-x-hidden rounded-2xl border border-gray-200 bg-white p-2 shadow-sm sm:p-3">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-bold text-slate-900">Attendance</h2>
        <div className="flex flex-wrap items-center gap-2">
          <EmployeeStatusFilterButton
            value={statusFilter}
            onChange={setStatusFilter}
            disabled={isLoadingList}
            label="Status"
          />
          <div className="relative w-full sm:w-64">
            <label htmlFor="attendance-search" className="sr-only">Search employees</label>
            <FiSearch className="pointer-events-none absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              id="attendance-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applySearch();
                }
              }}
              placeholder="Search by name or mobile..."
              className="w-full rounded-md border border-slate-300 bg-white py-1 pl-8 pr-8 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 sm:text-xs"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Clear search"
                className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <FiX className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid min-w-0 gap-3 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="flex min-w-0 flex-col rounded-xl border border-gray-200 bg-slate-50 p-2" aria-label="Employees">
          <div className="mb-2 flex items-center justify-between px-1">
            <h3 className="text-sm font-semibold text-slate-900">Employees</h3>
            {!isLoadingList && !listError ? (
              <span className="text-xs text-slate-500">{totalCount} total</span>
            ) : null}
          </div>

          <div className="max-h-64 min-h-0 flex-1 overflow-y-auto lg:max-h-[32rem]" aria-busy={isLoadingList}>
            {isLoadingList ? (
              <ul className="space-y-1" aria-label="Loading employees">
                {[0, 1, 2, 3, 4].map((i) => (
                  <li key={i} className="flex animate-pulse items-center gap-2 rounded-lg bg-white p-2">
                    <span className="h-8 w-8 rounded-full bg-slate-200" />
                    <span className="h-3 flex-1 rounded bg-slate-200" />
                  </li>
                ))}
              </ul>
            ) : listError ? (
              <RetryBanner text={listError} onRetry={() => loadEmployees()} />
            ) : employees.length === 0 ? (
              <div className="px-3 py-8 text-center">
                <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-400">
                  <FiUsers className="h-5 w-5" aria-hidden />
                </div>
                <p className="text-sm font-semibold text-slate-900">No employees</p>
                <p className="mt-1 text-xs text-slate-600">{emptyListText}</p>
              </div>
            ) : (
              <ul className="space-y-1">
                {employees.map((emp) => {
                  const isSelected = emp.id === selectedEmployeeId;
                  return (
                    <li key={emp.id}>
                      <button
                        type="button"
                        onClick={() => selectEmployee(emp)}
                        aria-pressed={isSelected}
                        className={`flex w-full min-h-11 items-center gap-2 rounded-lg border p-1.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                          isSelected
                            ? 'border-indigo-400 bg-indigo-50'
                            : 'border-transparent bg-white hover:bg-slate-100'
                        }`}
                      >
                        <img src={emp.photo} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" onError={handlePhotoError} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-semibold text-slate-900">{emp.name}</span>
                          {emp.mobile ? (
                            <span className="block truncate text-[11px] text-slate-500">{emp.mobile}</span>
                          ) : null}
                        </span>
                        {emp.isDeleted ? (
                          <span className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">
                            Terminated
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {(previousUrl || nextUrl) ? (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-gray-200 pt-2">
              <button type="button" onClick={() => loadEmployees(previousUrl)} disabled={!previousUrl || isLoadingList} className={PAGER_BTN}>
                <FiChevronLeft className="h-4 w-4" aria-hidden />
                Prev
              </button>
              <button type="button" onClick={() => loadEmployees(nextUrl)} disabled={!nextUrl || isLoadingList} className={PAGER_BTN}>
                Next
                <FiChevronRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ) : null}
        </aside>

        <section className="min-w-0 rounded-xl border border-gray-200 p-3" aria-label="Attendance calendar">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {selectedEmployee ? (
                <>
                  <img src={selectedEmployee.photo} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" onError={handlePhotoError} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">{selectedEmployee.name}</p>
                    {selectedEmployee.isDeleted ? (
                      <p className="text-[11px] text-slate-600">Terminated employee</p>
                    ) : null}
                  </div>
                </>
              ) : (
                <p className="text-sm text-slate-600">No employee selected</p>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => changeMonth(-1)} disabled={isMarking} aria-label="Previous month" className={MONTH_BTN}>
                <FiChevronLeft className="h-5 w-5" aria-hidden />
              </button>
              <span className="min-w-32 text-center text-sm font-semibold text-slate-900" aria-live="polite">
                {monthLabel}
              </span>
              <button type="button" onClick={() => changeMonth(1)} disabled={isMarking} aria-label="Next month" className={MONTH_BTN}>
                <FiChevronRight className="h-5 w-5" aria-hidden />
              </button>
            </div>
          </div>

          {message.text ? (
            <div
              role={message.type === 'error' ? 'alert' : 'status'}
              className={`mb-3 flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${
                message.type === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              {message.type === 'error' ? (
                <FiAlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              ) : (
                <FiCheckCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              )}
              <span>{message.text}</span>
            </div>
          ) : null}

          {statusesError ? (
            <RetryBanner text={statusesError} onRetry={() => setStatusesReloadKey((k) => k + 1)} />
          ) : null}

          {!selectedEmployee ? (
            <div className="px-3 py-16 text-center">
              <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                <FiUsers className="h-6 w-6" aria-hidden />
              </div>
              <p className="text-sm font-semibold text-slate-900">
                {isLoadingList ? 'Loading employees...' : 'Select an employee'}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {isLoadingList ? 'Attendance will appear shortly.' : 'Pick someone from the list to view their attendance.'}
              </p>
            </div>
          ) : (
            <>
              {recordsError ? (
                <RetryBanner text={recordsError} onRetry={() => setReloadKey((k) => k + 1)} />
              ) : null}

              {attendanceStatuses.length > 0 ? (
                <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Monthly summary">
                  {attendanceStatuses.map((s) => {
                    const value = mapStatusCodeToStatus(s.code);
                    return (
                      <li key={s.id} className="flex items-center gap-1.5">
                        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${getStyle(value).badge}`}>
                          {summary[value] || 0}
                        </span>
                        <span className="text-slate-700">{s.label || s.code}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : null}

              <div className="relative" aria-busy={isLoadingRecords}>
                <div className="grid grid-cols-7 gap-1 text-center">
                  {WEEKDAYS.map((d) => (
                    <div key={d} className="py-1 text-xs font-semibold uppercase text-slate-500">{d}</div>
                  ))}
                  {calendarCells.map((cell) => {
                    if (cell.empty) return <div key={cell.key} aria-hidden />;
                    const value = records[cell.key];
                    const style = getStyle(value);
                    const isSelected = cell.key === selectedDate;
                    const allowed = isDateAllowedForAttendance(cell.date);
                    const label = attendanceStatuses.find((s) => mapStatusCodeToStatus(s.code) === value)?.label || value;
                    return (
                      <button
                        key={cell.key}
                        type="button"
                        onClick={() => {
                          setSelectedDate(cell.key);
                          setIsMenuOpen(false);
                        }}
                        aria-pressed={isSelected}
                        aria-label={`${cell.date.toLocaleDateString('en-US', { day: 'numeric', month: 'long' })}${label ? `, ${label}` : ', not marked'}`}
                        className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-md border p-1 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:min-h-14 ${
                          isSelected
                            ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500'
                            : 'border-gray-200 bg-white hover:bg-slate-50'
                        } ${allowed ? 'text-slate-900' : 'text-slate-400'}`}
                      >
                        <span className={`font-semibold ${cell.key === todayKey ? 'rounded-full bg-indigo-600 px-1.5 text-white' : ''}`}>
                          {cell.day}
                        </span>
                        {value ? (
                          <span className={`rounded px-1 text-[11px] font-semibold ${style.badge}`}>
                            {style.short || String(label).slice(0, 3).toUpperCase()}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-300" aria-hidden>-</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {isLoadingRecords ? (
                  <div className="absolute inset-0 flex items-center justify-center rounded-md bg-white/70">
                    <span className="inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm">
                      <span className={SPINNER} aria-hidden />
                      Loading attendance...
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="mt-3 rounded-lg border border-gray-200 bg-slate-50 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{selectedDateLabel}</p>
                    <p className="text-xs text-slate-600">
                      {selectedStatusLabel ? `Marked: ${selectedStatusLabel}` : 'Not marked'}
                    </p>
                  </div>
                  {isMarking ? (
                    <span className="inline-flex items-center gap-2 text-xs text-slate-600" role="status">
                      <span className={SPINNER} aria-hidden />
                      Saving...
                    </span>
                  ) : null}
                </div>

                {isLoadingStatuses ? (
                  <p className="text-xs text-slate-600">Loading attendance options...</p>
                ) : attendanceStatuses.length === 0 ? (
                  <p className="text-xs text-slate-600">No attendance options are available.</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {mainStatuses.map((s) => {
                      const value = mapStatusCodeToStatus(s.code);
                      const isActive = selectedStatus === value;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => !isActive && markAttendance(selectedDate, value)}
                          disabled={actionsDisabled}
                          aria-pressed={isActive}
                          className={`min-h-11 rounded-md px-4 py-1.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 ${
                            isActive ? getStyle(value).active : `border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`
                          }`}
                        >
                          {s.label || s.code}
                        </button>
                      );
                    })}

                    {otherStatuses.length > 0 ? (
                      <div className="relative" ref={menuRef}>
                        <button
                          type="button"
                          onClick={() => setIsMenuOpen((open) => !open)}
                          disabled={actionsDisabled}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          className={`inline-flex min-h-11 items-center gap-1 rounded-md border px-3 py-1.5 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 ${
                            otherStatuses.some((s) => mapStatusCodeToStatus(s.code) === selectedStatus)
                              ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          More
                          <FiChevronDown className="h-4 w-4" aria-hidden />
                        </button>
                        {isMenuOpen ? (
                          <ul
                            role="menu"
                            className="absolute left-0 z-50 mt-1 w-44 overflow-hidden rounded-md border border-gray-200 bg-white py-1 shadow-lg"
                          >
                            {otherStatuses.map((s) => {
                              const value = mapStatusCodeToStatus(s.code);
                              const isActive = selectedStatus === value;
                              return (
                                <li key={s.id} role="none">
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setIsMenuOpen(false);
                                      if (!isActive) markAttendance(selectedDate, value);
                                    }}
                                    className={`w-full px-3 py-2 text-left text-sm font-semibold focus:outline-none focus-visible:bg-slate-100 ${
                                      isActive ? getStyle(value).soft : 'text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {s.label || s.code}
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )}

                {!selectedAllowed ? (
                  <p className="mt-2 text-xs text-slate-600">{getDateRestrictionMessage(selectedDateObj)}</p>
                ) : null}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default Attendence;
