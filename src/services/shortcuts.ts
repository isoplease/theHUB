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
