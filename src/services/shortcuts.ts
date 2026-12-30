export const MAX_SHORTCUT_URL_LENGTH = 2_048;

export interface NormalizedShortcutUrl {
  readonly url: string;
  readonly name: string;
}

export function normalizeShortcutUrl(value: string): NormalizedShortcutUrl | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_SHORTCUT_URL_LENGTH) return null;

  const candidate = /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    return {
      url: parsed.toString(),
      name: parsed.hostname.replace(/^www\./i, '') || parsed.hostname,
    };
  } catch {
    return null;
  }
}

// Swaps two shortcut slots (dragging onto an empty slot moves the shortcut there).
export function swapSlots<T>(slots: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= slots.length || to >= slots.length) return [...slots];
  const next = [...slots];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export const SHORTCUT_STORAGE_KEY = 'thehub-path-shortcuts-v1';
export const SHORTCUT_COUNT_KEY = 'thehub-shortcut-count-v1';
export const MIN_SHORTCUT_COUNT = 3;
export const MAX_SHORTCUT_COUNT = 25;
export const DEFAULT_SHORTCUT_COUNT = 10;

/** Reads the stored number of slots; anything unusable gives the default. */
export function parseShortcutCount(stored: string | null): number {
  if (stored === null || !/^\d{1,3}$/.test(stored)) return DEFAULT_SHORTCUT_COUNT;
  return Math.min(MAX_SHORTCUT_COUNT, Math.max(MIN_SHORTCUT_COUNT, Number(stored)));
}

/**
 * Saved shortcuts that sit in slots beyond the shown number. They are kept, not deleted,
 * and come back when the number is raised again.
 */
export function countHiddenShortcuts(stored: string | null, count: number): number {
  try {
    const parsed: unknown = JSON.parse(stored ?? 'null');
    return Array.isArray(parsed) ? parsed.slice(count, MAX_SHORTCUT_COUNT).filter(Boolean).length : 0;
  } catch {
    return 0;
  }
}

/** Slots per row: as few rows as the width allows, filled evenly (10 slots: 5 + 5, not 8 + 2). */
export function shortcutColumns(count: number, availableWidth: number, slotSize = 36, gap = 4): number {
  const fitting = Math.max(1, Math.floor((availableWidth + gap) / (slotSize + gap)));
  const rows = Math.ceil(count / fitting);
  return Math.ceil(count / rows);
}
