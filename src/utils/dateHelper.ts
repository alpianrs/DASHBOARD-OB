/**
 * Date & Timezone Helper for Lazuardi GCS Facility Management
 * Timezone standard: Asia/Jakarta (WIB, UTC+7)
 */

const JAKARTA_DATE_FMT = typeof Intl !== 'undefined'
  ? new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  : null;

const JAKARTA_HOUR_FMT = typeof Intl !== 'undefined'
  ? new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      hour: 'numeric',
      hour12: false,
    })
  : null;

const JAKARTA_MINUTE_FMT = typeof Intl !== 'undefined'
  ? new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      minute: 'numeric',
    })
  : null;

const JAKARTA_DISPLAY_FMT = typeof Intl !== 'undefined'
  ? new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
  : null;

const JAKARTA_WEEKDAY_FMT = typeof Intl !== 'undefined'
  ? new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
    })
  : null;

const JAKARTA_WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const STRICT_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns the current date in YYYY-MM-DD format using Asia/Jakarta (WIB) timezone.
 */
export function getJakartaDateString(date: Date = new Date()): string {
  try {
    if (JAKARTA_DATE_FMT) {
      return JAKARTA_DATE_FMT.format(date); // Returns YYYY-MM-DD
    }
  } catch {
    // Fallback below
  }
  const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return local.toISOString().split('T')[0];
}

/**
 * Returns day of week (0 = Sunday/Minggu, 6 = Saturday/Sabtu) in Asia/Jakarta (WIB) timezone.
 */
export function getJakartaDayOfWeek(dateInput?: string | Date | null): number {
  let d: Date;
  if (!dateInput) {
    d = new Date();
  } else if (dateInput instanceof Date) {
    d = dateInput;
  } else {
    const norm = normalizeDateString(dateInput);
    d = STRICT_ISO_DATE_RE.test(norm)
      ? new Date(`${norm}T12:00:00+07:00`)
      : new Date(String(dateInput));
  }
  if (isNaN(d.getTime())) {
    d = new Date();
  }
  try {
    if (JAKARTA_WEEKDAY_FMT) {
      const short = JAKARTA_WEEKDAY_FMT.format(d);
      if (short in JAKARTA_WEEKDAY_MAP) {
        return JAKARTA_WEEKDAY_MAP[short];
      }
    }
  } catch {
    // Fallback below
  }
  const local = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return local.getUTCDay();
}

/**
 * Returns true if the given date (default today in WIB) falls on Saturday (Sabtu) or Sunday (Minggu).
 */
export function isJakartaWeekend(dateInput?: string | Date | null): boolean {
  const day = getJakartaDayOfWeek(dateInput);
  return day === 0 || day === 6;
}

/**
 * Counts Monday–Friday workdays between two YYYY-MM-DD dates (inclusive).
 */
export function countWorkdaysExcludingWeekend(startDateStr: string, endDateStr: string): number {
  const s = normalizeDateString(startDateStr);
  const e = normalizeDateString(endDateStr);
  if (!STRICT_ISO_DATE_RE.test(s) || !STRICT_ISO_DATE_RE.test(e)) return 1;
  const start = new Date(`${s}T12:00:00+07:00`);
  const end = new Date(`${e}T12:00:00+07:00`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 0;

  let count = 0;
  const cur = new Date(start.getTime());
  let guard = 0;
  while (cur <= end && guard < 400) {
    const dow = getJakartaDayOfWeek(cur);
    if (dow !== 0 && dow !== 6) {
      count++;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return count;
}

/**
 * Returns exact month start (YYYY-MM-01) and end date (akhir bulan sebelum ganti bulan, e.g. 28/29/30/31)
 * for any YYYY-MM or YYYY-MM-DD input in Jakarta (WIB) time.
 */
export function getMonthStartAndEnd(dateOrYm?: string | Date | null): {
  yearMonth: string;
  startDate: string;
  endDate: string;
  lastDay: number;
} {
  let ym = '';
  if (!dateOrYm) {
    ym = getJakartaDateString().substring(0, 7);
  } else if (dateOrYm instanceof Date) {
    ym = getJakartaDateString(dateOrYm).substring(0, 7);
  } else {
    const raw = String(dateOrYm).trim();
    if (/^\d{4}-\d{2}$/.test(raw)) {
      ym = raw;
    } else {
      ym = (normalizeDateString(raw) || getJakartaDateString()).substring(0, 7);
    }
  }
  const [y, m] = ym.split('-').map(Number);
  const year = y || Number(getJakartaDateString().substring(0, 4));
  const month = m || 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const yearMonth = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
  return {
    yearMonth,
    startDate: `${yearMonth}-01`,
    endDate: `${yearMonth}-${String(lastDay).padStart(2, '0')}`,
    lastDay,
  };
}

/**
 * Returns current hour (0-23) in Asia/Jakarta (WIB) timezone.
 */
export function getJakartaHour(date: Date = new Date()): number {
  try {
    if (JAKARTA_HOUR_FMT) {
      return parseInt(JAKARTA_HOUR_FMT.format(date), 10);
    }
  } catch {
    // Fallback below
  }
  const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return local.getUTCHours();
}

/**
 * Formats a YYYY-MM-DD date string into Indonesian localized readable date.
 * E.g., "Kamis, 20 Agustus 2026"
 */
export function formatJakartaDisplayDate(dateStr?: string): string {
  if (!dateStr) return '';
  try {
    const [year, month, day] = dateStr.split('-');
    if (!year || !month || !day) return dateStr;
    const dateObj = new Date(Number(year), Number(month) - 1, Number(day));
    if (JAKARTA_DISPLAY_FMT) {
      return JAKARTA_DISPLAY_FMT.format(dateObj);
    }
    return dateStr;
  } catch {
    return dateStr;
  }
}

/**
 * Checks if a MasterTask is active (handling both boolean and string variants).
 */
export function isMasterTaskActive(task: { isActive?: boolean | string }): boolean {
  if (task.isActive === false) return false;
  if (typeof task.isActive === 'string') {
    const s = task.isActive.trim().toUpperCase();
    if (s === 'NONAKTIF' || s === 'TIDAK' || s === 'FALSE' || s === 'OFF' || s === 'NO') {
      return false;
    }
  }
  return true;
}

/**
 * Returns current minute (0-59) in Asia/Jakarta (WIB) timezone.
 */
export function getJakartaMinute(date: Date = new Date()): number {
  try {
    if (JAKARTA_MINUTE_FMT) {
      return parseInt(JAKARTA_MINUTE_FMT.format(date), 10);
    }
  } catch {
    // Fallback below
  }
  const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return local.getUTCMinutes();
}

/**
 * Checks if an incidental task (JobBareng) has expired based on its date.
 * A Job Bareng stays visible throughout the entire day it is scheduled for,
 * and only expires when the date changes (job date is not today) or if explicitly canceled.
 */
export function isJobBarengExpired(job: {
  date?: string;
  timeTarget?: string;
  createdAt?: string;
  status?: string;
}): boolean {
  if (job.status === 'Dibatalkan') {
    return true;
  }

  const today = getJakartaDateString();
  const rawDate = job.date || job.createdAt;
  const jobDate = normalizeDateString(rawDate) || today;

  // If job date is not today (day changed / past date), it is automatically expired so it doesn't pile up
  if (jobDate !== today) {
    return true;
  }

  return false;
}

/**
 * Normalizes any date input (string, Date, timestamp) into YYYY-MM-DD format using Asia/Jakarta (WIB) timezone.
 * Handles ISO timestamps (e.g. 2026-09-02T23:30:00.000Z), DD/MM/YYYY, YYYY-MM-DD, and Date objects.
 * Prevents early-morning (before 07:00 AM WIB) tasks from being misplaced into yesterday due to UTC offset.
 */
export function normalizeDateString(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  if (dateInput instanceof Date) {
    return getJakartaDateString(dateInput);
  }
  const s = String(dateInput).trim();
  if (!s) return '';

  // 1. Ultra-fast path if strictly already YYYY-MM-DD (e.g. "2026-09-03")
  if (s.length === 10 && s[4] === '-' && s[7] === '-' && STRICT_ISO_DATE_RE.test(s)) {
    return s;
  }

  // 2. ISO timestamp or string containing timezone/time indicator:
  // e.g. "2026-09-02T23:30:00.000Z", "2026-09-02T17:00:00.000Z", "2026-09-02T23:45:10Z"
  // CRITICAL: Interpret in Asia/Jakarta (WIB, UTC+7)!
  // If we just split('T'), any timestamp before 07:00 AM WIB yields yesterday in UTC!
  if (s.includes('T') || s.endsWith('Z') || s.includes('+') || s.includes('GMT')) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return getJakartaDateString(d);
    }
  }

  // 3. String starting with YYYY-MM-DD followed by time or space (e.g. "2026-09-03 06:15:00")
  if (/^\d{4}-\d{2}-\d{2}\s/.test(s)) {
    return s.slice(0, 10);
  }

  // 4. Slash separated (e.g. 28/08/2026 or 2026/08/28 or 8/28/2026 or 31/8/2026)
  if (s.includes('/')) {
    const datePart = s.includes(' ') ? s.split(' ')[0].trim() : s;
    const parts = datePart.split('/').map((p) => p.trim());
    if (parts.length === 3) {
      if (parts[2].length === 4) {
        // DD/MM/YYYY or MM/DD/YYYY -> YYYY-MM-DD
        return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      } else if (parts[0].length === 4) {
        // YYYY/MM/DD -> YYYY-MM-DD
        return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
      }
    }
  }

  // 5. Dash separated (e.g. 31-08-2026 or 1-8-2026)
  if (s.includes('-')) {
    const datePart = s.includes(' ') ? s.split(' ')[0].trim() : s;
    const parts = datePart.split('-').map((p) => p.trim());
    if (parts.length === 3) {
      if (parts[2].length === 4) {
        return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      } else if (parts[0].length === 4) {
        return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
      }
    }
  }

  // 6. Generic Date parse fallback
  const fallbackDate = new Date(s);
  if (!isNaN(fallbackDate.getTime())) {
    return getJakartaDateString(fallbackDate);
  }

  return s;
}

/**
 * Compares two dates ignoring formatting differences or timestamp details.
 */
export function isSameDay(date1?: string | Date | null, date2?: string | Date | null): boolean {
  if (!date1 || !date2) return false;
  if (
    typeof date1 === 'string' &&
    typeof date2 === 'string' &&
    date1.length === 10 &&
    date2.length === 10 &&
    date1[4] === '-' &&
    date2[4] === '-' &&
    STRICT_ISO_DATE_RE.test(date1) &&
    STRICT_ISO_DATE_RE.test(date2)
  ) {
    return date1 === date2;
  }
  const d1 = normalizeDateString(date1);
  const d2 = normalizeDateString(date2);
  return d1 !== '' && d1 === d2;
}

