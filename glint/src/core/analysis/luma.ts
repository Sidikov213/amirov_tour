/**
 * OWNER: agent "analysis".
 * PURE pixel-buffer helpers for motion analysis (no DOM, no WebCodecs — unit-testable in node).
 *
 * Decoded video frames usually live in a YUV format whose first plane IS the luminance we analyze.
 * Reading that plane with VideoFrame.copyTo and box-averaging it down to ~160 px wide is several times
 * cheaper than drawing the frame on a canvas, mip-mapping it down and reading the RGBA pixels back
 * (which costs ~20 ms per 1080p frame without GPU canvas acceleration), and it yields luma directly.
 */

/** Pixel layout of a plane handed to {@link downscaleLuma}. */
export type PlaneKind =
  /** 8-bit luma (plane 0 of I420/I422/I444/NV12 and their alpha variants). */
  | 'y8'
  /** 10/12-bit luma stored in 16-bit little-endian words (the P10/P12 formats). */
  | 'y16'
  /** 4 bytes per pixel, R G B A order (RGBA / RGBX). */
  | 'rgba'
  /** 4 bytes per pixel, B G R A order (BGRA / BGRX). */
  | 'bgra';

export interface PlaneSource {
  kind: PlaneKind;
  /** Raw bytes; the plane starts at `offset`. */
  data: Uint8Array;
  offset: number;
  /** Bytes per row. */
  stride: number;
  /** Size of the region to read, in pixels. */
  width: number;
  height: number;
  /** Bits per sample for 'y16' (10 or 12). Ignored otherwise. */
  bitDepth?: number;
  /**
   * YUV planes only: true when luma uses the full 0..max range. Limited range (the video default, 16..235
   * at 8 bits) is stretched to 0..255 so thresholds mean the same thing as for RGB-derived luma.
   */
  fullRange?: boolean;
}

/** Cached per-geometry lookup tables (frames of one video share a geometry). */
interface Tables {
  srcW: number;
  outW: number;
  /** Output column gx covers source columns [xStart[gx], xStart[gx + 1]). */
  xStart: Int32Array;
  /** Running sums of the output row being accumulated. */
  acc: Float64Array;
}

let tables: Tables | null = null;

function tablesFor(srcW: number, outW: number): Tables {
  if (tables && tables.srcW === srcW && tables.outW === outW) return tables;
  // Source column x belongs to output column floor(x · outW / srcW), so output column gx starts at
  // ceil(gx · srcW / outW): every output column gets ⌊srcW/outW⌋ or ⌈srcW/outW⌉ source columns.
  const xStart = new Int32Array(outW + 1);
  for (let gx = 0; gx <= outW; gx++) xStart[gx] = Math.min(srcW, Math.ceil((gx * srcW) / outW));
  tables = { srcW, outW, xStart, acc: new Float64Array(outW) };
  return tables;
}

/**
 * Linear map from a raw sample value to 0..255 full-range luma: `out = (v - bias) · gain`.
 * 8-bit limited range is 16..235; 10/12-bit limited range is the same scaled by 4/16.
 */
function levels(kind: PlaneKind, bitDepth: number, fullRange: boolean): { bias: number; gain: number } {
  if (kind === 'rgba' || kind === 'bgra') return { bias: 0, gain: 1 };
  const depth = kind === 'y16' ? Math.min(16, Math.max(9, Math.round(bitDepth))) : 8;
  const max = 2 ** depth - 1;
  if (fullRange) return { bias: 0, gain: 255 / max };
  const k = 2 ** (depth - 8);
  return { bias: 16 * k, gain: 255 / (219 * k) };
}

/**
 * Box-filter `src` down to an outW×outH full-range luma image written into `out` (length ≥ outW·outH).
 * Each output pixel is the mean of the source pixels that map onto it, so a feature smaller than one
 * output pixel (a 2 px caret at 1/12 scale) still moves the value instead of being skipped.
 * Returns false (leaving `out` untouched) when the inputs are inconsistent.
 */
export function downscaleLuma(src: PlaneSource, out: Uint8Array, outW: number, outH: number): boolean {
  const { kind, data, offset, stride } = src;
  const srcW = Math.floor(src.width);
  const srcH = Math.floor(src.height);
  if (!(srcW > 0 && srcH > 0 && outW > 0 && outH > 0) || outW > srcW || outH > srcH) return false;
  if (out.length < outW * outH) return false;
  const bpp = kind === 'y8' ? 1 : kind === 'y16' ? 2 : 4;
  if (!(offset >= 0) || stride < srcW * bpp || offset + (srcH - 1) * stride + srcW * bpp > data.length) return false;

  const { xStart, acc } = tablesFor(srcW, outW);
  const { bias, gain } = levels(kind, src.bitDepth ?? 10, src.fullRange === true);
  // Little-endian 16-bit view for P10/P12 (WebCodecs stores those samples as LE uint16).
  const words = kind === 'y16' && (data.byteOffset + offset) % 2 === 0 && stride % 2 === 0
    ? new Uint16Array(data.buffer, data.byteOffset + offset, (data.length - offset) >> 1)
    : null;
  if (kind === 'y16' && !words) return false;
  // Channel offsets for the RGB layouts (R, G, B).
  const rOff = kind === 'bgra' ? 2 : 0;
  const bOff = kind === 'bgra' ? 0 : 2;

  let gy = 0;
  let rowsInBand = 0;
  acc.fill(0);
  const flush = (): void => {
    const base = gy * outW;
    for (let gx = 0; gx < outW; gx++) {
      const mean = acc[gx] / ((xStart[gx + 1] - xStart[gx]) * rowsInBand);
      const v = (mean - bias) * gain;
      out[base + gx] = v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0;
    }
    acc.fill(0);
    rowsInBand = 0;
  };

  for (let y = 0; y < srcH; y++) {
    const band = Math.min(outH - 1, Math.floor((y * outH) / srcH));
    if (band !== gy) {
      flush();
      gy = band;
    }
    rowsInBand++;
    // Sum each output column's run of source pixels in a local (one array write per run, not per pixel).
    if (kind === 'y8') {
      const row = offset + y * stride;
      for (let gx = 0; gx < outW; gx++) {
        let sum = 0;
        for (let p = row + xStart[gx], end = row + xStart[gx + 1]; p < end; p++) sum += data[p];
        acc[gx] += sum;
      }
    } else if (kind === 'y16') {
      const w16 = words as Uint16Array;
      const row = (y * stride) >> 1;
      for (let gx = 0; gx < outW; gx++) {
        let sum = 0;
        for (let p = row + xStart[gx], end = row + xStart[gx + 1]; p < end; p++) sum += w16[p];
        acc[gx] += sum;
      }
    } else {
      const row = offset + y * stride;
      for (let gx = 0; gx < outW; gx++) {
        let sum = 0;
        // Rec.601 luma in 8.8 fixed point, the same weights as motion.toGray.
        for (let p = row + 4 * xStart[gx], end = row + 4 * xStart[gx + 1]; p < end; p += 4) {
          sum += 77 * data[p + rOff] + 150 * data[p + 1] + 29 * data[p + bOff];
        }
        acc[gx] += sum / 256;
      }
    }
  }
  flush();
  return true;
}

/** Pixel formats (WebCodecs names) whose first plane is luma, with its storage. */
const LUMA_PLANE: Record<string, { kind: PlaneKind; bitDepth: number }> = {
  I420: { kind: 'y8', bitDepth: 8 },
  I420A: { kind: 'y8', bitDepth: 8 },
  I422: { kind: 'y8', bitDepth: 8 },
  I422A: { kind: 'y8', bitDepth: 8 },
  I444: { kind: 'y8', bitDepth: 8 },
  I444A: { kind: 'y8', bitDepth: 8 },
  NV12: { kind: 'y8', bitDepth: 8 },
  I420P10: { kind: 'y16', bitDepth: 10 },
  I420AP10: { kind: 'y16', bitDepth: 10 },
  I422P10: { kind: 'y16', bitDepth: 10 },
  I422AP10: { kind: 'y16', bitDepth: 10 },
  I444P10: { kind: 'y16', bitDepth: 10 },
  I444AP10: { kind: 'y16', bitDepth: 10 },
  I420P12: { kind: 'y16', bitDepth: 12 },
  I420AP12: { kind: 'y16', bitDepth: 12 },
  I422P12: { kind: 'y16', bitDepth: 12 },
  I422AP12: { kind: 'y16', bitDepth: 12 },
  I444P12: { kind: 'y16', bitDepth: 12 },
  I444AP12: { kind: 'y16', bitDepth: 12 },
  RGBA: { kind: 'rgba', bitDepth: 8 },
  RGBX: { kind: 'rgba', bitDepth: 8 },
  BGRA: { kind: 'bgra', bitDepth: 8 },
  BGRX: { kind: 'bgra', bitDepth: 8 },
};

/** How to read luma from a pixel format, or null when it is unknown (use a canvas instead). */
export function lumaPlaneOf(format: string | null | undefined): { kind: PlaneKind; bitDepth: number } | null {
  return (format && LUMA_PLANE[format]) || null;
}

/**
 * Chroma subsampling of a format as [horizontal, vertical] alignment in pixels: a copy rectangle must
 * start and end on multiples of these (WebCodecs rejects rectangles that split a chroma sample).
 */
export function subsamplingOf(format: string): [number, number] {
  if (format.startsWith('I420') || format === 'NV12') return [2, 2];
  if (format.startsWith('I422')) return [2, 1];
  return [1, 1];
}

/** Integer pixel rectangle. */
export interface IntRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Normalized crop (or null = everything) → a pixel rectangle inside a w×h image, expanded outwards to
 * the given alignment. Never empty: degenerate crops mean the whole image.
 */
export function alignedCropRect(crop: { x: number; y: number; w: number; h: number } | null, w: number, h: number, ax = 1, ay = 1): IntRect {
  const full: IntRect = { x: 0, y: 0, w, h };
  if (!crop || ![crop.x, crop.y, crop.w, crop.h].every(Number.isFinite)) return full;
  const c01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
  let x0 = Math.floor(c01(crop.x) * w);
  let y0 = Math.floor(c01(crop.y) * h);
  let x1 = Math.ceil(c01(crop.x + crop.w) * w);
  let y1 = Math.ceil(c01(crop.y + crop.h) * h);
  if (x1 - x0 < 2 || y1 - y0 < 2) return full;
  x0 -= x0 % ax;
  y0 -= y0 % ay;
  x1 = Math.min(w, x1 + ((ax - (x1 % ax)) % ax));
  y1 = Math.min(h, y1 + ((ay - (y1 % ay)) % ay));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
