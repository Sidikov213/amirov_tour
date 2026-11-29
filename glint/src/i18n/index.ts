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

export type { Locale } from './types';
export { LOCALES } from './types';

const ALL = [common, home, recorder, editor, timeline, inspector, exportNsMessages];
const DICTS: Record<Locale, Dict> = { en: {}, ru: {} };
for (const m of ALL) {
  Object.assign(DICTS.en, m.en);
  Object.assign(DICTS.ru, m.ru);
}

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
