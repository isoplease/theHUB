import { invoke } from '@tauri-apps/api/core';
import { isSafeFontFamily } from './board';

// Fonts every Windows PC has, used if the installed list cannot be read.
const FALLBACK_FONTS = ['Arial', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Georgia', 'Segoe Print', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let fontsPromise: Promise<string[]> | null = null;

/** Installed font families (read once per window, then cached). */
export function loadSystemFonts(): Promise<string[]> {
  fontsPromise ??= (isTauri() ? invoke<string[]>('list_system_fonts') : Promise.resolve([]))
    .then((fonts) => {
      const safe = fonts.filter(isSafeFontFamily);
      return safe.length > 0 ? safe : FALLBACK_FONTS;
    })
    .catch(() => FALLBACK_FONTS);
  return fontsPromise;
}

/** CSS font-family value for a stored family name (names are validated, so quoting is safe). */
export function cssFontFamily(family: string | undefined): string | undefined {
  return family && isSafeFontFamily(family) ? `"${family}", "Segoe UI", sans-serif` : undefined;
}
