/**
 * Canvas plumbing shared by the render module: off-screen surfaces that work in a window AND in a
 * worker, feature detection, and deterministic pseudo-randomness.
 *
 * Never touches `document` unless OffscreenCanvas is missing (old Safari) — and only behind a typeof
 * guard, so the module stays importable from workers and from Node (unit tests).
 */

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Surface = OffscreenCanvas | HTMLCanvasElement;

/** Largest side we ever allocate for a cache surface (browsers cap around 16k–32k). */
export const MAX_SURFACE_SIDE = 16384;

/** A new off-screen surface, or null when the platform has none (Node). Size is clamped to >= 1. */
export function createCanvas(w: number, h: number): Surface | null {
  const cw = Math.max(1, Math.min(MAX_SURFACE_SIDE, Math.ceil(Number.isFinite(w) ? w : 1)));
  const ch = Math.max(1, Math.min(MAX_SURFACE_SIDE, Math.ceil(Number.isFinite(h) ? h : 1)));
  try {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(cw, ch);
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = cw;
      c.height = ch;
      return c;
    }
  } catch {
    // Allocation failure (out of memory / size limits): callers fall back to direct drawing.
  }
  return null;
}

/** 2D context of a surface (null-safe). */
export function get2d(c: Surface | null): Ctx2D | null {
  if (!c) return null;
  try {
    return c.getContext('2d') as Ctx2D | null;
  } catch {
    return null;
  }
}

/** Resize a surface (clearing it) only when needed. */
export function ensureSize(c: Surface, w: number, h: number): void {
  const cw = Math.max(1, Math.min(MAX_SURFACE_SIDE, Math.ceil(w)));
  const ch = Math.max(1, Math.min(MAX_SURFACE_SIDE, Math.ceil(h)));
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }
}

/** Free a surface's backing store eagerly (GC may take a while to release GPU memory). */
export function releaseCanvas(c: Surface | null | undefined): void {
  if (!c) return;
  try {
    c.width = 0;
    c.height = 0;
  } catch {
    /* detached / transferred */
  }
}

let filterSupport: boolean | undefined;

/**
 * Whether `ctx.filter = 'blur(..)'` actually blurs. Safari exposes no (or a no-op) filter on 2D
 * contexts, and some OffscreenCanvas implementations ignore it, so we test pixels rather than the
 * property: draw a single white pixel blurred and check that its neighbour received light.
 */
export function supportsCanvasFilter(): boolean {
  if (filterSupport !== undefined) return filterSupport;
  filterSupport = false;
  const ctx = get2d(createCanvas(9, 9));
  if (!ctx || typeof (ctx as { filter?: unknown }).filter !== 'string') return filterSupport;
  try {
    ctx.filter = 'blur(2px)';
    ctx.fillStyle = '#fff';
    ctx.fillRect(4, 4, 1, 1);
    ctx.filter = 'none';
    const px = ctx.getImageData(2, 4, 1, 1).data;
    filterSupport = px[3] > 0;
  } catch {
    filterSupport = false;
  }
  return filterSupport;
}

/** Whether `ctx.letterSpacing` exists (Chrome 99+, Safari 17+). */
export function supportsLetterSpacing(ctx: Ctx2D): boolean {
  return typeof (ctx as { letterSpacing?: unknown }).letterSpacing === 'string';
}

// ---------------------------------------------------------------------------
// Deterministic randomness
// ---------------------------------------------------------------------------

/** FNV-1a 32-bit hash of a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 PRNG → floats in [0, 1). Tiny, fast and good enough for visual jitter. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Film grain
// ---------------------------------------------------------------------------

const NOISE_SIZE = 192;
/** Peak opacity of a grain speck. Triangular distribution → typical deviation ≈ ±2 levels of 255. */
const NOISE_PEAK_ALPHA = 0.028;
let noise: Surface | null | undefined;

/**
 * A static, seamless-enough grain tile: each pixel is a white or black speck whose opacity follows
 * a triangular distribution (sum of two uniforms) centred on 0. Painted with source-over on top of
 * smooth gradients it dithers away 8-bit banding without a visible texture. Deterministic seed, so
 * the preview and every export are identical.
 */
export function noiseTile(): Surface | null {
  if (noise !== undefined) return noise;
  noise = createCanvas(NOISE_SIZE, NOISE_SIZE);
  const ctx = get2d(noise);
  if (!noise || !ctx) return (noise = null);
  try {
    const img = ctx.createImageData(NOISE_SIZE, NOISE_SIZE);
    const d = img.data;
    const rnd = mulberry32(0x9e3779b9);
    for (let i = 0; i < d.length; i += 4) {
      const n = rnd() + rnd() - 1; // triangular in (-1, 1)
      const v = n > 0 ? 255 : 0;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = Math.round(Math.abs(n) * NOISE_PEAK_ALPHA * 255);
    }
    ctx.putImageData(img, 0, 0);
  } catch {
    releaseCanvas(noise);
    noise = null;
  }
  return noise;
}
