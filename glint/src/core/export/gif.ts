/**
 * Animated GIF encoding on top of gifenc, tuned for screen recordings:
 *
 * - Stable palettes. A palette is quantized from one frame and REUSED while it still represents the
 *   content well (mean squared error check on a pixel subsample after mapping). Per-frame palettes
 *   make flat UI colors and gradients shimmer; a single global palette breaks on scene changes (e.g.
 *   a full-screen flash). Rebuilding only when the error jumps gets both right.
 * - Ordered (Bayer 4×4) dithering, which hides gradient banding and — unlike error diffusion — is
 *   temporally stable: a static pixel maps to the same index in every frame.
 * - Delta frames. Pixels whose index didn't change since the previous frame are written as the
 *   transparent index with disposal "do not dispose", so a mostly static screen costs almost nothing
 *   (long transparent runs LZW-compress to a few bytes).
 * - Allocation-free mapping: a persistent RGB565 → index cache (valid while the palette lives) and
 *   reused index buffers; only quantization allocates.
 */
import { GIFEncoder, quantize, type GifEncoderInstance, type GifPalette } from 'gifenc';

/** Palette size for content; one extra slot is reserved as the transparent index. */
const MAX_COLORS = 255;
/** Every SAMPLE_STRIDE-th pixel feeds the palette fitness check (prime → no grid aliasing). */
const SAMPLE_STRIDE = 7;
/** Rebuild the palette when the frame error exceeds base · RELATIVE + ABSOLUTE (squared RGB units). */
const REBUILD_RELATIVE = 1.8;
const REBUILD_ABSOLUTE = 24;
/** Dither amplitude in 8-bit levels (peak to peak ≈ one palette step in a smooth gradient). */
const DITHER_AMPLITUDE = 6;
/** GIF disposal method 1: leave the frame in place (needed for transparent delta frames). */
const DISPOSE_KEEP = 1;

/** 4×4 Bayer matrix, values 0..15. */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export interface GifWriterOptions {
  /** Ordered dithering (default true). */
  dither?: boolean;
  /** 0 = loop forever (default), -1 = play once, n = repeat n times. */
  repeat?: number;
  /** Initial byte capacity of the output stream (grows as needed). */
  initialCapacity?: number;
}

/** Maps RGB to palette indices through a 64k-entry RGB565 cache. */
export class PaletteMapper {
  private pr = new Int32Array(0);
  private pg = new Int32Array(0);
  private pb = new Int32Array(0);
  private n = 0;
  private readonly cache = new Int16Array(65536).fill(-1);

  setPalette(palette: GifPalette): void {
    this.n = Math.min(palette.length, 256);
    this.pr = new Int32Array(this.n);
    this.pg = new Int32Array(this.n);
    this.pb = new Int32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      this.pr[i] = palette[i][0];
      this.pg[i] = palette[i][1];
      this.pb[i] = palette[i][2];
    }
    this.cache.fill(-1);
  }

  get size(): number {
    return this.n;
  }

  /** Nearest palette entry (squared euclidean RGB). */
  nearest(r: number, g: number, b: number): number {
    let best = 0;
    let bestD = Infinity;
    const { pr, pg, pb } = this;
    for (let i = 0; i < this.n; i++) {
      const dr = r - pr[i];
      const dg = g - pg[i];
      const db = b - pb[i];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        best = i;
        if (d === 0) break;
      }
    }
    return best;
  }

  /**
   * Map RGBA pixels (alpha ignored) to indices in `out`. With `dither`, a Bayer offset is added per
   * pixel position before mapping. Returns the mean squared error on a pixel subsample.
   */
  map(rgba: Uint8Array | Uint8ClampedArray, width: number, out: Uint8Array, dither: boolean): number {
    const px = out.length;
    const cache = this.cache;
    const { pr, pg, pb } = this;
    let err = 0;
    let samples = 0;
    let nextSample = 0;
    let x = 0;
    let y = 0;
    for (let i = 0, o = 0; i < px; i++, o += 4) {
      let r = rgba[o];
      let g = rgba[o + 1];
      let b = rgba[o + 2];
      if (dither) {
        // Bayer value 0..15 → offset in [-A/2, A/2).
        const d = ((BAYER4[((y & 3) << 2) | (x & 3)] - 7.5) * DITHER_AMPLITUDE) / 16;
        r = clamp255(r + d);
        g = clamp255(g + d);
        b = clamp255(b + d);
      }
      const key = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
      let idx = cache[key];
      if (idx < 0) {
        // Nearest to the 565 cell's center color, so the result doesn't depend on pixel order.
        idx = this.nearest(((r >> 3) << 3) | 4, ((g >> 2) << 2) | 2, ((b >> 3) << 3) | 4);
        cache[key] = idx;
      }
      out[i] = idx;
      if (i === nextSample) {
        const dr = rgba[o] - pr[idx];
        const dg = rgba[o + 1] - pg[idx];
        const db = rgba[o + 2] - pb[idx];
        err += dr * dr + dg * dg + db * db;
        samples++;
        nextSample += SAMPLE_STRIDE;
      }
      if (++x === width) {
        x = 0;
        y++;
      }
    }
    return samples > 0 ? err / samples : 0;
  }
}

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

export class GifWriter {
  readonly width: number;
  readonly height: number;
  private readonly enc: GifEncoderInstance;
  private readonly mapper = new PaletteMapper();
  private readonly dither: boolean;
  private readonly repeat: number;
  private palette: GifPalette | null = null;
  /** Palette padded with the transparent slot, as written to the file. */
  private filePalette: GifPalette | null = null;
  private transparentIndex = 0;
  private baseError = 0;
  private frames = 0;
  /** True while the global (first) palette is current: frames then need no local color table. */
  private usingGlobal = true;
  private readonly index: Uint8Array;
  private readonly prev: Uint8Array;
  private readonly delta: Uint8Array;
  /** Number of palette (re)builds, for diagnostics/tests. */
  paletteBuilds = 0;

  constructor(width: number, height: number, opts: GifWriterOptions = {}) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    const px = this.width * this.height;
    this.enc = GIFEncoder({ initialCapacity: opts.initialCapacity ?? Math.max(4096, px) });
    this.dither = opts.dither ?? true;
    this.repeat = opts.repeat ?? 0;
    this.index = new Uint8Array(px);
    this.prev = new Uint8Array(px);
    this.delta = new Uint8Array(px);
  }

  get frameCount(): number {
    return this.frames;
  }

  /** Add one RGBA frame (width × height × 4 bytes) shown for `delayMs`. */
  addFrame(rgba: Uint8Array | Uint8ClampedArray, delayMs: number): void {
    if (rgba.length < this.width * this.height * 4) throw new RangeError('GIF frame data is too small');
    let rebuilt = false;
    if (!this.palette) {
      this.buildPalette(rgba);
      rebuilt = true;
    }
    let err = this.mapper.map(rgba, this.width, this.index, this.dither);
    if (!rebuilt && err > this.baseError * REBUILD_RELATIVE + REBUILD_ABSOLUTE) {
      this.buildPalette(rgba);
      rebuilt = true;
      err = this.mapper.map(rgba, this.width, this.index, this.dither);
    }
    if (rebuilt) this.baseError = err;

    const first = this.frames === 0;
    const delay = Math.max(20, Math.round(delayMs));
    if (first || rebuilt) {
      // Full frame (indices aren't comparable across palettes).
      this.enc.writeFrame(this.index, this.width, this.height, {
        palette: this.filePalette,
        delay,
        repeat: this.repeat,
        dispose: DISPOSE_KEEP,
      });
      this.usingGlobal = first;
    } else {
      const T = this.transparentIndex;
      const idx = this.index;
      const prev = this.prev;
      const delta = this.delta;
      for (let i = 0; i < idx.length; i++) delta[i] = idx[i] === prev[i] ? T : idx[i];
      this.enc.writeFrame(delta, this.width, this.height, {
        palette: this.usingGlobal ? null : this.filePalette,
        delay,
        transparent: true,
        transparentIndex: T,
        dispose: DISPOSE_KEEP,
      });
    }
    this.prev.set(this.index);
    this.frames++;
  }

  /** Finish the stream and return the file bytes. */
  finish(): Uint8Array {
    this.enc.finish();
    return this.enc.bytes();
  }

  private buildPalette(rgba: Uint8Array | Uint8ClampedArray): void {
    // gifenc reads `rgba.buffer` as a whole, so hand it a buffer that is exactly this frame.
    const exact = rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength && rgba.byteLength === this.width * this.height * 4;
    const view = exact ? rgba : rgba.slice(0, this.width * this.height * 4);
    let palette = quantize(view, MAX_COLORS, { format: 'rgb565' });
    if (palette.length === 0) palette = [[0, 0, 0]];
    this.palette = palette;
    this.mapper.setPalette(palette);
    this.transparentIndex = palette.length;
    // The transparent slot's color is irrelevant; it is never displayed.
    this.filePalette = palette.concat([[0, 0, 0]]);
    this.paletteBuilds++;
  }
}
