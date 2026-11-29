/** Small helpers shared by every inspector panel: store access, scaled sliders, hints. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Slider, cx } from '../../../kit';
import { getLocale, t, useT } from '../../../../i18n';
import { useEditor, type DeepPartial } from '../../../../state/editorStore';
import { sourceRangeToOutputRanges, type OutputRange } from '../../../../core/timeline';
import type { Background, Clip, ProjectSettings, ZoomSegment } from '../../../../core/types';
import './inspector.css';

/** Update project settings; consecutive calls with the same key collapse into one undo step. */
export function patchSettings(patch: DeepPartial<ProjectSettings>, key?: string): void {
  useEditor.getState().updateSettings(patch, key ? { coalesceKey: key } : undefined);
}

/** Replace the whole background object (needed to drop stale fields such as presetId). */
export function setBackground(bg: Background, key?: string): void {
  useEditor.getState().mutate(
    (p) => ({ ...p, settings: { ...p.settings, background: bg } }),
    key ? { coalesceKey: key } : undefined,
  );
}

const numberFormats = new Map<string, Intl.NumberFormat>();

/**
 * Locale-aware number (decimal comma in Russian). `maxDigits` fraction digits at most, `minDigits`
 * at least: num(2.06, 1) → "2.1" / "2,1"; num(4, 1, 1) → "4.0" / "4,0".
 * Components that call it re-render on a locale change through useT().
 */
export function num(v: number, maxDigits: number, minDigits = 0): string {
  const locale = getLocale();
  const key = `${locale}:${minDigits}:${maxDigits}`;
  let f = numberFormats.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale === 'ru' ? 'ru-RU' : 'en-US', { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits, useGrouping: false });
    numberFormats.set(key, f);
  }
  return f.format(Number.isFinite(v) ? v : 0);
}

/** Zoom factor / speed label: 2.06 → "2.1×", 0.5 → "0.5×" (ru: "0,5×"). */
export const times = (v: number, digits = 1): string => `${num(v, digits)}×`;

/** Seconds formatter with a localized unit: sec(2.5) → "2.5 s" / "2,5 с". Always `digits` decimals. */
export function useSec(): (v: number, digits?: number) => string {
  const unit = useT()('inspector.unit.s');
  return (v, digits = 1) => `${num(v, digits, digits)} ${unit}`;
}

/** Pick `base.one|few|many|other` by the current locale's plural rules (falls back to `.other`). */
export function plural(base: string, count: number): string {
  let rule = 'other';
  try {
    rule = new Intl.PluralRules(getLocale() === 'ru' ? 'ru-RU' : 'en-US').select(count);
  } catch {
    /* Intl unavailable: keep "other" */
  }
  const key = `${base}.${rule}`;
  const text = t(key, { count });
  return text === key ? t(`${base}.other`, { count }) : text;
}

/**
 * Where a zoom shows up on the OUTPUT timeline (zooms are anchored to source time), exactly like the
 * timeline draws it: the first visible piece. Null when the zoom lies entirely in a cut-out part.
 */
export function zoomOutputRange(clips: Clip[], z: Pick<ZoomSegment, 'start' | 'end'>): OutputRange | null {
  return sourceRangeToOutputRanges(clips, z.start, z.end)[0] ?? null;
}

export const round = (v: number, digits = 3): number => {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
};

interface ScaledSliderProps {
  label: ReactNode;
  /** Stored value. */
  value: number;
  /** Stored-value bounds. */
  min: number;
  max: number;
  /** Display = stored * scale. */
  scale?: number;
  /** Step in display units. */
  step?: number;
  unit?: string;
  decimals?: number;
  onValue: (stored: number) => void;
  defaultValue?: number;
  disabled?: boolean;
  format?: (display: number) => string;
}

/** Slider whose stored unit (fractions) differs from what the user sees (percent, px…). */
export function ScaledSlider({ label, value, min, max, scale = 1, step = 1, unit = '', decimals, onValue, defaultValue, disabled, format }: ScaledSliderProps) {
  const prec = decimals ?? (step < 1 ? (step < 0.1 ? 2 : 1) : 0);
  return (
    <Slider
      label={label}
      value={round(value * scale, 4)}
      min={round(min * scale, 4)}
      max={round(max * scale, 4)}
      step={step}
      defaultValue={defaultValue === undefined ? undefined : defaultValue * scale}
      disabled={disabled}
      format={format ?? ((v) => `${num(v, prec)}${unit}`)}
      onChange={(d) => onValue(Math.min(max, Math.max(min, d / scale)))}
    />
  );
}

export function Hint({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('insp-hint', className)}>{children}</p>;
}

/** Group of related rows inside a Section with a tiny uppercase caption. */
export function Group({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx('insp-group', className)}>
      {title && <div className="insp-group__title">{title}</div>}
      {children}
    </div>
  );
}

/** Wraps controls that are inactive (e.g. webcam disabled): dims them and removes them from the tab order. */
export function Dimmed({ off, children }: { off: boolean; children: ReactNode }) {
  return (
    <div className={cx('insp-dimmed', off && 'is-off')} inert={off}>
      {children}
    </div>
  );
}

/** Max length of an in-memory thumbnail cache. */
const CACHE_LIMIT = 32;

export function makeCache<V>() {
  const map = new Map<string, V>();
  return {
    get: (k: string) => map.get(k),
    set: (k: string, v: V) => {
      map.delete(k);
      map.set(k, v);
      if (map.size > CACHE_LIMIT) map.delete(map.keys().next().value as string);
    },
  };
}

/** requestAnimationFrame loop that stops when unmounted or when the user prefers reduced motion. */
export function useRafLoop(fn: (ms: number) => void, enabled = true): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    const tick = (ms: number) => {
      ref.current(ms);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [enabled]);
}

export function useReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setR(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return r;
}
