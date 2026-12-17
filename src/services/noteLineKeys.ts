// Hidden Quick Note lines are remembered by their text instead of their line number,
// so the mask moves with the line when lines above it are added or deleted.
// Lines with the same text are told apart by how many came before them ("2:text").

export const MAX_CONCEALED_LINE_KEYS = 500;
const MAX_KEY_TEXT_LENGTH = 2_000;

export function noteLineKeys(lineTexts: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return lineTexts.map((raw) => {
    const text = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_KEY_TEXT_LENGTH);
    const occurrence = (seen.get(text) ?? 0) + 1;
    seen.set(text, occurrence);
    return `${occurrence}:${text}`;
  });
}

export function sanitizeConcealedKeys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const keys = value.filter((item): item is string => (
    typeof item === 'string' && /^\d+:/.test(item) && item.length <= MAX_KEY_TEXT_LENGTH + 12
  ));
  return Array.from(new Set(keys)).slice(0, MAX_CONCEALED_LINE_KEYS);
}

// Converts the old line-number format to text keys using the lines currently shown.
export function keysFromLineIndices(indices: readonly number[], keys: readonly string[]): string[] {
  return Array.from(new Set(indices.filter((index) => index >= 0 && index < keys.length).map((index) => keys[index])));
}
