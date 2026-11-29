/** Project names from imported file names. */

/** Stems that say nothing about the content (clipboard pastes, browser defaults). */
const GENERIC_STEM = /^(image|blob|file|untitled|unknown|clipboard|screenshot|video|download)( ?\(\d+\))?$/i;
const MAX_NAME_CHARS = 80;

/**
 * "Product demo.mp4" → "Product demo". Null when the name is empty or generic ("image.png" from a
 * paste, "blob"), so the caller falls back to a date-based default name.
 */
export function projectNameFromFileName(fileName: string | null | undefined): string | null {
  if (typeof fileName !== 'string') return null;
  const stem = fileName
    .trim()
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stem || GENERIC_STEM.test(stem)) return null;
  const chars = Array.from(stem); // never split a surrogate pair
  return chars.length > MAX_NAME_CHARS ? `${chars.slice(0, MAX_NAME_CHARS - 1).join('').trimEnd()}…` : stem;
}
