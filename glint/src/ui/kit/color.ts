/**
 * Color parsing/formatting for ColorInput. Accepts #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba()
 * (comma or space syntax, alpha as 0..1 or %). Pure, unit-tested.
 */

export interface RGBA {
  r: number; // 0..255
  g: number;
  b: number;
  a: number; // 0..1
}

export type ColorFormat = 'hex' | 'rgba';

function clamp255(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function parseHex(s: string): RGBA | null {
  const h = s.slice(1);
  if (!/^[0-9a-f]+$/i.test(h)) return null;
  if (h.length === 3 || h.length === 4) {
    const [r, g, b, a] = h.split('').map((c) => parseInt(c + c, 16));
    return { r, g, b, a: h.length === 4 ? a / 255 : 1 };
  }
  if (h.length === 6 || h.length === 8) {
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }
  return null;
}

function parseChannel(tok: string): number | null {
  const pct = tok.endsWith('%');
  const n = Number(pct ? tok.slice(0, -1) : tok);
  if (!Number.isFinite(n)) return null;
  return pct ? (n / 100) * 255 : n;
}

function parseAlpha(tok: string): number | null {
  const pct = tok.endsWith('%');
  const n = Number(pct ? tok.slice(0, -1) : tok);
  if (!Number.isFinite(n)) return null;
  return clamp01(pct ? n / 100 : n);
}

function parseRgbFn(s: string): RGBA | null {
  const m = /^rgba?\(\s*([^)]*)\)$/i.exec(s);
  if (!m) return null;
  // Supports "r, g, b, a", "r, g, b", "r g b" and "r g b / a".
  let body = m[1].trim();
  const slash = body.split('/');
  if (slash.length > 2) return null;
  let alphaTok: string | undefined;
  if (slash.length === 2) {
    body = slash[0].trim();
    alphaTok = slash[1].trim();
  }
  const toks = body.includes(',') ? body.split(',').map((t) => t.trim()) : body.split(/\s+/);
  if (alphaTok !== undefined) {
    if (toks.length !== 3) return null;
    toks.push(alphaTok);
  }
  if (toks.length !== 3 && toks.length !== 4) return null;
  const r = parseChannel(toks[0]);
  const g = parseChannel(toks[1]);
  const b = parseChannel(toks[2]);
  const a = toks.length === 4 ? parseAlpha(toks[3]) : 1;
  if (r === null || g === null || b === null || a === null) return null;
  return { r: clamp255(r), g: clamp255(g), b: clamp255(b), a };
}

/** Parses a CSS color string (hex or rgb[a]); returns null when unsupported/invalid. */
export function parseColor(input: string): RGBA | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  // The text field's own display format: "#FFFFFF · 18%" (hex + opacity).
  const shown = /^#?([0-9a-f]{3}|[0-9a-f]{6})\s*·\s*(\d+(?:[.,]\d+)?)\s*%$/.exec(s);
  if (shown) {
    const c = parseHex('#' + shown[1]);
    const pct = Number(shown[2].replace(',', '.'));
    return c && Number.isFinite(pct) ? { ...c, a: clamp01(pct / 100) } : null;
  }
  if (s.startsWith('#')) return parseHex(s);
  if (s.startsWith('rgb')) return parseRgbFn(s);
  // Bare hex typed without "#": "ff7a59".
  if (/^[0-9a-f]{3,8}$/.test(s)) return parseHex('#' + s);
  return null;
}

/** Detects which format a value string is written in (rgba() stays rgba() after edits). */
export function colorFormatOf(input: string): ColorFormat {
  return /^\s*rgba?\(/i.test(input) || input.includes('·') ? 'rgba' : 'hex';
}

function hex2(n: number): string {
  return clamp255(n).toString(16).padStart(2, '0');
}

/** "#rrggbb" ignoring alpha — what <input type="color"> understands. */
export function toHex6(c: RGBA): string {
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
}

/** Rounds alpha to 3 decimals, avoiding float noise in serialized values. */
function roundAlpha(a: number): number {
  return Math.round(clamp01(a) * 1000) / 1000;
}

/** Serializes in the requested format: hex → #rrggbb / #rrggbbaa; rgba → rgba(r, g, b, a). */
export function formatColor(c: RGBA, format: ColorFormat = 'hex'): string {
  const a = roundAlpha(c.a);
  if (format === 'rgba') {
    return a >= 1
      ? `rgb(${clamp255(c.r)}, ${clamp255(c.g)}, ${clamp255(c.b)})`
      : `rgba(${clamp255(c.r)}, ${clamp255(c.g)}, ${clamp255(c.b)}, ${a})`;
  }
  return a >= 1 ? toHex6(c) : `${toHex6(c)}${hex2(a * 255)}`;
}

/** Display text for the text field: upper-case hex ("#FF7A59", "#FF7A5980") or normalized rgba(). */
export function displayColor(value: string): string {
  const c = parseColor(value);
  if (!c) return value;
  const hex = toHex6(c).toUpperCase();
  // Translucent colors read as hex + opacity ("#FFFFFF · 18%"), never as a raw CSS rgba() value.
  const a = roundAlpha(c.a);
  return a >= 1 ? hex : `${hex} · ${Math.round(a * 100)}%`;
}

/** Equality on parsed channels (so "#fff" equals "#FFFFFF" and "rgb(255,255,255)"). */
export function sameColor(a: string, b: string): boolean {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return a.trim().toLowerCase() === b.trim().toLowerCase();
  return ca.r === cb.r && ca.g === cb.g && ca.b === cb.b && Math.abs(ca.a - cb.a) < 0.002;
}

/** Relative luminance (WCAG) for picking a readable check-mark color on a swatch. */
export function luminance(c: RGBA): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

export type ColorName =
  | 'transparent'
  | 'white'
  | 'gray'
  | 'black'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'pink';

export interface ColorDescription {
  name: ColorName;
  /** Light / dark variant ("light orange", "dark gray"); null for the plain hue. */
  tone: 'light' | 'dark' | null;
  /** Opacity in whole percent (100 = opaque). */
  opacity: number;
}

/** Hue buckets (upper bound in degrees, exclusive); anything ≥ 345° wraps back to red. */
const HUES: ReadonlyArray<[number, ColorName]> = [
  [10, 'red'],
  [40, 'orange'],
  [70, 'yellow'],
  [165, 'green'],
  [195, 'cyan'],
  [255, 'blue'],
  [290, 'purple'],
  [345, 'pink'],
  [360, 'red'],
];

/**
 * A coarse human name for a color, so preset swatches can be announced as "light orange" or
 * "white, 18% opacity" (localized by the caller) instead of "#ffe2d6" / "rgba(255,255,255,0.18)".
 */
export function describeColor(c: RGBA): ColorDescription {
  const opacity = Math.round(c.a * 100);
  if (opacity === 0) return { name: 'transparent', tone: null, opacity: 0 };
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const l = (max + min) / 2;
  if (chroma < 0.1) {
    if (l > 0.9) return { name: 'white', tone: null, opacity };
    if (l < 0.13) return { name: 'black', tone: null, opacity };
    return { name: 'gray', tone: l > 0.65 ? 'light' : l < 0.35 ? 'dark' : null, opacity };
  }
  let h: number;
  if (max === r) h = ((g - b) / chroma + 6) % 6;
  else if (max === g) h = (b - r) / chroma + 2;
  else h = (r - g) / chroma + 4;
  const deg = h * 60;
  const name = HUES.find(([end]) => deg < end)?.[1] ?? 'red';
  return { name, tone: l > 0.8 ? 'light' : l < 0.3 ? 'dark' : null, opacity };
}
