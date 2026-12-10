import type { DateEventFormat, DateEventItem } from '../types/app';

const DAY_IN_MILLISECONDS = 86_400_000;

export function localDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildDateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isValidDateKey(value: string): boolean {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return candidate.getUTCFullYear() === year
    && candidate.getUTCMonth() === month - 1
    && candidate.getUTCDate() === day;
}

export function calendarDaysRemaining(targetDate: string, today = new Date()): number {
  if (!isValidDateKey(targetDate)) return Number.NaN;
  const [year, month, day] = targetDate.split('-').map(Number);
  const targetUtc = Date.UTC(year, month - 1, day);
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((targetUtc - todayUtc) / DAY_IN_MILLISECONDS);
}

export function calendarDaysElapsedSince(startDate: string, today = new Date()): number {
  const remaining = calendarDaysRemaining(startDate, today);
  if (Number.isNaN(remaining)) return Number.NaN;
  return remaining === 0 ? 0 : -remaining;
}

export function formatTrackedDate(value: string, format: DateEventFormat): string {
  if (!isValidDateKey(value)) return value;
  const [year, month, day] = value.split('-');
  return format === 'mdy' ? `${month}/${day}/${year}` : `${day}/${month}/${year}`;
}

export function sortTrackedDateEvents(events: readonly DateEventItem[]): DateEventItem[] {
  return [...events].sort((left, right) => (
    Number(Boolean(left.indefinite)) - Number(Boolean(right.indefinite))
    || (left.indefinite
      ? right.date.localeCompare(left.date)
      : left.date.localeCompare(right.date))
    || left.createdAt.localeCompare(right.createdAt)
  ));
}

export const MAX_SHARED_DATE_EVENTS = 200;

function isDateEventItem(value: unknown, maxTitleLength: number): value is DateEventItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string'
    && item.id.length > 0
    && item.id.length <= 64
    && typeof item.title === 'string'
    && item.title.trim().length > 0
    && item.title.length <= maxTitleLength
    && typeof item.date === 'string'
    && isValidDateKey(item.date)
    && (item.format === 'dmy' || item.format === 'mdy')
    && (item.indefinite === undefined || typeof item.indefinite === 'boolean')
    && typeof item.createdAt === 'string'
    && item.createdAt.length <= 40;
}

// Data from the shared Firestore document is untrusted: keep only well-formed
// entries, copy only known fields, drop duplicate ids, and cap the list size.
export function sanitizeDateEvents(value: unknown, maxTitleLength: number): DateEventItem[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: DateEventItem[] = [];
  for (const candidate of value) {
    if (result.length >= MAX_SHARED_DATE_EVENTS) break;
    if (!isDateEventItem(candidate, maxTitleLength) || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    result.push({
      id: candidate.id,
      title: candidate.title,
      date: candidate.date,
      format: candidate.format,
      indefinite: candidate.indefinite === true,
      createdAt: candidate.createdAt,
    });
  }
  return result;
}

export interface UpcomingDateEvent {
  readonly event: DateEventItem;
  readonly daysLeft: number;
}

// The nearest dated (not indefinite) event that is today or later; ties keep the
// earlier-created one. Used by the header's "upcoming date" line.
// The header line only shows dates in the next 90 days.
export const UPCOMING_DATE_WINDOW_DAYS = 90;

export function nearestUpcomingDateEvent(
  events: readonly DateEventItem[],
  today = new Date(),
  maxDaysAhead = UPCOMING_DATE_WINDOW_DAYS,
): UpcomingDateEvent | null {
  let nearest: UpcomingDateEvent | null = null;
  for (const event of events) {
    if (event.indefinite) continue;
    const daysLeft = calendarDaysRemaining(event.date, today);
    if (Number.isNaN(daysLeft) || daysLeft < 0 || daysLeft > maxDaysAhead) continue;
    if (!nearest
      || daysLeft < nearest.daysLeft
      || (daysLeft === nearest.daysLeft && event.createdAt < nearest.event.createdAt)) {
      nearest = { event, daysLeft };
    }
  }
  return nearest;
}
