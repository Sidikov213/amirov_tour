/** Locale-aware number formatting for timeline labels. */
import { getLocale, t } from '../../../../i18n';

const cache = new Map<string, Intl.NumberFormat>();

function nf(maxFrac: number): Intl.NumberFormat {
  const key = `${getLocale()}:${maxFrac}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(getLocale() === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: maxFrac });
    cache.set(key, f);
  }
  return f;
}

/** 2 → "2×", 0.25 → "0.25×" (ru: "0,25×"). */
export function formatSpeed(s: number): string {
  return `${nf(2).format(s)}×`;
}

/** 1.8 → "1.8×" (zoom factor). */
export function formatScale(s: number): string {
  return `${nf(1).format(s)}×`;
}

/** Duration readout: 2.45 → "2.4s" / "2,4 с". */
export function formatDuration(sec: number): string {
  const v = Math.max(0, sec);
  return t('timeline.seconds', { n: nf(v < 10 ? 1 : 0).format(Math.floor(v * 10 + 1e-6) / 10) });
}
