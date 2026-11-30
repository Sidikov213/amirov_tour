/**
 * Minimal i18n: t('ns.key', {param}) with EN/RU, auto-detected from the browser, persisted in localStorage.
 * Fallback chain: current locale → English → the key itself.
 */
import { useSyncExternalStore } from 'react';
import type { Dict, Locale } from './types';
import common from './ns/common';
import home from './ns/home';
import recorder from './ns/recorder';
import editor from './ns/editor';
import timeline from './ns/timeline';
import inspector from './ns/inspector';
import exportNsMessages from './ns/export';
import presets from './ns/presets';

export type { Locale } from './types';
export { LOCALES } from './types';

// `presets` after `inspector`: background preset names (inspector.bg.preset.*) live there.
const ALL = [common, home, recorder, editor, timeline, inspector, exportNsMessages, presets];
const DICTS: Record<Locale, Dict> = { en: {}, ru: {} };
for (const m of ALL) {
  Object.assign(DICTS.en, m.en);
  Object.assign(DICTS.ru, m.ru);
}

/** Short Russian words that must not end a line (a preposition, conjunction or particle hangs otherwise). */
const RU_SHORT = 'с|в|к|и|а|о|у|я|на|по|до|за|из|от|об|не|но|ни|во|со|ко';
const RU_SHORT_RE = new RegExp(`(?<=^|[\\s(«„"—–/])(${RU_SHORT}) `, 'giu');

/**
 * Russian typography for UI strings: a no-break space after short prepositions and conjunctions
 * («с привычными», «и ввод»), between a number and the word after it («0 байт», «14 дней») and before a
 * dash. Applied once to the whole Russian dictionary.
 */
export function typographRu(s: string): string {
  return s
    .replace(RU_SHORT_RE, '$1\u00a0')
    .replace(/(\d|\{(?:count|n|fps|frame|current|s)\}) (?=[а-яё%])/giu, '$1\u00a0')
    .replace(/ (?=[—–] )/g, '\u00a0');
}
for (const k of Object.keys(DICTS.ru)) DICTS.ru[k] = typographRu(DICTS.ru[k]);

const STORAGE_KEY = 'glint.locale';

function detect(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'ru') return saved;
  } catch {
    /* storage unavailable */
  }
  const langs = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  for (const l of langs) {
    const base = (l || '').toLowerCase().split('-')[0];
    if (['ru', 'uk', 'be', 'kk', 'uz', 'ky', 'tg'].includes(base)) return 'ru';
    if (base === 'en') return 'en';
  }
  return 'en';
}

let current: Locale = detect();
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  return current;
}

export function setLocale(l: Locale): void {
  if (l === current) return;
  current = l;
  try {
    localStorage.setItem(STORAGE_KEY, l);
  } catch {
    /* ignore */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export type Params = Record<string, string | number>;

export function t(key: string, params?: Params): string {
  const raw = DICTS[current][key] ?? DICTS.en[key] ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`));
}

/** t() with a fallback for keys no dictionary has (e.g. a data-driven id such as a background preset). */
export function tOr(key: string, fallback: string, params?: Params): string {
  return DICTS[current][key] !== undefined || DICTS.en[key] !== undefined ? t(key, params) : fallback;
}

/**
 * File size in the current locale with binary steps: 195_584 → "191 KB" / "191 КБ",
 * 4_404_019 → "4.2 MB" / "4,2 МБ". At most three integer digits; one decimal below 100.
 */
export function formatBytes(bytes: number): string {
  const units = t('common.units.bytes').split('|');
  let v = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  let i = 0;
  while (Math.round(v) >= 1000 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 || v >= 100 ? 0 : 1;
  const num = new Intl.NumberFormat(current, { maximumFractionDigits: digits }).format(v);
  // No-break space: the number and its unit never wrap apart.
  return `${num}\u00a0${units[i]}`;
}

/** Re-renders the component when the locale changes. */
export function useLocale(): [Locale, (l: Locale) => void] {
  const l = useSyncExternalStore(subscribe, getLocale, getLocale);
  return [l, setLocale];
}

/** Hook returning a `t` bound to the current locale (re-renders on change). */
export function useT(): (key: string, params?: Params) => string {
  useSyncExternalStore(subscribe, getLocale, getLocale);
  return t;
}

/** For tests: all keys present in English but missing in Russian. */
export function missingTranslations(): string[] {
  return Object.keys(DICTS.en).filter((k) => !(k in DICTS.ru));
}
