/**
 * The app is graphite only (DESIGN.md): the editor, recorder and export screens have no light theme.
 * The landing switches the document to paper by itself (data-surface="paper"), not through a theme.
 */

/** v1 stored a light/dark preference under this key; it is cleared so nobody is left on a theme that no longer exists. */
const LEGACY_STORAGE_KEY = 'glint.theme';

/** Call once at startup (before first render): drops any v1 light-theme preference and its <html> attribute. */
export function initTheme(): void {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    /* storage unavailable: nothing stored either */
  }
  if (typeof document === 'undefined') return;
  delete document.documentElement.dataset.theme;
}
