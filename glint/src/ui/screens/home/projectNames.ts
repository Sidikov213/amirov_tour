/** Naming for duplicated projects: "X" → "X (copy)" → "X (copy 2)" …, never "X (copy) (copy)". */
import { LOCALES } from '../../../i18n';
import homeMessages from '../../../i18n/ns/home';

const COPY_KEYS = ['home.lib.copyName', 'home.lib.copyNameN'] as const;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * One regex per copy template and UI language, capturing the original name: a project duplicated
 * while the UI was in Russian must still be recognised as a copy after switching to English.
 */
const COPY_PATTERNS: RegExp[] = LOCALES.flatMap((locale) =>
  COPY_KEYS.map((key) => homeMessages[locale][key] ?? '')
    .filter((tpl) => tpl.includes('{name}'))
    .map((tpl) => new RegExp(`^${escapeRe(tpl).replace(escapeRe('{name}'), '(.+?)').replace(escapeRe('{n}'), '\\d+')}$`)),
);

/** The name a copy was made from ("Demo (copy 3)" → "Demo"); other names are returned unchanged. */
export function stripCopySuffix(name: string): string {
  let base = name.trim();
  for (let changed = true; changed; ) {
    changed = false;
    for (const re of COPY_PATTERNS) {
      const m = re.exec(base);
      if (m?.[1]?.trim()) {
        base = m[1].trim();
        changed = true;
        break;
      }
    }
  }
  return base;
}

/**
 * The first free copy name for `name`. `format(base, n)` renders copy number n (1 = the plain
 * "(copy)" form); `taken` holds the names already in the library.
 */
export function copyName(name: string, taken: ReadonlySet<string>, format: (base: string, n: number) => string): string {
  const base = stripCopySuffix(name);
  for (let n = 1; ; n++) {
    const candidate = format(base, n);
    if (!taken.has(candidate)) return candidate;
  }
}
