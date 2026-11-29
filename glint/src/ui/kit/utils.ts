/**
 * Small, dependency-free helpers shared by the UI kit. Pure functions only (unit-tested in node).
 */

/** Joins truthy class names: cx('a', cond && 'b', undefined) → 'a b'. */
export function cx(...parts: Array<string | false | null | undefined | 0>): string {
  let out = '';
  for (const p of parts) {
    if (!p) continue;
    out = out ? `${out} ${p}` : p;
  }
  return out;
}

export function clampNum(v: number, min: number, max: number): number {
  if (Number.isNaN(v)) return min;
  if (min > max) return min;
  return v < min ? min : v > max ? max : v;
}

/** Number of decimals implied by a step (0.01 → 2, 1 → 0, 0.25 → 2, 1e-3 → 3). */
export function stepPrecision(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const s = String(step);
  const e = s.indexOf('e-');
  if (e >= 0) return Number(s.slice(e + 2));
  const dot = s.indexOf('.');
  return dot >= 0 ? s.length - dot - 1 : 0;
}

/**
 * Snaps `v` to the grid `min + k·step`, clamps into [min, max] and removes float noise
 * (0.1 + 0.2 → 0.3) by rounding to the step's precision.
 */
export function snapToStep(v: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(v)) return clampNum(min, min, max);
  const clamped = clampNum(v, min, max);
  if (!Number.isFinite(step) || step <= 0) return clamped;
  let k = Math.round((clamped - min) / step);
  // When (max - min) is not a multiple of step, rounding up can overshoot max: use the last grid
  // point inside the range instead (same rule as <input type="range">).
  if (min + k * step > max + 1e-9) k -= 1;
  const p = Math.max(stepPrecision(step), stepPrecision(min));
  const rounded = Number((min + k * step).toFixed(Math.min(p, 10)));
  return clampNum(rounded, min, max);
}

/** Fraction of `v` within [min, max] in 0..1 (0 when the range is empty). */
export function fractionOf(v: number, min: number, max: number): number {
  const span = max - min;
  if (!(span > 0) || !Number.isFinite(v)) return 0;
  return clampNum((v - min) / span, 0, 1);
}

/**
 * Parses user-typed numbers leniently: accepts "1,5" (comma decimal), surrounding spaces and a trailing
 * unit ("12px", "50 %", "1.5s"). Returns null when nothing numeric is found.
 */
export function parseNumberInput(text: string): number | null {
  const m = /^\s*([-+−]?\d*(?:[.,]\d+)?|[-+−]?\d+[.,]?)\s*[a-z%°×x]*\s*$/i.exec(text);
  if (!m || m[1] === '' || m[1] === '-' || m[1] === '+') return null;
  const n = Number(m[1].replace(',', '.').replace('−', '-'));
  return Number.isFinite(n) ? n : null;
}

/** Formats a number with at most `precision` decimals, dropping trailing zeros (1.50 → "1.5"). */
export function formatNumber(v: number, precision: number): string {
  if (!Number.isFinite(v)) return '0';
  const fixed = v.toFixed(Math.max(0, Math.min(precision, 10)));
  if (fixed.indexOf('.') < 0) return fixed === '-0' ? '0' : fixed;
  const trimmed = fixed.replace(/\.?0+$/, '');
  return trimmed === '-0' ? '0' : trimmed;
}

/** True on Apple platforms (used for ⌘ vs Ctrl in shortcuts). Safe in node. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const p = nav.userAgentData?.platform ?? nav.platform ?? '';
  return /mac|iphone|ipad|ipod/i.test(p);
}

const KEY_SYMBOLS_MAC: Record<string, string> = {
  mod: '⌘',
  cmd: '⌘',
  meta: '⌘',
  ctrl: '⌃',
  control: '⌃',
  alt: '⌥',
  option: '⌥',
  shift: '⇧',
};

const KEY_SYMBOLS_ANY: Record<string, string> = {
  enter: '↵',
  return: '↵',
  esc: 'Esc',
  escape: 'Esc',
  space: 'Space',
  backspace: '⌫',
  delete: 'Del',
  del: 'Del',
  tab: 'Tab',
  up: '↑',
  arrowup: '↑',
  down: '↓',
  arrowdown: '↓',
  left: '←',
  arrowleft: '←',
  right: '→',
  arrowright: '→',
  plus: '+',
};

/**
 * Splits a shortcut like "Mod+Shift+Z" into display keys for the current platform:
 * mac → ['⌘', '⇧', 'Z'], others → ['Ctrl', 'Shift', 'Z'].
 */
export function shortcutKeys(shortcut: string, apple = isApplePlatform()): string[] {
  if (!shortcut) return [];
  // "+" alone (or a trailing "++") is the plus key itself.
  const parts = shortcut === '+' ? ['+'] : shortcut.split(/\+(?!$)/).map((s) => s.trim()).filter(Boolean);
  return parts.map((raw) => {
    const k = raw.toLowerCase();
    if (apple && k in KEY_SYMBOLS_MAC) return KEY_SYMBOLS_MAC[k];
    if (!apple) {
      if (k === 'mod' || k === 'ctrl' || k === 'control') return 'Ctrl';
      if (k === 'cmd' || k === 'meta') return 'Win';
      if (k === 'alt' || k === 'option') return 'Alt';
      if (k === 'shift') return 'Shift';
    }
    if (k in KEY_SYMBOLS_ANY) return KEY_SYMBOLS_ANY[k];
    return raw.length === 1 ? raw.toUpperCase() : raw;
  });
}

/**
 * Checks a File against an <input accept> string: ".png,image/*,video/webm".
 * Empty / missing accept matches everything.
 */
export function fileMatchesAccept(file: { name: string; type: string }, accept: string | undefined): boolean {
  if (!accept || !accept.trim()) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  return accept
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .some((rule) => {
      if (rule.startsWith('.')) return name.endsWith(rule);
      if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1));
      return type === rule;
    });
}
