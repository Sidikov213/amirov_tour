/**
 * OWNER: agent "analysis" (Phase 1).
 * PURE motion analysis used by auto-zoom. No DOM, no mediabunny — unit-testable in node.
 *
 * Pipeline
 * --------
 *   decoded frame (RGBA, ~160 px wide) ──toGray──▶ GrayFrame ──diffFrames(prev, cur)──▶ ActivitySample
 *   ActivitySample[] ──detectZooms──▶ ZoomSegment[]
 *
 * diffFrames — per-pixel |ΔY| against a threshold that adapts to the frame's noise floor, with hysteresis
 * (weak changes only count when a neighbour changed too, so lone compression speckles vanish while a
 * 1–2 px cursor still registers), then a weight-trimmed bounding box and a weighted centroid.
 *
 * detectZooms — every sample is classified as
 *   FOCUSED   : a small amount of change concentrated in a small area (typing, clicking, cursor work),
 *   GLOBAL    : a large change (scroll, page load, window switch): never zoomed and acts as a barrier,
 *   SCATTERED : change spread over a large area without being a scene change (ignored, like idle),
 *   IDLE      : (almost) nothing changed.
 * Runs of FOCUSED samples (tolerating short idle gaps, split when the action jumps elsewhere) become
 * candidates; flicker-like runs (blinking caret, spinners) are rejected by a density test; neighbours
 * with a similar focus merge; the camera starts a bit before the action and lingers a bit after it.
 * Scale makes the robust activity extent fill ~62% of the viewport. When the activity does not fit even
 * at the minimum zoom, the segment becomes a 'follow' zoom whose track is the smoothed change centroid.
 *
 * Everything is deterministic (apart from the random segment ids).
 */
import type { ActivitySample, AutoZoomOptions, FocusKey, Point, Rect, Seconds, Size, ZoomSegment } from '../types';
import { clamp, uid } from '../ids';
import { smoothTrack } from '../camera';

/** A downscaled luminance frame. */
export interface GrayFrame {
  t: Seconds;
  w: number;
  h: number;
  data: Uint8Array;
}

// ---------------------------------------------------------------------------
// Frame differencing tunables
// ---------------------------------------------------------------------------

/** Minimum |ΔY| (0..255) counted as a change on clean (noise-free) screen content. */
const BASE_THRESHOLD = 12;
/**
 * The threshold grows by NOISE_GAIN × (75th percentile of |ΔY|). On screen content most pixels are
 * bit-identical between frames so the percentile is 0; on noisy (camera-like or heavily compressed)
 * content it tracks the noise floor and keeps the noise below the threshold.
 */
const NOISE_GAIN = 2.5;
const MAX_THRESHOLD = 42;
/** Pixels above STRONG_FACTOR × threshold are kept even when isolated (a cursor at 160 px is ~1×2 px). */
const STRONG_FACTOR = 2;
/** Share of the change weight trimmed off each side for the robust bounding box (drops far outliers such as a blinking caret elsewhere). */
const BBOX_TRIM = 0.03;
/** Below this many changed pixels the exact bounding box is used (trimming a handful of pixels is meaningless). */
const BBOX_TRIM_MIN_PIXELS = 24;

// Scratch buffers reused across calls (the hot path allocates only the returned sample).
let diffScratch = new Uint8Array(0);
let colScratch = new Float64Array(0);
let rowScratch = new Float64Array(0);
const histScratch = new Uint32Array(256);

// ---------------------------------------------------------------------------
// toGray
// ---------------------------------------------------------------------------

/** Integer pixel rectangle. */
interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Normalized crop → pixel rect inside a w×h frame. Invalid/degenerate crops mean "full frame". */
function cropToPixels(crop: Rect | null | undefined, w: number, h: number): PixelRect {
  const full: PixelRect = { x: 0, y: 0, w, h };
  if (!crop) return full;
  const { x, y, w: cw, h: ch } = crop;
  if (![x, y, cw, ch].every(Number.isFinite)) return full;
  const x0 = Math.floor(clamp(x, 0, 1) * w);
  const y0 = Math.floor(clamp(y, 0, 1) * h);
  const x1 = Math.ceil(clamp(x + cw, 0, 1) * w);
  const y1 = Math.ceil(clamp(y + ch, 0, 1) * h);
  if (x1 - x0 < 1 || y1 - y0 < 1) return full;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** RGBA → luminance (Rec.601), optionally restricted to a normalized crop rect. */
export function toGray(rgba: Uint8ClampedArray, w: number, h: number, t: Seconds, crop?: Rect | null): GrayFrame {
  return toGrayInto(rgba, w, h, t, crop);
}

/**
 * Same as toGray, but writes into `buffer` when it is large enough (the returned frame's data is then a
 * view of it). Lets a decode loop alternate between two buffers instead of allocating per frame.
 */
export function toGrayInto(rgba: Uint8ClampedArray, w: number, h: number, t: Seconds, crop?: Rect | null, buffer?: Uint8Array): GrayFrame {
  const fw = Number.isFinite(w) && w > 0 ? Math.floor(w) : 0;
  // Never read past the buffer, whatever `h` claims.
  const fh = fw > 0 && Number.isFinite(h) && h > 0 ? Math.min(Math.floor(h), Math.floor(rgba.length / (4 * fw))) : 0;
  if (fw === 0 || fh === 0) return { t, w: 0, h: 0, data: new Uint8Array(0) };

  const r = cropToPixels(crop, fw, fh);
  const size = r.w * r.h;
  const out = buffer && buffer.length >= size ? buffer.subarray(0, size) : new Uint8Array(size);
  let o = 0;
  for (let y = 0; y < r.h; y++) {
    let p = ((r.y + y) * fw + r.x) * 4;
    for (let x = 0; x < r.w; x++, p += 4) {
      // Y = 0.299 R + 0.587 G + 0.114 B in 8.8 fixed point (77 + 150 + 29 = 256, so white stays 255).
      out[o++] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2] + 128) >> 8;
    }
  }
  return { t, w: r.w, h: r.h, data: out };
}

// ---------------------------------------------------------------------------
// diffFrames
// ---------------------------------------------------------------------------

/** Smallest value v such that at least `q` of the `n` histogram entries are <= v. */
function histPercentile(hist: Uint32Array, n: number, q: number): number {
  const target = Math.max(1, Math.ceil(q * n));
  let acc = 0;
  for (let v = 0; v < hist.length; v++) {
    acc += hist[v];
    if (acc >= target) return v;
  }
  return hist.length - 1;
}

/** First index whose cumulative weight reaches `target` (scanning forward), or the last index. */
function marginLow(sums: Float64Array, len: number, target: number): number {
  let acc = 0;
  for (let i = 0; i < len; i++) {
    acc += sums[i];
    if (acc > target) return i;
  }
  return len - 1;
}

/** Last index whose cumulative weight from the end reaches `target` (scanning backward), or 0. */
function marginHigh(sums: Float64Array, len: number, target: number): number {
  let acc = 0;
  for (let i = len - 1; i >= 0; i--) {
    acc += sums[i];
    if (acc > target) return i;
  }
  return 0;
}

/** True when any 8-neighbour of (x, y) has a difference above `thr`. */
function hasChangedNeighbour(diff: Uint8Array, x: number, y: number, w: number, h: number, thr: number): boolean {
  const x0 = x > 0 ? x - 1 : x;
  const x1 = x < w - 1 ? x + 1 : x;
  const y0 = y > 0 ? y - 1 : y;
  const y1 = y < h - 1 ? y + 1 : y;
  for (let yy = y0; yy <= y1; yy++) {
    const row = yy * w;
    for (let xx = x0; xx <= x1; xx++) {
      if ((xx !== x || yy !== y) && diff[row + xx] > thr) return true;
    }
  }
  return false;
}

/** Compare two frames → activity (changed fraction, bbox, centroid in normalized coords). Noise-robust (threshold + small-blob suppression). */
export function diffFrames(prev: GrayFrame, cur: GrayFrame): ActivitySample {
  const { w, h, t } = cur;
  const n = w * h;
  if (!(n > 0) || cur.data.length < n) return { t, changed: 0, bbox: null, centroid: null };
  // A resolution change mid-stream is, by definition, a change of everything.
  if (prev.w !== w || prev.h !== h || prev.data.length < n) {
    return { t, changed: 1, bbox: { x: 0, y: 0, w: 1, h: 1 }, centroid: { x: 0.5, y: 0.5 } };
  }

  if (diffScratch.length < n) diffScratch = new Uint8Array(n);
  if (colScratch.length < w) colScratch = new Float64Array(w);
  if (rowScratch.length < h) rowScratch = new Float64Array(h);
  const diff = diffScratch;
  const cols = colScratch;
  const rows = rowScratch;
  const hist = histScratch;
  const a = prev.data;
  const b = cur.data;

  // Pass 1: absolute differences + their histogram.
  hist.fill(0);
  for (let i = 0; i < n; i++) {
    const d = a[i] > b[i] ? a[i] - b[i] : b[i] - a[i];
    diff[i] = d;
    hist[d]++;
  }
  if (hist[0] === n) return { t, changed: 0, bbox: null, centroid: null };

  // Adaptive threshold from the noise floor (see NOISE_GAIN).
  const thr = Math.min(MAX_THRESHOLD, BASE_THRESHOLD + NOISE_GAIN * histPercentile(hist, n, 0.75));
  const strong = Math.min(255, thr * STRONG_FACTOR);

  // Pass 2: hysteresis mask + accumulation of weights (weight = |ΔY|).
  cols.fill(0, 0, w);
  rows.fill(0, 0, h);
  let count = 0;
  let total = 0;
  let sx = 0;
  let sy = 0;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const d = diff[row + x];
      if (d <= thr) continue;
      if (d < strong && !hasChangedNeighbour(diff, x, y, w, h, thr)) continue;
      count++;
      total += d;
      sx += d * x;
      sy += d * y;
      cols[x] += d;
      rows[y] += d;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (count === 0 || total <= 0) return { t, changed: 0, bbox: null, centroid: null };

  if (count >= BBOX_TRIM_MIN_PIXELS) {
    const cut = total * BBOX_TRIM;
    minX = marginLow(cols, w, cut);
    maxX = Math.max(minX, marginHigh(cols, w, cut));
    minY = marginLow(rows, h, cut);
    maxY = Math.max(minY, marginHigh(rows, h, cut));
  }

  return {
    t,
    changed: count / n,
    bbox: { x: minX / w, y: minY / h, w: (maxX - minX + 1) / w, h: (maxY - minY + 1) / h },
    // Pixel centers are at (x + 0.5, y + 0.5).
    centroid: { x: (sx / total + 0.5) / w, y: (sy / total + 0.5) / h },
  };
}

/** Activity series for consecutive frames (first sample has changed=0). */
export function computeActivity(frames: Iterable<GrayFrame>): ActivitySample[] {
  const out: ActivitySample[] = [];
  let prev: GrayFrame | null = null;
  for (const f of frames) {
    out.push(prev ? diffFrames(prev, f) : { t: f.t, changed: 0, bbox: null, centroid: null });
    prev = f;
  }
  return out;
}

// ---------------------------------------------------------------------------
// detectZooms tunables
// ---------------------------------------------------------------------------

const DEFAULT_MIN_DURATION = 1.2;
const DEFAULT_MAX_PER_MINUTE = 6;
const DEFAULT_SENSITIVITY = 0.5;
/** Sample spacing assumed when it cannot be measured (analysis default: 6 samples/s). */
const DEFAULT_DT = 1 / 6;
/** The camera starts this long before the first activity, so it has arrived when the action starts. */
const LEAD = 0.3;
/** ...and stays this long after the last activity. */
const TAIL = 0.5;
/** Kept segments are lengthened (tail only, room permitting) to at least this, so a zoom never just "bobs". */
const COMFORT_DURATION = 2;
/** Zoom so that the activity extent fills this share of the viewport. */
const FILL = 0.62;
/** Fixed zoom is kept while the activity extent fills at most this share of the viewport at the minimum scale. */
const FIT_LIMIT = 0.8;
const MIN_SCALE = 1.4;
const MAX_SCALE = 2.6;
/** Follow zooms stay gentler: panning at a high zoom is hard to watch. */
const MAX_FOLLOW_SCALE = 2.2;
/** Smallest per-sample extent considered when sizing follow zooms (keeps some context around a cursor). */
const MIN_FOLLOW_EXTENT = 0.22;
/** Contract range of ZoomSegment.scale. */
const CONTRACT_MAX_SCALE = 5;
/** A focused sample farther than this (normalized distance) from the run's recent median is a "jump". */
const JUMP_DIST = 0.25;
/** A jump becomes a new run once this many consecutive far samples agree with each other. */
const JUMP_CONFIRM = 2;
/** How many recent focus centroids define a run's current center. */
const RUN_CENTER_WINDOW = 8;
/** Neighbouring segments merge when their foci are closer than this (normalized distance). */
const MERGE_DIST = 0.2;
/** Keep a fixed focus this far inside the viewport edge (fraction of the half viewport). */
const VIEW_MARGIN = 0.9;
/** Rolling window used by maxPerMinute. */
const RATE_WINDOW = 60;

/** How detectZooms interprets one activity sample. */
export type ActivityKind = 'idle' | 'focused' | 'scattered' | 'global';

/** Options of detectZooms: the contract's AutoZoomOptions plus an optional content size (for anisotropic track smoothing). */
export interface DetectZoomsOptions extends AutoZoomOptions {
  /** Pixel size of the analyzed content (only its aspect matters). */
  contentSize?: Size;
}

interface Thresholds {
  /** Minimum changed fraction for a sample to count as activity at all. */
  minChanged: number;
  /** Maximum bbox area (normalized) for activity to count as concentrated. */
  maxFocusArea: number;
  /** Changed fraction at or above which a sample is a global change. */
  globalChanged: number;
  /** Changed fraction that already counts as global when the bbox covers half of the frame or more. */
  globalSpreadChanged: number;
  /** Longest idle gap (seconds) inside one run of activity. */
  maxGap: number;
  /** Minimum share of focused samples over a run's span (rejects blinking carets and spinners). */
  minDensity: number;
  /** Longest gap (seconds) between two segments that may still merge. */
  mergeGap: number;
}

/** Geometric interpolation (for thresholds spanning orders of magnitude). */
const geo = (a: number, b: number, s: number): number => a * Math.pow(b / a, s);
const mix = (a: number, b: number, s: number): number => a + (b - a) * s;

/** Sensitivity 0..1 → thresholds. Higher sensitivity = smaller/sparser activity qualifies, larger areas qualify. */
function thresholdsFor(sensitivity: number): Thresholds {
  const s = clamp(sensitivity, 0, 1);
  return {
    // At 160×90 analysis pixels: ~8.6 px at s=0, ~3.2 px at s=0.5, ~1.2 px at s=1.
    minChanged: geo(6e-4, 8e-5, s),
    maxFocusArea: mix(0.14, 0.36, s),
    globalChanged: mix(0.1, 0.2, s),
    globalSpreadChanged: mix(0.03, 0.06, s),
    maxGap: mix(0.5, 1.1, s),
    minDensity: mix(0.55, 0.28, s),
    mergeGap: mix(0.8, 2, s),
  };
}

function classifyWith(sample: ActivitySample, th: Thresholds): ActivityKind {
  const c = sample.changed;
  const b = sample.bbox;
  if (!(c > 0) || !b || !sample.centroid) return 'idle';
  if (![b.x, b.y, b.w, b.h, sample.centroid.x, sample.centroid.y].every(Number.isFinite)) return 'idle';
  const area = clamp(b.w, 0, 1) * clamp(b.h, 0, 1);
  if (c >= th.globalChanged || (area >= 0.5 && c >= th.globalSpreadChanged)) return 'global';
  if (c < th.minChanged) return 'idle';
  return area > th.maxFocusArea ? 'scattered' : 'focused';
}

/** Per-sample classification used by detectZooms (exported for debugging/visualisation). */
export function classifyActivity(samples: readonly ActivitySample[], sensitivity = DEFAULT_SENSITIVITY): ActivityKind[] {
  const th = thresholdsFor(Number.isFinite(sensitivity) ? sensitivity : DEFAULT_SENSITIVITY);
  return samples.map((s) => classifyWith(s, th));
}

// ---------------------------------------------------------------------------
// Small numeric helpers
// ---------------------------------------------------------------------------

/** Linear-interpolated quantile of an unsorted list (copied, not mutated). */
function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return NaN;
  const v = values.slice().sort((p, r) => p - r);
  const pos = clamp(q, 0, 1) * (v.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(v.length - 1, lo + 1);
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}

const median = (values: readonly number[]): number => quantile(values, 0.5);
const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const round = (v: number, digits: number): number => {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
};

/** Typical spacing of the samples: median positive time step (robust to dropped frames). */
function sampleSpacing(samples: readonly ActivitySample[]): number {
  const steps: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    const d = samples[i].t - samples[i - 1].t;
    if (d > 1e-6) steps.push(d);
  }
  const m = median(steps);
  return Number.isFinite(m) && m > 0 ? m : DEFAULT_DT;
}

// ---------------------------------------------------------------------------
// Runs → candidates
// ---------------------------------------------------------------------------

/** A group of focused samples (indices into the sorted sample list, ascending). */
interface Candidate {
  members: number[];
  start: number;
  end: number;
  /** Latest global sample before the first member (the segment may not start earlier). */
  floor: number;
  /** Latest time the segment may end at (just before the next global change / end of video). */
  ceil: number;
  focus: Point;
  scale: number;
  mode: 'fixed' | 'follow';
  track?: FocusKey[];
  strength: number;
}

interface Context {
  samples: readonly ActivitySample[];
  kinds: readonly ActivityKind[];
  th: Thresholds;
  dt: number;
  duration: number;
  /** Times of global samples, ascending. */
  barriers: number[];
  loScale: number;
  hiScale: number;
  contentSize?: Size;
}

function centroidOf(ctx: Context, i: number): Point {
  return ctx.samples[i].centroid as Point;
}

function medianCentroid(ctx: Context, members: readonly number[]): Point {
  return {
    x: median(members.map((i) => centroidOf(ctx, i).x)),
    y: median(members.map((i) => centroidOf(ctx, i).y)),
  };
}

/**
 * Group focused samples into runs: a run continues across idle/scattered gaps of at most `maxGap`,
 * ends at any global sample, and is split when the action moves far away for JUMP_CONFIRM samples in
 * a row (single far samples are treated as outliers of the current run).
 */
function buildRuns(ctx: Context): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  let pending: number[] = [];
  const lastTime = (): number => {
    const last = pending.length > 0 ? pending[pending.length - 1] : run[run.length - 1];
    return ctx.samples[last].t;
  };
  const close = (): void => {
    if (run.length > 0) runs.push(run);
    if (pending.length > 0) runs.push(pending);
    run = [];
    pending = [];
  };

  for (let i = 0; i < ctx.samples.length; i++) {
    const kind = ctx.kinds[i];
    if (kind === 'global') {
      close();
      continue;
    }
    if (kind !== 'focused') continue;
    if (run.length > 0 && ctx.samples[i].t - lastTime() > ctx.th.maxGap) close();
    if (run.length === 0) {
      run.push(i);
      continue;
    }
    const center = medianCentroid(ctx, run.slice(-RUN_CENTER_WINDOW));
    const c = centroidOf(ctx, i);
    if (dist(c, center) <= JUMP_DIST) {
      // Back near the run: any pending far samples were outliers of the same activity.
      for (const p of pending) run.push(p);
      pending = [];
      run.push(i);
      continue;
    }
    pending.push(i);
    if (pending.length >= JUMP_CONFIRM) {
      const pc = medianCentroid(ctx, pending);
      if (pending.every((p) => dist(centroidOf(ctx, p), pc) <= JUMP_DIST)) {
        // The action really moved: finish the current run, the pending samples start the next one.
        runs.push(run);
        run = pending;
        pending = [];
      }
    }
  }
  close();
  for (const r of runs) r.sort((p, q) => p - q);
  runs.sort((p, q) => p[0] - q[0]);
  return runs;
}

/** Share of samples within the run's span that are focused. */
function runDensity(run: readonly number[]): number {
  const span = run[run.length - 1] - run[0] + 1;
  return span > 0 ? run.length / span : 0;
}

/** Index of the first barrier strictly after `t` (barriers ascending), or -1. */
function barrierAfter(barriers: readonly number[], t: number): number {
  let lo = 0;
  let hi = barriers.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (barriers[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo < barriers.length ? lo : -1;
}

/** Latest barrier strictly before `t`, or 0 (the start of the video). */
function barrierBefore(barriers: readonly number[], t: number): number {
  const after = barrierAfter(barriers, t);
  let i = (after === -1 ? barriers.length : after) - 1;
  while (i >= 0 && barriers[i] >= t) i--;
  return i >= 0 ? Math.max(0, barriers[i]) : 0;
}

/** Time bounds for a group of members: [lead-in start, tail end] limited by barriers and the video. */
function frameCandidate(ctx: Context, members: number[]): Candidate {
  const first = ctx.samples[members[0]].t;
  const last = ctx.samples[members[members.length - 1]].t;
  const next = barrierAfter(ctx.barriers, last);
  // Never start before the screen settled after the previous global change...
  const floor = barrierBefore(ctx.barriers, first);
  // ...and be zoomed out by the time the next one (page switch) happens.
  const ceil = Math.min(ctx.duration, next >= 0 ? Math.max(last, ctx.barriers[next] - ctx.dt) : Infinity);
  // A sample at t measures the change over (t - dt, t]: the action started around t - dt/2.
  const start = clamp(first - ctx.dt / 2 - LEAD, floor, Math.max(floor, first));
  const end = clamp(last + TAIL, Math.min(last, ceil), ceil);
  return { members, start, end, floor, ceil, focus: { x: 0.5, y: 0.5 }, scale: 1, mode: 'fixed', strength: 0 };
}

/** True when a global change happened between two times. */
function barrierBetween(ctx: Context, a: number, b: number): boolean {
  const i = barrierAfter(ctx.barriers, a);
  return i >= 0 && ctx.barriers[i] < b;
}

/** Merge consecutive candidates with similar focus, a short gap and no global change in between. */
function mergeCandidates(ctx: Context, cands: Candidate[]): Candidate[] {
  const out: Candidate[] = [];
  for (const c of cands) {
    const prev = out[out.length - 1];
    if (prev) {
      const prevLast = ctx.samples[prev.members[prev.members.length - 1]].t;
      const curFirst = ctx.samples[c.members[0]].t;
      const close = dist(medianCentroid(ctx, prev.members), medianCentroid(ctx, c.members)) < MERGE_DIST;
      if (close && c.start - prev.end <= ctx.th.mergeGap && !barrierBetween(ctx, prevLast, curFirst)) {
        out[out.length - 1] = frameCandidate(ctx, prev.members.concat(c.members));
        continue;
      }
    }
    out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Framing: scale, focus, mode
// ---------------------------------------------------------------------------

/**
 * Choose scale/focus/mode for a candidate. Returns false when the candidate should be dropped
 * (a wandering cursor: low-mass activity spread over the whole screen).
 */
function frame(ctx: Context, c: Candidate): boolean {
  const m = c.members;
  const boxes = m.map((i) => ctx.samples[i].bbox as Rect);
  // Robust union of the per-sample change boxes (10th/90th percentiles of their edges).
  const ex0 = quantile(boxes.map((b) => b.x), 0.1);
  const ex1 = quantile(boxes.map((b) => b.x + b.w), 0.9);
  const ey0 = quantile(boxes.map((b) => b.y), 0.1);
  const ey1 = quantile(boxes.map((b) => b.y + b.h), 0.9);
  const extent = Math.max(ex1 - ex0, ey1 - ey0, 1e-3);
  const med = medianCentroid(ctx, m);

  // The viewport at scale s spans 1/s of each axis, so "extent fills F of the viewport" ⇔ s = F / extent.
  if (extent * ctx.loScale <= FIT_LIMIT) {
    const scale = clamp(FILL / extent, ctx.loScale, ctx.hiScale);
    const half = (0.5 / scale) * VIEW_MARGIN;
    // Start from the median centroid, then shift just enough to keep the whole extent in view.
    const fx = clamp(med.x, Math.min(ex1 - half, ex0 + half), Math.max(ex1 - half, ex0 + half));
    const fy = clamp(med.y, Math.min(ey1 - half, ey0 + half), Math.max(ey1 - half, ey0 + half));
    c.mode = 'fixed';
    c.scale = scale;
    c.focus = { x: clamp(fx, 0, 1), y: clamp(fy, 0, 1) };
    c.track = undefined;
    return true;
  }

  // Too spread out for a fixed zoom: follow the action, unless it is only a cursor wandering around.
  const meanChanged = m.reduce((acc, i) => acc + ctx.samples[i].changed, 0) / m.length;
  if (meanChanged < 2.5 * ctx.th.minChanged) return false;
  const raw = m.map((i) => {
    const p = centroidOf(ctx, i);
    return { t: ctx.samples[i].t, x: p.x, y: p.y };
  });
  const track = smoothTrack(raw, ctx.contentSize);
  const local = Math.max(median(boxes.map((b) => Math.max(b.w, b.h))), MIN_FOLLOW_EXTENT);
  c.scale = clamp(FILL / local, ctx.loScale, Math.max(ctx.loScale, Math.min(ctx.hiScale, MAX_FOLLOW_SCALE)));
  c.focus = { x: clamp(med.x, 0, 1), y: clamp(med.y, 0, 1) };
  if (track.length >= 2) {
    c.mode = 'follow';
    c.track = track.map((k) => ({ t: round(k.t, 3), x: round(k.x, 4), y: round(k.y, 4) }));
  } else {
    c.mode = 'fixed';
    c.track = undefined;
  }
  return true;
}

/** Ranking used by maxPerMinute: sustained, dense, substantial activity wins. */
function strengthOf(ctx: Context, c: Candidate): number {
  let s = 0;
  for (const i of c.members) s += 0.5 + 0.5 * Math.min(1, ctx.samples[i].changed / 0.002);
  return s * ctx.dt * (0.5 + runDensity(c.members));
}

/**
 * Keep at most `perMinute` segment starts in any 60 s window, spread over the whole timeline.
 *
 * A plain "strongest first" fill clusters: with similar candidates it fills the first minute's quota
 * early and then rejects everything until the window has slid past, leaving long stretches of real
 * activity without a zoom. So it runs in two passes, both strongest first:
 *  1. spread: keep a candidate only if no kept one starts within 60/perMinute s of it — every
 *     candidate then has a kept (at least as strong) neighbour nearby, so there are no long gaps;
 *  2. fill: add the remaining candidates wherever the 60 s windows still have room.
 */
function capRate(cands: Candidate[], perMinute: number): Candidate[] {
  const order = cands
    .map((c, i) => ({ c, i }))
    .sort((a, b) => b.c.strength - a.c.strength || a.c.start - b.c.start || a.i - b.i)
    .map((o) => o.c);
  const spacing = RATE_WINDOW / perMinute;
  const kept = new Set<Candidate>();
  const starts: number[] = [];
  const fits = (s: number): boolean => {
    // The busiest window containing s starts at one of the starts in (s - 60, s].
    for (const a of starts.concat(s)) {
      if (a > s || a <= s - RATE_WINDOW) continue;
      let count = 1; // the candidate itself
      for (const b of starts) if (b >= a && b < a + RATE_WINDOW) count++;
      if (count > perMinute) return false;
    }
    return true;
  };
  const keep = (c: Candidate): void => {
    kept.add(c);
    starts.push(c.start);
  };
  for (const c of order) {
    if (starts.every((s) => Math.abs(s - c.start) >= spacing - 1e-6) && fits(c.start)) keep(c);
  }
  for (const c of order) if (!kept.has(c) && fits(c.start)) keep(c);
  return [...kept].sort((a, b) => a.start - b.start);
}

/** Make consecutive segments disjoint (meeting halfway), then lengthen short ones into free room. */
function settleTimes(ctx: Context, cands: Candidate[]): void {
  for (let k = 0; k + 1 < cands.length; k++) {
    const a = cands[k];
    const b = cands[k + 1];
    if (a.end > b.start) {
      const aLast = ctx.samples[a.members[a.members.length - 1]].t;
      const bFirst = ctx.samples[b.members[0]].t;
      const lo = Math.min(aLast, bFirst);
      const hi = Math.max(aLast, bFirst);
      const cut = clamp((a.end + b.start) / 2, lo, hi);
      a.end = Math.max(a.start, cut);
      b.start = Math.min(b.end, Math.max(cut, a.end));
    }
  }
  for (let k = 0; k < cands.length; k++) {
    const c = cands[k];
    if (c.end - c.start >= COMFORT_DURATION) continue;
    const room = Math.min(c.ceil, k + 1 < cands.length ? cands[k + 1].start : Infinity);
    c.end = Math.max(c.end, Math.min(c.start + COMFORT_DURATION, room));
  }
}

// ---------------------------------------------------------------------------
// detectZooms
// ---------------------------------------------------------------------------

function finiteOr(v: number | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * Turn an activity series into zoom segments (source time).
 * Heuristics: zoom when change is CONCENTRATED (bbox small: typing, clicking, cursor work) and sustained;
 * never zoom on global changes (scrolls, page loads, window switches); merge nearby moments with similar
 * focus; respect minDuration/maxPerMinute; scale from bbox size (clamped 1.4..2.6, default ~1.8);
 * set mode 'follow' + smoothed track when the focus drifts inside a segment; mark auto: true.
 */
export function detectZooms(samples: ActivitySample[], duration: Seconds, opts?: DetectZoomsOptions): ZoomSegment[] {
  if (!Array.isArray(samples) || samples.length < 2) return [];
  const sorted = samples.filter((s) => s && Number.isFinite(s.t)).sort((a, b) => a.t - b.t);
  if (sorted.length < 2) return [];

  const perMinute = finiteOr(opts?.maxPerMinute, DEFAULT_MAX_PER_MINUTE);
  if (perMinute < 1) return [];
  const minDuration = Math.max(0, finiteOr(opts?.minDuration, DEFAULT_MIN_DURATION));
  const sensitivity = finiteOr(opts?.sensitivity, DEFAULT_SENSITIVITY);
  const th = thresholdsFor(sensitivity);
  const dt = sampleSpacing(sorted);
  const lastT = sorted[sorted.length - 1].t;
  const dur = Number.isFinite(duration) && duration > 0 ? Math.max(duration, 0) : lastT + dt;
  // opts.scale is the strongest zoom we may use (and the zoom used for small activity).
  const hiScale = opts?.scale !== undefined && Number.isFinite(opts.scale) ? clamp(opts.scale, 1, CONTRACT_MAX_SCALE) : MAX_SCALE;
  const loScale = Math.min(MIN_SCALE, hiScale);

  const kinds = sorted.map((s) => classifyWith(s, th));
  const barriers: number[] = [];
  for (let i = 0; i < sorted.length; i++) if (kinds[i] === 'global') barriers.push(sorted[i].t);

  const ctx: Context = { samples: sorted, kinds, th, dt, duration: dur, barriers, loScale, hiScale, contentSize: opts?.contentSize };

  // 1. Runs of focused activity; flicker (blinking caret, spinners) fails the density test.
  const runs = buildRuns(ctx).filter((r) => r.length >= 2 && runDensity(r) >= th.minDensity);
  // 2. Candidates with lead-in/tail, merged when they are about the same spot.
  let cands = mergeCandidates(ctx, runs.map((r) => frameCandidate(ctx, r)));
  // 3. Long enough, and framed (wandering-cursor candidates are dropped while framing).
  cands = cands.filter((c) => c.end - c.start >= minDuration && c.end > c.start && frame(ctx, c));
  for (const c of cands) c.strength = strengthOf(ctx, c);
  // 4. Rate limit, then tidy up the timing.
  cands = capRate(cands, perMinute);
  settleTimes(ctx, cands);

  return cands
    .filter((c) => c.end - c.start > 1e-3)
    .map((c) => {
      const seg: ZoomSegment = {
        id: uid('z'),
        start: round(c.start, 3),
        end: round(c.end, 3),
        scale: round(c.scale, 2),
        focus: { x: round(c.focus.x, 4), y: round(c.focus.y, 4) },
        mode: c.mode,
        auto: true,
      };
      if (c.mode === 'follow' && c.track) seg.track = c.track;
      return seg;
    });
}
