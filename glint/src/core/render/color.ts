/**
 * Tiny colour toolkit for the compositor (no DOM required).
 *
 * Canvas gradients interpolate in UNpremultiplied space in some engines, so fading a colour to the
 * keyword `transparent` (= rgba(0,0,0,0)) produces a grey fringe. We therefore always fade a colour
 * to the SAME rgb with alpha 0, which needs the colour as numbers: hence this parser.
 */
import { createCanvas, get2d } from './canvas';

/** 8-bit channels, alpha in 0..1. */
export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

const BLACK: RGBA = { r: 0, g: 0, b: 0, a: 1 };

const HEX_RE = /^#([0-9a-f]{3,8})$/i;
const RGB_RE = /^rgba?\(\s*([^)]*)\)$/i;

const cache = new Map<string, RGBA | null>();
const CACHE_MAX = 512;

const clampByte = (v: number): number => (v > 0 ? (v < 255 ? v : 255) : 0);
const clampUnit = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

function parseHex(hex: string): RGBA | null {
  const n = hex.length;
  if (n === 3 || n === 4) {
    const c = (i: number) => parseInt(hex[i] + hex[i], 16);
    return { r: c(0), g: c(1), b: c(2), a: n === 4 ? c(3) / 255 : 1 };
  }
  if (n === 6 || n === 8) {
    const c = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    return { r: c(0), g: c(2), b: c(4), a: n === 8 ? c(6) / 255 : 1 };
  }
  return null;
}

/** `rgb(1, 2, 3)`, `rgba(1,2,3,0.5)`, `rgb(1 2 3 / 50%)`, percentages allowed. */
function parseRgbFn(body: string): RGBA | null {
  const parts = body.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const channel = (s: string): number => (s.endsWith('%') ? (parseFloat(s) / 100) * 255 : parseFloat(s));
  const r = channel(parts[0]);
  const g = channel(parts[1]);
  const b = channel(parts[2]);
  let a = 1;
  if (parts.length === 4) a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  if (![r, g, b, a].every(Number.isFinite)) return null;
  return { r: clampByte(Math.round(r)), g: clampByte(Math.round(g)), b: clampByte(Math.round(b)), a: clampUnit(a) };
}

/**
 * Last resort for named colours / hsl() / color(): let a 2D context normalise the string
 * (it serialises colours as `#rrggbb` or `rgba(...)`). Works in workers via OffscreenCanvas.
 */
let probe: ReturnType<typeof get2d> | undefined;
function parseViaCanvas(input: string): RGBA | null {
  if (probe === undefined) probe = get2d(createCanvas(1, 1));
  if (!probe) return null;
  probe.fillStyle = '#010203';
  probe.fillStyle = input;
  const out = probe.fillStyle;
  if (typeof out !== 'string' || out === '#010203') return null; // rejected (or literally that colour, harmless)
  return parseSimple(out);
}

function parseSimple(s: string): RGBA | null {
  const hex = HEX_RE.exec(s);
  if (hex) return parseHex(hex[1]);
  const fn = RGB_RE.exec(s);
  if (fn) return parseRgbFn(fn[1]);
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  return null;
}

/** Parse a CSS colour. Returns null when it cannot be understood. Results are memoised. */
export function parseColor(input: string): RGBA | null {
  if (typeof input !== 'string') return null;
  const key = input.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const parsed = parseSimple(key) ?? parseViaCanvas(key);
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, parsed);
  return parsed;
}

/** Parse or fall back (default: opaque black). */
export function colorOr(input: string, fallback: RGBA = BLACK): RGBA {
  return parseColor(input) ?? fallback;
}

/** `rgba(r,g,b,a)` with the colour's own alpha multiplied by `alpha`. */
export function rgba(c: RGBA, alpha = 1): string {
  const a = Math.round(clampUnit(c.a * alpha) * 1000) / 1000;
  return `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${a})`;
}

/** Linear mix in sRGB (good enough for UI tints). t=0 → a, t=1 → b. */
export function mix(a: RGBA, b: RGBA, t: number): RGBA {
  const u = clampUnit(t);
  return { r: a.r + (b.r - a.r) * u, g: a.g + (b.g - a.g) * u, b: a.b + (b.b - a.b) * u, a: a.a + (b.a - a.a) * u };
}

/** Average of colours (ignores unparsable entries). Null when none parse. */
export function averageColor(colors: readonly string[]): RGBA | null {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (const s of colors) {
    const c = parseColor(s);
    if (!c) continue;
    r += c.r;
    g += c.g;
    b += c.b;
    n++;
  }
  return n ? { r: r / n, g: g / n, b: b / n, a: 1 } : null;
}

/** Relative luminance (WCAG), 0..1. */
export function luminance(c: RGBA): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}
