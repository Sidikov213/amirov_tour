/**
 * OWNER: agent "camera" (Phase 1).
 * Deterministic camera: a PURE function of source time (so preview, scrubbing and
 * frame-accurate export always agree).
 *
 * Model
 * -----
 * Valid zoom segments are sorted by start and overlaps are trimmed (the later segment starts where
 * the earlier one ends). Each segment i gets an effective transition
 *
 *     T_i = min(settings.transition, (end_i - start_i) / 2)
 *
 * and the timeline is split into zones:
 *
 *     1x | in [s, s+T] | hold [s+T, e-T] | out [e-T, e] | 1x | ...
 *
 * Two consecutive segments A and B whose gap is shorter than T_A + T_B are "linked": instead of
 * zooming out, idling at 1x for a split second and zooming in again (a distracting bounce), the
 * camera travels straight from A's hold to B's hold over [e_A - T_A/2, s_B + T_B/2]. For back-to-back
 * segments that window lasts (T_A + T_B) / 2, i.e. about one transition. Every zone starts at exactly
 * the pose where the previous one ended, so the camera is continuous at all boundaries.
 *
 * Cuts: given the project's clips, the camera only depends on what the viewer can see. Segments that
 * lie entirely in cut-out source are ignored, and two segments are not linked when a cut would end the
 * visible part of their travel before it arrives (the camera would pan toward a target that is never
 * shown, then jump): the camera zooms out (or holds) before the cut instead. A travel that merely
 * skips a short cut and resumes afterwards stays linked.
 *
 * Interpolating between two poses A → B with eased progress p:
 *  - Scale is lerped in log space (a constant perceived zoom speed).
 *  - The center follows a homothety: the visible rectangle is interpolated linearly in its SIZE
 *    (w = 1/scale), i.e. center = lerp(cA, cB, q) with q = (wA - w) / (wA - wB). For a zoom-in from
 *    1x this is exactly a pure zoom about one fixed screen point (the point the target viewport
 *    shares with the full frame, on the far side of the focus): like a pinch, all content moves along
 *    straight lines away from it, the focus barely moves early in the move and glides to the center
 *    as the zoom completes. Every intermediate rectangle is a convex combination of two rectangles
 *    inside the content, so it is inside too and the clamp never kicks in (no kinks at the edges).
 *    With wA == wB it degenerates to a plain pan, q = p.
 *  - While travelling between two zoomed targets that are far apart (relative to the viewport) the
 *    camera zooms out a little along the way (in the spirit of van Wijk & Nuij's "smooth and
 *    efficient zooming and panning"), so the viewer keeps context while the camera crosses the
 *    screen. The log-scale then follows a quadratic Bézier whose control point is solved so its
 *    minimum is exactly the needed context; a shallower destination that already provides enough
 *    context is approached monotonically (no zoom-out-then-back-in bounce).
 *
 * Performance: cameraAt runs per frame. Sanitized/sorted segment data is memoized per zoom array
 * (validated against in-place mutation with an O(n) compare of a few numbers, so results never go
 * stale), the active segment is found by binary search when there are more than 8 segments, and
 * the hot path writes into preallocated scratch objects: the only allocations are the returned
 * CameraState and its center.
 */
import { keptSourceRanges, type SourceRange } from './timeline';
import type { CameraSettings, CameraState, Clip, FocusKey, Point, Rect, Seconds, Size, ZoomSegment } from './types';

/** The neutral (zoomed-out) camera. */
export const IDENTITY_CAMERA: CameraState = { scale: 1, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 0 };

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/** Contract range of ZoomSegment.scale. */
const MIN_SCALE = 1;
const MAX_SCALE = 5;
/** Used when settings.transition is missing or not a number. */
const FALLBACK_TRANSITION = 0.8;
/** Segments shorter than this (seconds) are treated as zero-length and ignored. */
const MIN_SEGMENT = 1e-6;
/**
 * Strength of the zoom-out while travelling between two zoomed targets: the widest moment shows a
 * viewport (1 + TRAVEL_DIP * pan distance in viewports) times wider than the geometric-mean one.
 * Two 2x zooms on opposite corners (0.7 apart) dip to ~1.26x mid-way; neighbours barely dip.
 */
const TRAVEL_DIP = 0.4;
/** Half step (seconds) of the central difference used to measure camera velocity. */
const VELOCITY_H = 1 / 240;
/**
 * RMS on-screen speed of the content (in frame sizes per second) that maps to velocity = 1.
 * A 2x zoom into a corner region with 'smooth' easing and a 0.8 s transition peaks at ~0.98;
 * a 1.5x zoom into the center at ~0.3; long fast pans saturate at 1.
 */
const VELOCITY_REF = 1.35;
/** Above this many segments/keys the active one is found by binary search instead of a scan. */
const LINEAR_SCAN_MAX = 8;
/** A segment counts as "zoomed" (for zoomAmount) when its scale exceeds 1 by more than this. */
const ZOOMED_EPS = 1e-6;
/** Below this log-scale difference two poses are considered equally zoomed (plain pan). */
const SAME_SCALE_EPS = 1e-6;
/** Time tolerance for cut boundaries (matches timeline.TIME_EPSILON). */
const CUT_EPS = 1e-9;

// smoothTrack
/** Movements smaller than this fraction of the frame (longer side) are treated as jitter. */
const TRACK_DEAD_ZONE = 0.03;
/** Time constant (s) of the zero-phase exponential low-pass. */
const TRACK_TAU = 0.3;
/** Maximum density of the returned track. */
const TRACK_MAX_KEYS_PER_SEC = 4;
/** Interior keys whose neighbours are within this distance (per axis) are redundant. */
const TRACK_FLAT_EPS = 1e-4;

// ---------------------------------------------------------------------------
// Easing
// ---------------------------------------------------------------------------

/**
 * 'snappy' is the step response of a critically damped spring, x(t) = 1 - (1 + k t) e^(-k t):
 * it leaves at rest (no jerk) but accelerates almost immediately (peak speed at t = 1/k) and then
 * settles gently. A spring never quite arrives, so a tiny cubic Hermite correction makes it end
 * exactly at 1 with zero slope: g = x + (1 - x(1)) * (3t² - 2t³) - x'(1) * (t³ - t²).
 * Both correction terms are < 0.025, so g stays monotonic (verified by unit tests).
 */
const SPRING_K = 8;
const SPRING_END = 1 - (1 + SPRING_K) * Math.exp(-SPRING_K);
const SPRING_END_SLOPE = SPRING_K * SPRING_K * Math.exp(-SPRING_K);

function easeSnappy(t: number): number {
  const kt = SPRING_K * t;
  const spring = 1 - (1 + kt) * Math.exp(-kt);
  const t2 = t * t;
  const t3 = t2 * t;
  return spring + (1 - SPRING_END) * (3 * t2 - 2 * t3) - SPRING_END_SLOPE * (t3 - t2);
}

/** Easing curve by name, t in [0,1] → [0,1]. */
export function ease(name: CameraSettings['easing'], t: number): number {
  // Also maps NaN to 0. The endpoints are exact for every curve, which keeps zones continuous.
  if (!(t > 0)) return 0;
  if (t >= 1) return 1;
  switch (name) {
    case 'linear':
      return t;
    case 'snappy':
      return easeSnappy(t);
    case 'cinematic': {
      // Quintic ease-in-out: lingers at both ends, sweeps through the middle.
      if (t < 0.5) return 16 * t * t * t * t * t;
      const r = 2 - 2 * t;
      return 1 - (r * r * r * r * r) / 2;
    }
    case 'smooth':
    default:
      // Smootherstep (6t⁵ - 15t⁴ + 10t³): zero velocity AND acceleration at both ends.
      return t * t * t * (t * (t * 6 - 15) + 10);
  }
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
/** Finite value clamped to [0,1], or `fallback` for NaN/Infinity/non-numbers. */
const unitOr = (v: unknown, fallback: number): number => (isFiniteNumber(v) ? clamp01(v) : fallback);
/** Same number, treating NaN as equal to NaN (for change detection). */
const sameNumber = (a: number, b: number): boolean => a === b || (a !== a && b !== b);

/** Clamp one axis of a center so that [c - 0.5/s, c + 0.5/s] stays within [0,1]. Expects s >= 1. */
function clampAxis(c: number, s: number): number {
  const half = 0.5 / s;
  if (!(half < 0.5)) return 0.5; // s <= 1 (or NaN): the viewport is the whole content
  if (c !== c) return 0.5;
  return c < half ? half : c > 1 - half ? 1 - half : c;
}

/** Scale usable for viewport math: >= 1, finite. Not capped (clampCenter accepts any zoom). */
const viewportScale = (s: number): number => (s >= 1 && Number.isFinite(s) ? s : 1);

/** Clamp a center so a viewport of size 1/scale stays within [0,1]. */
export function clampCenter(center: Point, scale: number): Point {
  const s = viewportScale(scale);
  return { x: clampAxis(center.x, s), y: clampAxis(center.y, s) };
}

/** Visible region of the content in content space (normalized) for a camera. */
export function viewportRect(cam: CameraState): Rect {
  const size = 1 / viewportScale(cam.scale);
  return { x: cam.center.x - size / 2, y: cam.center.y - size / 2, w: size, h: size };
}

// ---------------------------------------------------------------------------
// Focus tracks
// ---------------------------------------------------------------------------

/**
 * Sanitized follow track, ready for interpolation: finite keys sorted by time (duplicate times
 * collapse to the later key), positions clamped to [0,1], plus per-key Hermite tangents.
 */
interface TrackData {
  readonly refs: readonly FocusKey[];
  /** t, x, y of every INPUT key, used to detect in-place mutation. */
  readonly stamp: Float64Array;
  readonly n: number;
  readonly t: Float64Array;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly mx: Float64Array;
  readonly my: Float64Array;
}

const trackCache = new WeakMap<readonly FocusKey[], TrackData>();

function trackMatches(data: TrackData, keys: readonly FocusKey[]): boolean {
  const m = keys.length;
  if (data.refs.length !== m) return false;
  const st = data.stamp;
  for (let i = 0; i < m; i++) {
    const k = keys[i];
    if (k !== data.refs[i]) return false;
    if (!k) continue;
    if (!sameNumber(st[3 * i], k.t) || !sameNumber(st[3 * i + 1], k.x) || !sameNumber(st[3 * i + 2], k.y)) return false;
  }
  return true;
}

/**
 * Tangents for a time-parameterized Catmull-Rom spline (m_k = (p_{k+1} - p_{k-1}) / (t_{k+1} - t_{k-1}))
 * with Fritsch–Carlson limiting: zero at local extrema / flat spots and |m| <= 3·|secant| otherwise.
 * That keeps every interval monotone, so the camera never overshoots a key and wobbles back.
 * End tangents are zero, so the path eases into the constant extrapolation outside the track.
 */
function computeTangents(t: Float64Array, p: Float64Array, out: Float64Array, n: number): void {
  out[0] = 0;
  out[n - 1] = 0;
  for (let k = 1; k < n - 1; k++) {
    const dPrev = (p[k] - p[k - 1]) / (t[k] - t[k - 1]);
    const dNext = (p[k + 1] - p[k]) / (t[k + 1] - t[k]);
    if (dPrev * dNext <= 0) {
      out[k] = 0;
      continue;
    }
    const m = (p[k + 1] - p[k - 1]) / (t[k + 1] - t[k - 1]);
    const limit = 3 * Math.min(Math.abs(dPrev), Math.abs(dNext));
    out[k] = Math.abs(m) > limit ? Math.sign(m) * limit : m;
  }
}

function buildTrack(keys: readonly FocusKey[]): TrackData {
  const m = keys.length;
  const stamp = new Float64Array(3 * m);
  const order: number[] = [];
  for (let i = 0; i < m; i++) {
    const k = keys[i];
    stamp[3 * i] = k ? k.t : NaN;
    stamp[3 * i + 1] = k ? k.x : NaN;
    stamp[3 * i + 2] = k ? k.y : NaN;
    if (k && isFiniteNumber(k.t) && isFiniteNumber(k.x) && isFiniteNumber(k.y)) order.push(i);
  }
  order.sort((a, b) => keys[a].t - keys[b].t || a - b);

  const t = new Float64Array(order.length);
  const x = new Float64Array(order.length);
  const y = new Float64Array(order.length);
  let n = 0;
  for (const i of order) {
    const k = keys[i];
    // Keys closer than 1 µs would make tangents explode; the later key wins.
    if (n > 0 && k.t - t[n - 1] < 1e-6) n--;
    t[n] = k.t;
    x[n] = clamp01(k.x);
    y[n] = clamp01(k.y);
    n++;
  }
  const mx = new Float64Array(n);
  const my = new Float64Array(n);
  if (n >= 2) {
    computeTangents(t, x, mx, n);
    computeTangents(t, y, my, n);
  }
  return { refs: keys.slice(), stamp, n, t, x, y, mx, my };
}

function getTrack(keys: readonly FocusKey[]): TrackData {
  const cached = trackCache.get(keys);
  if (cached && trackMatches(cached, keys)) return cached;
  const data = buildTrack(keys);
  trackCache.set(keys, data);
  return data;
}

/** Index k of the interval [t_k, t_{k+1}) containing time (requires t_0 <= time < t_{n-1}). */
function findInterval(times: Float64Array, n: number, time: number): number {
  if (n <= LINEAR_SCAN_MAX) {
    let k = 0;
    while (k + 2 < n && times[k + 1] <= time) k++;
    return k;
  }
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Sample a (non-empty) track at `time` into `out`: constant outside its range, cubic Hermite inside. */
function sampleTrack(d: TrackData, time: number, out: Point): void {
  const n = d.n;
  const last = n - 1;
  if (n === 1 || !(time > d.t[0])) {
    out.x = d.x[0];
    out.y = d.y[0];
    return;
  }
  if (time >= d.t[last]) {
    out.x = d.x[last];
    out.y = d.y[last];
    return;
  }
  const k = findInterval(d.t, n, time);
  const h = d.t[k + 1] - d.t[k];
  const u = (time - d.t[k]) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = (u3 - 2 * u2 + u) * h;
  const h01 = 1 - h00;
  const h11 = (u3 - u2) * h;
  out.x = clamp01(h00 * d.x[k] + h10 * d.mx[k] + h01 * d.x[k + 1] + h11 * d.mx[k + 1]);
  out.y = clamp01(h00 * d.y[k] + h10 * d.my[k] + h01 * d.y[k + 1] + h11 * d.my[k + 1]);
}

/** Non-allocating focusAt. */
function focusInto(seg: ZoomSegment | null | undefined, tSrc: number, out: Point): void {
  if (!seg) {
    out.x = 0.5;
    out.y = 0.5;
    return;
  }
  const track = seg.mode === 'follow' && Array.isArray(seg.track) ? seg.track : undefined;
  if (track && track.length > 0) {
    const data = getTrack(track);
    if (data.n > 0) {
      sampleTrack(data, tSrc, out);
      return;
    }
  }
  const f = seg.focus;
  out.x = unitOr(f?.x, 0.5);
  out.y = unitOr(f?.y, 0.5);
}

/**
 * Focus point (content space) of a zoom at a given time: `focus` for fixed zooms, interpolated
 * track position for follow zooms.
 * Follow tracks use a time-parameterized Catmull-Rom spline with monotone (Fritsch–Carlson) tangent
 * limiting: it passes through every key, never overshoots between keys, eases into the constant
 * extrapolation before the first / after the last key, and is clamped to [0,1]. Unsorted keys,
 * duplicates and non-finite keys are tolerated; an empty/invalid track falls back to `focus`.
 */
export function focusAt(seg: ZoomSegment, tSrc: Seconds): Point {
  const out = { x: 0.5, y: 0.5 };
  focusInto(seg, tSrc, out);
  return out;
}

// ---------------------------------------------------------------------------
// Zoom plan (sanitized, sorted segments with precomputed zone boundaries)
// ---------------------------------------------------------------------------

interface ZoomPlan {
  /** Input snapshot used to detect in-place mutation: refs + (start, end, scale) per input entry. */
  readonly refs: readonly (ZoomSegment | null | undefined)[];
  readonly stamp: Float64Array;
  readonly transition: number;
  /** Clips the plan was built for (null = no cut information) + (sourceStart, sourceEnd) per clip. */
  readonly clips: readonly Clip[] | null;
  readonly clipStamp: Float64Array;
  /** Number of usable segments; the arrays below are indexed 0..n-1 in time order. */
  readonly n: number;
  readonly segs: readonly ZoomSegment[];
  readonly scale: Float64Array;
  readonly start: Float64Array;
  readonly end: Float64Array;
  /** Effective transition T_i. */
  readonly trans: Float64Array;
  readonly holdStart: Float64Array;
  readonly holdEnd: Float64Array;
  /** 1 when the camera travels directly from segment i to segment i+1. */
  readonly linkNext: Uint8Array;
}

const planCache = new WeakMap<readonly ZoomSegment[], ZoomPlan>();

function sanitizeTransition(settings: CameraSettings | null | undefined): number {
  const tr = settings?.transition;
  if (!isFiniteNumber(tr)) return FALLBACK_TRANSITION;
  return tr > 0 ? tr : 0;
}

function clipsMatch(plan: ZoomPlan, clips: readonly Clip[] | null): boolean {
  if (plan.clips !== clips) return false;
  if (!clips) return true;
  const st = plan.clipStamp;
  if (st.length !== 2 * clips.length) return false;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (!sameNumber(st[2 * i], c ? c.sourceStart : NaN) || !sameNumber(st[2 * i + 1], c ? c.sourceEnd : NaN)) return false;
  }
  return true;
}

function planMatches(plan: ZoomPlan, zooms: readonly ZoomSegment[], transition: number, clips: readonly Clip[] | null): boolean {
  if (plan.transition !== transition) return false;
  if (!clipsMatch(plan, clips)) return false;
  const m = zooms.length;
  if (plan.refs.length !== m) return false;
  const st = plan.stamp;
  for (let i = 0; i < m; i++) {
    const z = zooms[i];
    if (z !== plan.refs[i]) return false;
    if (!z) continue;
    if (!sameNumber(st[3 * i], z.start) || !sameNumber(st[3 * i + 1], z.end) || !sameNumber(st[3 * i + 2], z.scale)) {
      return false;
    }
  }
  return true;
}

/** True when part of [start, end) is kept (same test as timeline.isSourceRangeKept). */
function rangeKept(ranges: readonly SourceRange[], start: number, end: number): boolean {
  for (const r of ranges) {
    if (Math.min(end, r.end) - Math.max(start, r.start) > CUT_EPS) return true;
  }
  return false;
}

/**
 * When source time `t` was cut out: the source time where that cut begins (the last visible instant
 * before it; -Infinity before the first clip). NaN when `t` is visible.
 */
function cutStartAt(ranges: readonly SourceRange[], t: number): number {
  let before = -Infinity;
  for (const r of ranges) {
    if (t + CUT_EPS < r.start) break;
    if (t + CUT_EPS < r.end) return NaN;
    before = r.end;
  }
  return before;
}

function buildPlan(zooms: readonly ZoomSegment[], transition: number, clips: readonly Clip[] | null): ZoomPlan {
  const m = zooms.length;
  const ranges = clips ? keptSourceRanges(clips) : [];
  const clipStamp = new Float64Array(clips ? 2 * clips.length : 0);
  for (let i = 0; clips && i < clips.length; i++) {
    const c = clips[i];
    clipStamp[2 * i] = c ? c.sourceStart : NaN;
    clipStamp[2 * i + 1] = c ? c.sourceEnd : NaN;
  }
  const refs = zooms.slice();
  const stamp = new Float64Array(3 * m);
  const order: number[] = [];
  for (let i = 0; i < m; i++) {
    const z = zooms[i];
    const s = z ? z.start : NaN;
    const e = z ? z.end : NaN;
    const k = z ? z.scale : NaN;
    stamp[3 * i] = s;
    stamp[3 * i + 1] = e;
    stamp[3 * i + 2] = k;
    if (isFiniteNumber(s) && isFiniteNumber(e) && isFiniteNumber(k) && e - s > MIN_SEGMENT) order.push(i);
  }
  order.sort((a, b) => zooms[a].start - zooms[b].start || zooms[a].end - zooms[b].end || a - b);

  // Resolve overlaps like timeline.normalizeZooms: the later segment starts where the previous ends.
  const segs: ZoomSegment[] = [];
  const starts: number[] = [];
  let prevEnd = -Infinity;
  for (const i of order) {
    const z = zooms[i];
    const s = Math.max(z.start, prevEnd);
    if (z.end - s <= MIN_SEGMENT) continue;
    // Entirely cut out: the viewer never sees it, so it must not steer (or link) the camera.
    if (ranges.length > 0 && !rangeKept(ranges, s, z.end)) continue;
    segs.push(z);
    starts.push(s);
    prevEnd = z.end;
  }

  const n = segs.length;
  const scale = new Float64Array(n);
  const start = new Float64Array(n);
  const end = new Float64Array(n);
  const trans = new Float64Array(n);
  const holdStart = new Float64Array(n);
  const holdEnd = new Float64Array(n);
  const linkNext = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const z = segs[i];
    scale[i] = Math.min(MAX_SCALE, Math.max(MIN_SCALE, z.scale));
    start[i] = starts[i];
    end[i] = z.end;
    trans[i] = Math.min(transition, (z.end - starts[i]) / 2);
  }
  for (let i = 0; i + 1 < n; i++) {
    // A zoom-out + zoom-in would leave the camera at 1x for less than ~2 transitions: travel instead.
    let link = start[i + 1] - end[i] < trans[i] + trans[i + 1];
    if (link && ranges.length > 0) {
      // ...unless a cut ends the visible travel before it arrives (see "Cuts" in the module header).
      const cut = cutStartAt(ranges, start[i + 1] + trans[i + 1] / 2);
      if (cut > end[i] - trans[i] / 2) link = false;
    }
    linkNext[i] = link ? 1 : 0;
  }
  for (let i = 0; i < n; i++) {
    const linkedPrev = i > 0 && linkNext[i - 1] === 1;
    holdStart[i] = start[i] + (linkedPrev ? trans[i] / 2 : trans[i]);
    holdEnd[i] = end[i] - (linkNext[i] ? trans[i] / 2 : trans[i]);
  }
  return { refs, stamp, transition, clips, clipStamp, n, segs, scale, start, end, trans, holdStart, holdEnd, linkNext };
}

function getPlan(zooms: readonly ZoomSegment[], transition: number, clips: readonly Clip[] | null | undefined): ZoomPlan {
  const cl = clips && clips.length > 0 ? clips : null;
  const cached = planCache.get(zooms);
  if (cached && planMatches(cached, zooms, transition, cl)) return cached;
  const plan = buildPlan(zooms, transition, cl);
  planCache.set(zooms, plan);
  return plan;
}

/** Largest i with start[i] <= t (requires t >= start[0]). */
function findSegment(start: Float64Array, n: number, t: number): number {
  if (n <= LINEAR_SCAN_MAX) {
    let i = 0;
    while (i + 1 < n && start[i + 1] <= t) i++;
    return i;
  }
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (start[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// ---------------------------------------------------------------------------
// Pose evaluation (hot path: no allocations)
// ---------------------------------------------------------------------------

/** Mutable camera pose. `z` is the zoomAmount. */
interface Pose {
  s: number;
  x: number;
  y: number;
  z: number;
}

const newPose = (): Pose => ({ s: 1, x: 0.5, y: 0.5, z: 0 });
const POSE_NOW = newPose();
const POSE_BEFORE = newPose();
const POSE_AFTER = newPose();
const FOCUS_A: Point = { x: 0.5, y: 0.5 };
const FOCUS_B: Point = { x: 0.5, y: 0.5 };

const zoomedFlag = (s: number): number => (s > 1 + ZOOMED_EPS ? 1 : 0);

function setIdentity(out: Pose): void {
  out.s = 1;
  out.x = 0.5;
  out.y = 0.5;
  out.z = 0;
}

/**
 * Blend pose A = (sA, a) → B = (sB, b) at eased progress p (see the module header for the math).
 * `a`/`b` must already be clamped for their own scales.
 *
 * The log-scale follows a quadratic Bézier (1-p)²·lnA + 2p(1-p)·ctrl + p²·lnB. With
 * ctrl = (lnA + lnB) / 2 that is exactly the straight log-space lerp; a lower `ctrl` makes the camera
 * zoom out along the way (see travelControl). Pass NaN for the plain lerp.
 */
function blendPoses(
  sA: number, ax: number, ay: number, zA: number,
  sB: number, bx: number, by: number, zB: number,
  p: number, ctrl: number, out: Pose,
): void {
  const lnA = Math.log(sA);
  const lnB = Math.log(sB);
  const lnLerp = lnA + (lnB - lnA) * p;
  // Homothety parameter: how far the viewport SIZE of the straight path has moved from A to B.
  // It drives the center even when the scale dips, so the pan itself stays a clean straight move.
  const sLerp = Math.exp(lnLerp);
  const q = Math.abs(lnB - lnA) > SAME_SCALE_EPS ? (1 / sA - 1 / sLerp) / (1 / sA - 1 / sB) : p;
  let s = sLerp;
  if (ctrl === ctrl) {
    const r = 1 - p;
    s = Math.exp(r * r * lnA + 2 * p * r * ctrl + p * p * lnB);
    if (s < 1) s = 1;
  }
  out.s = s;
  out.x = clampAxis(ax + (bx - ax) * q, s);
  out.y = clampAxis(ay + (by - ay) * q, s);
  out.z = zA + (zB - zA) * p;
}

/**
 * Bézier control point (log-scale) for travelling between two zoomed poses `d` apart.
 *
 * Context target: the widest moment of the move should show a viewport (1 + TRAVEL_DIP·d·sGeo)
 * times wider than the geometric-mean viewport (d·sGeo = pan distance in viewports), i.e.
 * L = ln(sGeo) - ln(1 + TRAVEL_DIP·d·sGeo), never below 0 (1x).
 *  - L below both endpoints: solve for the control point whose curve minimum is exactly L. For a
 *    quadratic Bézier with ctrl < min(lnA, lnB) the minimum is (lnA·lnB - ctrl²)/(lnA + lnB - 2·ctrl);
 *    setting it to L gives ctrl = L - sqrt((lnA - L)(lnB - L)).
 *  - Otherwise the shallower endpoint already provides the context: ctrl rises continuously from
 *    min(lnA, lnB) (zoom out early, then settle — never undershooting B) to the plain lerp.
 * Both branches meet at L = min(lnA, lnB) and depend continuously on d, so a moving 'follow'
 * target never makes the scale jump.
 */
function travelControl(sA: number, sB: number, d: number): number {
  const lnA = Math.log(sA);
  const lnB = Math.log(sB);
  const mid = (lnA + lnB) / 2;
  if (!(d > 0)) return mid;
  const lo = lnA < lnB ? lnA : lnB;
  const L = Math.max(0, mid - Math.log1p(TRAVEL_DIP * d * Math.exp(mid)));
  if (L < lo) return L - Math.sqrt((lnA - L) * (lnB - L));
  return Math.min(mid, 2 * L - lo);
}

function evalHold(plan: ZoomPlan, i: number, t: number, out: Pose): void {
  const s = plan.scale[i];
  focusInto(plan.segs[i], t, FOCUS_A);
  out.s = s;
  out.x = clampAxis(FOCUS_A.x, s);
  out.y = clampAxis(FOCUS_A.y, s);
  out.z = zoomedFlag(s);
}

function evalIn(plan: ZoomPlan, i: number, t: number, easing: CameraSettings['easing'], out: Pose): void {
  const T = plan.trans[i];
  const p = ease(easing, T > 0 ? (t - plan.start[i]) / T : 1);
  const s = plan.scale[i];
  focusInto(plan.segs[i], t, FOCUS_B);
  blendPoses(1, 0.5, 0.5, 0, s, clampAxis(FOCUS_B.x, s), clampAxis(FOCUS_B.y, s), zoomedFlag(s), p, NaN, out);
}

function evalOut(plan: ZoomPlan, i: number, t: number, easing: CameraSettings['easing'], out: Pose): void {
  const T = plan.trans[i];
  const p = ease(easing, T > 0 ? (t - plan.holdEnd[i]) / T : 1);
  const s = plan.scale[i];
  focusInto(plan.segs[i], t, FOCUS_A);
  blendPoses(s, clampAxis(FOCUS_A.x, s), clampAxis(FOCUS_A.y, s), zoomedFlag(s), 1, 0.5, 0.5, 0, p, NaN, out);
}

/** Direct travel from segment i's hold to segment i+1's hold. */
function evalTravel(plan: ZoomPlan, i: number, t: number, easing: CameraSettings['easing'], out: Pose): void {
  const j = i + 1;
  const w0 = plan.holdEnd[i];
  const w1 = plan.holdStart[j];
  const p = ease(easing, w1 > w0 ? (t - w0) / (w1 - w0) : 1);
  const sA = plan.scale[i];
  const sB = plan.scale[j];
  focusInto(plan.segs[i], t, FOCUS_A);
  focusInto(plan.segs[j], t, FOCUS_B);
  const ax = clampAxis(FOCUS_A.x, sA);
  const ay = clampAxis(FOCUS_A.y, sA);
  const bx = clampAxis(FOCUS_B.x, sB);
  const by = clampAxis(FOCUS_B.y, sB);

  const dx = bx - ax;
  const dy = by - ay;
  const ctrl = travelControl(sA, sB, Math.sqrt(dx * dx + dy * dy));
  blendPoses(sA, ax, ay, zoomedFlag(sA), sB, bx, by, zoomedFlag(sB), p, ctrl, out);
}

function evalPose(plan: ZoomPlan, t: number, easing: CameraSettings['easing'], out: Pose): void {
  const n = plan.n;
  // `!(t >= start)` also catches NaN.
  if (n === 0 || !(t >= plan.start[0])) {
    setIdentity(out);
    return;
  }
  const i = findSegment(plan.start, n, t);
  if (t < plan.holdStart[i]) {
    if (i > 0 && plan.linkNext[i - 1] === 1) evalTravel(plan, i - 1, t, easing, out);
    else evalIn(plan, i, t, easing, out);
  } else if (t <= plan.holdEnd[i]) {
    evalHold(plan, i, t, out);
  } else if (plan.linkNext[i] === 1) {
    // Covers both the tail of segment i and the gap up to segment i+1.
    evalTravel(plan, i, t, easing, out);
  } else if (t < plan.end[i]) {
    evalOut(plan, i, t, easing, out);
  } else {
    setIdentity(out);
  }
}

/**
 * How fast the picture moves, as the RMS speed of the content over the visible frame.
 * A content point X shows at normalized screen position u = (X - c)·s + 0.5, so its screen velocity is
 * du/dt = -ċ·s + (u - 0.5)·d(ln s)/dt. Averaging |du/dt|² over the screen square (E[u - 0.5] = 0,
 * E[(u - 0.5)²] = 1/12 per axis) gives |ċ·s|² + (d ln s/dt)² / 6. Derivatives come from a central
 * difference over ±VELOCITY_H (deterministic: it only evaluates the camera at other times).
 */
function velocityAt(plan: ZoomPlan, t: number, easing: CameraSettings['easing'], scaleNow: number): number {
  evalPose(plan, t - VELOCITY_H, easing, POSE_BEFORE);
  evalPose(plan, t + VELOCITY_H, easing, POSE_AFTER);
  const dl = Math.log(POSE_AFTER.s) - Math.log(POSE_BEFORE.s);
  const dx = (POSE_AFTER.x - POSE_BEFORE.x) * scaleNow;
  const dy = (POSE_AFTER.y - POSE_BEFORE.y) * scaleNow;
  const speed = Math.sqrt(dx * dx + dy * dy + (dl * dl) / 6) / (2 * VELOCITY_H);
  const v = speed / VELOCITY_REF;
  return v < 1 ? (v > 0 ? v : 0) : 1;
}

/**
 * Camera at source time `tSrc`.
 * - Zoom-in transition happens over [seg.start, seg.start + T]; zoom-out over [seg.end - T, seg.end],
 *   where T = min(settings.transition, (seg.end - seg.start) / 2).
 * - If the gap between two segments is shorter than 2*T (precisely T_A + T_B) the camera travels
 *   directly from one to the next without returning to 1x (pan + zoom blend over
 *   [end_A - T_A/2, start_B + T_B/2]).
 * - Scale is interpolated in log space; the center moves linearly in content space, paced by the
 *   viewport size (a pure zoom about a fixed screen point, see the module header).
 * - 'follow' segments pan along `track` (monotone Catmull-Rom, clamped; see focusAt).
 * - The returned center is clamped so the viewport stays inside the content (see clampCenter).
 * - velocity: RMS on-screen speed of the content, normalized to ~1 at the peak of a typical 2x
 *   transition (0 when static). zoomAmount: log(scale)/log(segment.scale) during in/out transitions,
 *   1 while holding / travelling between zoomed segments, 0 at 1x.
 * - `clips` (the project's kept source ranges) makes the camera ignore what was cut out: segments
 *   that are entirely cut out, and links whose travel a cut would interrupt (module header, "Cuts").
 *   Omitted or empty → no cut information (every segment counts). Preview and export must pass the
 *   same clips.
 * Unsorted, overlapping, zero-length or non-finite segments are tolerated (sorted, trimmed, ignored).
 */
export function cameraAt(zooms: ZoomSegment[], tSrc: Seconds, settings: CameraSettings, clips?: readonly Clip[]): CameraState {
  if (!zooms || zooms.length === 0) {
    return { scale: 1, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 0 };
  }
  const plan = getPlan(zooms, sanitizeTransition(settings), clips);
  if (plan.n === 0) {
    return { scale: 1, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 0 };
  }
  const easing = settings?.easing ?? 'smooth';
  evalPose(plan, tSrc, easing, POSE_NOW);
  // Copy out before velocityAt reuses the scratch poses / focus points.
  const scale = POSE_NOW.s;
  const x = POSE_NOW.x;
  const y = POSE_NOW.y;
  const zoomAmount = clamp01(POSE_NOW.z);
  const velocity = velocityAt(plan, tSrc, easing, scale);
  return { scale, center: { x, y }, velocity, zoomAmount };
}

/** Timing of one segment as the camera actually plays it (for timeline drawing / debugging). */
export interface ZoomPhase {
  segment: ZoomSegment;
  /** Effective start (later than segment.start when it overlapped the previous segment). */
  start: Seconds;
  end: Seconds;
  /** Effective transition duration T. */
  transition: Seconds;
  /** The camera is fully on this segment (scale + focus) during [holdStart, holdEnd]. */
  holdStart: Seconds;
  holdEnd: Seconds;
  /** True when the camera travels directly from the previous / to the next segment. */
  linkedPrev: boolean;
  linkedNext: boolean;
}

/**
 * The segments cameraAt actually uses (invalid and cut-out ones dropped, sorted, overlaps trimmed) with
 * their hold windows and links. Purely informational; cameraAt does not depend on it.
 */
export function zoomPhases(zooms: ZoomSegment[], settings: CameraSettings, clips?: readonly Clip[]): ZoomPhase[] {
  if (!zooms || zooms.length === 0) return [];
  const plan = getPlan(zooms, sanitizeTransition(settings), clips);
  const phases: ZoomPhase[] = [];
  for (let i = 0; i < plan.n; i++) {
    phases.push({
      segment: plan.segs[i],
      start: plan.start[i],
      end: plan.end[i],
      transition: plan.trans[i],
      holdStart: plan.holdStart[i],
      holdEnd: plan.holdEnd[i],
      linkedPrev: i > 0 && plan.linkNext[i - 1] === 1,
      linkedNext: plan.linkNext[i] === 1,
    });
  }
  return phases;
}

// ---------------------------------------------------------------------------
// Track smoothing (offline, used by auto-zoom "follow" segments)
// ---------------------------------------------------------------------------

const median3 = (a: number, b: number, c: number): number =>
  a > b ? (b > c ? b : a > c ? c : a) : a > c ? a : b > c ? c : b;

/** Sanitize, sort and merge keys sharing a timestamp (their positions are averaged). */
function prepareRawTrack(keys: readonly { t: Seconds; x: number; y: number }[]): { t: number[]; x: number[]; y: number[] } {
  const valid: { t: number; x: number; y: number }[] = [];
  for (const k of keys) {
    if (k && isFiniteNumber(k.t) && isFiniteNumber(k.x) && isFiniteNumber(k.y)) {
      valid.push({ t: k.t, x: clamp01(k.x), y: clamp01(k.y) });
    }
  }
  valid.sort((a, b) => a.t - b.t);
  const t: number[] = [];
  const x: number[] = [];
  const y: number[] = [];
  let count = 0;
  for (const k of valid) {
    const last = t.length - 1;
    if (last >= 0 && k.t - t[last] < 1e-6) {
      // Running mean of all keys at this instant.
      count++;
      x[last] += (k.x - x[last]) / count;
      y[last] += (k.y - y[last]) / count;
      continue;
    }
    t.push(k.t);
    x.push(k.x);
    y.push(k.y);
    count = 1;
  }
  return { t, x, y };
}

/**
 * Dead-zone as a "leash": the anchor only moves when the target gets further than `radius` away,
 * and then just enough to bring it back to the zone's edge. Small jitter is ignored entirely and
 * the output stays continuous (no snapping when the zone is exited).
 */
function applyDeadZone(x: number[], y: number[], ax: number, ay: number, radius: number): void {
  let cx = x[0];
  let cy = y[0];
  for (let k = 1; k < x.length; k++) {
    const dx = (x[k] - cx) * ax;
    const dy = (y[k] - cy) * ay;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > radius) {
      const f = (dist - radius) / dist;
      cx += (x[k] - cx) * f;
      cy += (y[k] - cy) * f;
    }
    x[k] = cx;
    y[k] = cy;
  }
}

/**
 * Zero-phase exponential low-pass (forward pass, then backward pass), time-aware for irregular
 * sampling. Running it both ways cancels the lag a causal filter would add, so the camera does not
 * trail behind the action.
 */
function lowPassZeroPhase(t: number[], v: number[], tau: number): void {
  const n = v.length;
  for (let k = 1; k < n; k++) {
    const a = 1 - Math.exp(-(t[k] - t[k - 1]) / tau);
    v[k] = v[k - 1] + a * (v[k] - v[k - 1]);
  }
  for (let k = n - 2; k >= 0; k--) {
    const a = 1 - Math.exp(-(t[k + 1] - t[k]) / tau);
    v[k] = v[k + 1] + a * (v[k] - v[k + 1]);
  }
}

/**
 * Smooth a raw focus track (e.g. from motion analysis): remove jitter (dead-zone ~3% of the
 * frame), low-pass filter, and decimate to at most ~4 keys per second.
 *
 * Pipeline: sanitize/sort → median-of-3 (kills single-sample outliers) → dead-zone leash (distance
 * measured relative to the frame's longer side when `contentSize` is given) → zero-phase low-pass →
 * uniform resampling with spacing >= 0.25 s (first and last times preserved) → drop interior keys
 * inside flat runs. Output positions are in [0,1] and times strictly increase.
 */
export function smoothTrack(keys: { t: Seconds; x: number; y: number }[], contentSize?: Size): { t: Seconds; x: number; y: number }[] {
  if (!Array.isArray(keys) || keys.length === 0) return [];
  const { t, x, y } = prepareRawTrack(keys);
  const n = t.length;
  if (n === 0) return [];
  if (n === 1) return [{ t: t[0], x: x[0], y: y[0] }];

  // 1. Median-of-3 per axis (endpoints kept).
  if (n >= 3) {
    const x0 = x.slice();
    const y0 = y.slice();
    for (let k = 1; k < n - 1; k++) {
      x[k] = median3(x0[k - 1], x0[k], x0[k + 1]);
      y[k] = median3(y0[k - 1], y0[k], y0[k + 1]);
    }
  }

  // 2. Dead-zone, in units of the frame's longer side (normalized coords stretch the shorter axis).
  let ax = 1;
  let ay = 1;
  if (contentSize && contentSize.w > 0 && contentSize.h > 0 && Number.isFinite(contentSize.w) && Number.isFinite(contentSize.h)) {
    const longer = Math.max(contentSize.w, contentSize.h);
    ax = contentSize.w / longer;
    ay = contentSize.h / longer;
  }
  applyDeadZone(x, y, ax, ay, TRACK_DEAD_ZONE);

  // 3. Low-pass.
  lowPassZeroPhase(t, x, TRACK_TAU);
  lowPassZeroPhase(t, y, TRACK_TAU);

  // 4. Resample uniformly: `intervals` steps of >= 1/TRACK_MAX_KEYS_PER_SEC seconds.
  const t0 = t[0];
  const duration = t[n - 1] - t0;
  const intervals = Math.floor(duration * TRACK_MAX_KEYS_PER_SEC + 1e-9);
  if (intervals < 1) {
    let sx = 0;
    let sy = 0;
    for (let k = 0; k < n; k++) {
      sx += x[k];
      sy += y[k];
    }
    return [{ t: t0, x: clamp01(sx / n), y: clamp01(sy / n) }];
  }
  const rt: number[] = [];
  const rx: number[] = [];
  const ry: number[] = [];
  let k = 0;
  for (let j = 0; j <= intervals; j++) {
    const tj = j === intervals ? t[n - 1] : t0 + (duration * j) / intervals;
    while (k < n - 2 && t[k + 1] <= tj) k++;
    const span = t[k + 1] - t[k];
    const u = span > 0 ? Math.min(1, Math.max(0, (tj - t[k]) / span)) : 0;
    rt.push(tj);
    rx.push(clamp01(x[k] + (x[k + 1] - x[k]) * u));
    ry.push(clamp01(y[k] + (y[k + 1] - y[k]) * u));
  }

  // 5. Drop interior keys that sit inside a flat run (equal to both neighbours): the spline stays flat.
  const out: { t: Seconds; x: number; y: number }[] = [];
  const last = rt.length - 1;
  for (let j = 0; j <= last; j++) {
    if (j > 0 && j < last) {
      const flatPrev = Math.abs(rx[j] - rx[j - 1]) < TRACK_FLAT_EPS && Math.abs(ry[j] - ry[j - 1]) < TRACK_FLAT_EPS;
      const flatNext = Math.abs(rx[j + 1] - rx[j]) < TRACK_FLAT_EPS && Math.abs(ry[j + 1] - ry[j]) < TRACK_FLAT_EPS;
      if (flatPrev && flatNext) continue;
    }
    out.push({ t: rt[j], x: rx[j], y: ry[j] });
  }
  return out;
}
