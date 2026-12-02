export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

const MAX_MONETARY_AMOUNT = 999_999_999_999.99;
const NINETY_DAYS_MS = 90 * 86_400_000;
const FIVE_MINUTES_MS = 5 * 60_000;

const SHORT_MONTH_LABELS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

/**
 * Rounds a monetary number to 2 decimal places (cents) to avoid IEEE-754 floating-point drift.
 */
export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const rounded = sign * (Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100);
  return rounded === 0 ? 0 : rounded;
}

/**
 * Formats a numeric value into Brazilian Real currency (R$).
 */
export function formatBrl(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundCurrency(value));
}

/**
 * Formats a numeric amount into an editable pt-BR decimal string (e.g. "64,90").
 */
export function formatBrlInput(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '';
  return roundCurrency(value).toFixed(2).replace('.', ',');
}

/**
 * Parses a user-entered currency string (pt-BR or international decimal format)
 * into a positive number rounded to 2 decimal places, or null if invalid.
 */
export function parseBrlInputOrNull(raw: string): number | null {
  const cleaned = raw.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!cleaned || /[^0-9.,]/.test(cleaned)) return null;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  let normalized: string;

  if (hasComma && hasDot) {
    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');
    if (lastComma > lastDot) {
      // pt-BR format: 1.234,56
      const [intPart, decPart, ...rest] = cleaned.split(',');
      if (rest.length > 0 || !decPart || !/^\d+$/.test(decPart)) return null;
      if (!/^\d{1,3}(\.\d{3})+$/.test(intPart)) return null;
      normalized = `${intPart.replace(/\./g, '')}.${decPart}`;
    } else {
      // en-US format: 1,234.56
      const [intPart, decPart, ...rest] = cleaned.split('.');
      if (rest.length > 0 || !decPart || !/^\d+$/.test(decPart)) return null;
      if (!/^\d{1,3}(,\d{3})+$/.test(intPart)) return null;
      normalized = `${intPart.replace(/,/g, '')}.${decPart}`;
    }
  } else if (hasComma) {
    const parts = cleaned.split(',');
    if (parts.length !== 2) return null;
    const [intPart, decPart] = parts;
    if (!decPart || !/^\d*$/.test(intPart) || !/^\d+$/.test(decPart)) return null;
    normalized = `${intPart || '0'}.${decPart}`;
  } else if (hasDot) {
    const parts = cleaned.split('.');
    if (parts.length > 2) {
      // Multiple dots: valid pt-BR thousands grouping (e.g. 1.200.000)
      if (!/^[1-9]\d{0,2}(\.\d{3})+$/.test(cleaned)) return null;
      normalized = cleaned.replace(/\./g, '');
    } else {
      const [intPart, decPart] = parts;
      if (!decPart || !/^\d*$/.test(intPart) || !/^\d+$/.test(decPart)) return null;
      // Single dot with 3 trailing digits and non-zero integer part (e.g. 1.200) -> thousands
      if (decPart.length === 3 && /^[1-9]\d{0,2}$/.test(intPart)) {
        normalized = `${intPart}${decPart}`;
      } else {
        normalized = `${intPart || '0'}.${decPart}`;
      }
    }
  } else {
    normalized = cleaned;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;

  const rounded = roundCurrency(parsed);
  if (!Number.isFinite(rounded) || rounded <= 0 || rounded > MAX_MONETARY_AMOUNT) {
    return null;
  }
  return rounded;
}

/**
 * Parses a user-entered currency string (pt-BR or international format)
 * into a positive rounded number, returning 0 if invalid.
 */
export function parseBrlInput(raw: string): number {
  return parseBrlInputOrNull(raw) ?? 0;
}

/**
 * Formats a Date, epoch ms timestamp, or ISO string into YYYY-MM-DD in America/Sao_Paulo.
 * Falls back to current America/Sao_Paulo date when given an invalid date.
 */
export function toSaoPauloDateString(timestampMs?: number | Date | string): string {
  let date: Date;
  if (timestampMs === undefined) {
    date = new Date();
  } else if (timestampMs instanceof Date) {
    date = timestampMs;
  } else if (typeof timestampMs === 'number') {
    date = Number.isFinite(timestampMs) ? new Date(timestampMs) : new Date(Number.NaN);
  } else {
    date = new Date(timestampMs);
  }

  if (Number.isNaN(date.getTime())) {
    date = new Date();
  }

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to local clock if Intl timezone data is unavailable
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns the current month key (YYYY-MM) in America/Sao_Paulo.
 */
export function getCurrentMonthKey(now?: Date): string {
  return toSaoPauloDateString(now).slice(0, 7);
}

/**
 * Shifts a YYYY-MM month key by monthOffset months without timezone/DST drift.
 */
export function shiftMonthKey(monthKey: string, monthOffset: number): string {
  const match = monthKey.trim().match(/^(\d{4})-(\d{2})/);
  const base = match
    ? { year: Number(match[1]), month: Number(match[2]) }
    : (() => {
        const [y, m] = getCurrentMonthKey().split('-').map(Number);
        return { year: y, month: m };
      })();

  if (base.month < 1 || base.month > 12) {
    return getCurrentMonthKey();
  }

  const totalMonths = base.year * 12 + (base.month - 1) + monthOffset;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
}

/**
 * Returns the previous month key (YYYY-MM) for a given YYYY-MM string.
 */
export function getPreviousMonthKey(monthKey: string): string {
  return shiftMonthKey(monthKey, -1);
}

/**
 * Formats a YYYY-MM (or YYYY-MM-DD / MM) key into a capitalized pt-BR short month label ("Jan".."Dez").
 */
export function formatShortMonthLabel(monthKey: string): string {
  const trimmed = monthKey.trim();
  const ymMatch = trimmed.match(/^\d{4}-(\d{1,2})(?:-\d{1,2})?$/);
  const monthNum = ymMatch
    ? Number(ymMatch[1])
    : /^\d{1,2}$/.test(trimmed)
      ? Number(trimmed)
      : Number.NaN;

  if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
    return trimmed;
  }
  return SHORT_MONTH_LABELS[monthNum - 1];
}

function shiftIsoDateDays(isoDate: string, deltaDays: number): string | null {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const shifted = new Date(Date.UTC(year, month - 1, day, 12, 0, 0) + deltaDays * 86_400_000);
  if (Number.isNaN(shifted.getTime())) return null;
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats an ISO date string (YYYY-MM-DD) into a timeline day header:
 * "Hoje", "Ontem", or "dd mmm" (e.g. "20 nov").
 */
export function formatRelativeDayHeader(dateStr: string, todayStr?: string): string {
  if (!dateStr?.trim()) return 'Sem data';

  const cleanDate = dateStr.trim().split('T')[0];
  const resolvedToday = todayStr?.trim()
    ? todayStr.trim().split('T')[0]
    : toSaoPauloDateString();

  if (cleanDate === resolvedToday) return 'Hoje';

  const yesterday = shiftIsoDateDays(resolvedToday, -1);
  if (yesterday && cleanDate === yesterday) return 'Ontem';

  const match = cleanDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return cleanDate;

  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return cleanDate;
  }

  return `${String(day).padStart(2, '0')} ${SHORT_MONTH_LABELS[month - 1].toLowerCase()}`;
}

/**
 * Validates a client-supplied notification epoch-ms timestamp,
 * rejecting values older than 90 days or more than 5 minutes in the future.
 */
export function isValidPostedAt(postedAt: number, nowMs = Date.now()): boolean {
  if (!Number.isFinite(postedAt) || !Number.isFinite(nowMs) || postedAt <= 0) {
    return false;
  }
  const minAllowed = nowMs - NINETY_DAYS_MS;
  const maxAllowed = nowMs + FIVE_MINUTES_MS;
  return postedAt >= minAllowed && postedAt <= maxAllowed;
}
