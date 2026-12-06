import { isValidDateKey } from './dateTracker.ts';

export const AUTOMATION_FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type AutomationFrequency = typeof AUTOMATION_FREQUENCIES[number];

export interface CalendarAutomation {
  id: string;
  startDate: string;
  day: number;
  color: string;
  frequency: AutomationFrequency;
  name?: string;
}

export type CalendarDayStatus = 'done' | 'missed';

export interface CalendarDayMeta {
  note?: string;
  status?: CalendarDayStatus;
}

export const CALENDAR_AUTOMATIONS_KEY = 'calendar-automations-v1';
export const MAX_DAY_NOTE_LENGTH = 500;
export const MAX_AUTOMATION_NAME_LENGTH = 80;
export const MAX_SHARED_AUTOMATIONS = 100;
export const MAX_SHARED_DAY_META = 1000;

const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function isCalendarAutomation(value: unknown): value is CalendarAutomation {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.id === 'string'
    && item.id.length > 0
    && item.id.length <= 64
    && typeof item.startDate === 'string'
    && isValidDateKey(item.startDate)
    && Number.isInteger(item.day)
    && (item.day as number) >= 1
    && (item.day as number) <= 31
    && typeof item.color === 'string'
    && COLOR_PATTERN.test(item.color)
    && AUTOMATION_FREQUENCIES.includes(item.frequency as AutomationFrequency)
    && (item.name === undefined || (typeof item.name === 'string' && item.name.length <= MAX_AUTOMATION_NAME_LENGTH));
}

// Data from the shared Firestore document is untrusted: keep only well-formed
// entries, copy only known fields, drop duplicate ids, and cap the list size.
export function sanitizeCalendarAutomations(value: unknown): CalendarAutomation[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: CalendarAutomation[] = [];
  for (const candidate of value) {
    if (result.length >= MAX_SHARED_AUTOMATIONS) break;
    if (!isCalendarAutomation(candidate) || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    const name = candidate.name?.trim();
    result.push({
      id: candidate.id,
      startDate: candidate.startDate,
      day: candidate.day,
      color: candidate.color,
      frequency: candidate.frequency,
      ...(name ? { name } : {}),
    });
  }
  return result;
}

export function normalizeCalendarDayMeta(value: unknown): CalendarDayMeta | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as { note?: unknown; status?: unknown };
  const note = typeof candidate.note === 'string' && candidate.note
    ? candidate.note.slice(0, MAX_DAY_NOTE_LENGTH)
    : undefined;
  const status = candidate.status === 'done' || candidate.status === 'missed' ? candidate.status : undefined;
  if (!note && !status) return null;
  return { ...(note ? { note } : {}), ...(status ? { status } : {}) };
}

export function sanitizeCalendarDayMeta(value: unknown): Record<string, CalendarDayMeta> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, CalendarDayMeta> = {};
  let count = 0;
  for (const [key, meta] of Object.entries(value)) {
    if (count >= MAX_SHARED_DAY_META) break;
    if (!isValidDateKey(key)) continue;
    const normalized = normalizeCalendarDayMeta(meta);
    if (!normalized) continue;
    result[key] = normalized;
    count += 1;
  }
  return result;
}

export function automationOccursOn(automation: CalendarAutomation, targetKey: string): boolean {
  if (targetKey < automation.startDate) return false;
  const start = new Date(`${automation.startDate}T12:00:00`);
  const target = new Date(`${targetKey}T12:00:00`);
  const isStartMonth = target.getFullYear() === start.getFullYear()
    && target.getMonth() === start.getMonth();
  if ((automation.frequency === 'daily' || automation.frequency === 'weekly') && !isStartMonth) {
    return false;
  }
  if (automation.frequency === 'daily') return true;
  if (automation.frequency === 'weekly') {
    const startDay = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
    const targetDay = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
    return Math.round((targetDay - startDay) / 86_400_000) % 7 === 0;
  }
  if (automation.frequency === 'yearly' && target.getMonth() !== start.getMonth()) return false;
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return target.getDate() === Math.min(automation.day, lastDay);
}

/** This PC's (local) calendar cycles. */
export function loadCalendarAutomations(): CalendarAutomation[] {
  try {
    const stored = JSON.parse(localStorage.getItem(CALENDAR_AUTOMATIONS_KEY) ?? '[]') as CalendarAutomation[];
    const legacyDefaultNames = new Set([
      'Günlük Döngü', 'Haftalık Döngü', 'Aylık Döngü', 'Yıllık Döngü',
      'Daily Cycle', 'Weekly Cycle', 'Monthly Cycle', 'Yearly Cycle',
    ]);
    return Array.isArray(stored)
      ? stored.map((automation) => ({
          ...automation,
          frequency: automation.frequency ?? 'monthly',
          name: automation.name && !legacyDefaultNames.has(automation.name) ? automation.name : undefined,
        }))
      : [];
  } catch {
    return [];
  }
}
