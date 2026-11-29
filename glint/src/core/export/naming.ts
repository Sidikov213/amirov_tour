/**
 * Download file names: a safe ASCII slug of the project name + local date + extension.
 * Cyrillic is transliterated (many users are Russian-speaking), other scripts with diacritics are
 * folded to ASCII (é → e), and anything left that is not [a-z0-9] becomes a dash.
 */

const FALLBACK_SLUG = 'glint-export';
/** Keep names comfortably below file-system limits once the date and extension are appended. */
const MAX_SLUG_LENGTH = 60;

/** Russian (BGN/PCGN-like, the spelling people type), plus Ukrainian / Belarusian letters. */
const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  є: 'ye', і: 'i', ї: 'yi', ґ: 'g', ў: 'u',
};

/** Latin letters that NFKD does not decompose. */
const SPECIAL_LATIN: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ł: 'l', þ: 'th', ı: 'i' };

/** Transliterate Cyrillic to Latin and fold accents. Output is lowercase. */
export function transliterate(input: string): string {
  const lower = input.toLowerCase();
  let out = '';
  for (const ch of lower) {
    const mapped = CYRILLIC[ch] ?? SPECIAL_LATIN[ch];
    out += mapped !== undefined ? mapped : ch;
  }
  // NFKD splits "é" into "e" + combining accent (U+0300–U+036F), which we then drop.
  return out.normalize('NFKD').replace(/[̀-ͯ]/g, '');
}

/** Lowercase ASCII slug ("Демо: новый релиз!" → "demo-novyy-reliz"). Empty string when nothing usable remains. */
export function slugify(input: string, maxLength = MAX_SLUG_LENGTH): string {
  const slug = transliterate(typeof input === 'string' ? input : '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= maxLength) return slug;
  // Cut at a word boundary when one is reasonably close to the limit.
  const cut = slug.slice(0, maxLength);
  const dash = cut.lastIndexOf('-');
  return (dash >= maxLength * 0.6 ? cut.slice(0, dash) : cut).replace(/-+$/g, '');
}

const pad2 = (n: number): string => (n < 10 ? '0' : '') + n;

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** "my-demo-2026-11-29.mp4". `ext` may be given with or without the leading dot. */
export function fileNameFor(name: string, ext: string, date: Date = new Date()): string {
  const slug = slugify(name) || FALLBACK_SLUG;
  const cleanExt = slugify(String(ext ?? '').replace(/^\.+/, ''), 8);
  const valid = !Number.isNaN(date.getTime());
  // Default project names already carry a date/time ("Recording · Nov 29, 14:05" → "recording-nov-29-14-05"):
  // don't append a second date in that case.
  const hasDateAlready = /(^|-)\d{1,2}-\d{2}$/.test(slug) || /(^|-)20\d{2}(-|$)/.test(slug);
  const base = valid && !hasDateAlready ? `${slug}-${isoDate(date)}` : slug;
  return cleanExt ? `${base}.${cleanExt}` : base;
}
