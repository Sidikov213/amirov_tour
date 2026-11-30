/**
 * OWNER: agent "timeline" (Phase 1).
 * Pure functions mapping output time <-> source time and editing clips/zooms/overlays.
 * All functions are immutable: they return new arrays and never mutate inputs.
 *
 * Robustness rules shared by every function in this file:
 * - Inputs may be slightly invalid (old saves, float drift, NaN from a bad slider value). Every
 *   function sanitizes what it reads, so the result is always valid even if the input was not.
 * - Time comparisons use TIME_EPSILON. A value within epsilon of a boundary is treated as being ON
 *   the boundary, and boundaries belong to the LATER segment (starts are inclusive, ends exclusive).
 * - Operations that change nothing return the input array itself (same reference), so callers can
 *   cheaply detect no-ops (e.g. to skip recording an undo step).
 */
import { uid, clamp } from './ids';
import type { Clip, Seconds, TextOverlay, ZoomSegment, ActiveOverlay, FocusKey, OverlayStyle, Point } from './types';

export const MIN_CLIP_DURATION = 0.1; // source seconds
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 16;

/** Tolerance for time comparisons; far above float drift (~1e-15/op), far below one frame. */
export const TIME_EPSILON = 1e-9;
/**
 * The last frame of a clip is reported as `sourceEnd - LAST_FRAME_GUARD` because ends are exclusive
 * and seeking a decoder/<video> to its exact duration can yield no frame at all.
 */
export const LAST_FRAME_GUARD = 1e-3;

// ---------------------------------------------------------------------------
// Small internal helpers (allocation-free)
// ---------------------------------------------------------------------------

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Upper bound for source/output times: an unknown (non-finite or <= 0) duration means "no limit". */
const limitOf = (duration: Seconds): Seconds => (isNum(duration) && duration > 0 ? duration : Infinity);

/** A clip's playback speed, sanitized: non-finite / non-positive → 1, otherwise clamped to the allowed range. */
export function clampSpeed(speed: number): number {
  return isNum(speed) && speed > 0 ? clamp(speed, MIN_SPEED, MAX_SPEED) : 1;
}

const sourceLength = (c: Clip): Seconds => {
  const len = c.sourceEnd - c.sourceStart;
  return isNum(len) && len > 0 ? len : 0;
};

/** Clamp a mapped source time into the clip, guarding the exclusive end (see LAST_FRAME_GUARD). */
const clampIntoClip = (c: Clip, src: Seconds): Seconds => {
  const last = Math.max(c.sourceStart, c.sourceEnd - LAST_FRAME_GUARD);
  return src < c.sourceStart ? c.sourceStart : src > last ? last : src;
};

// ---------------------------------------------------------------------------
// Clips: time mapping
// ---------------------------------------------------------------------------

/** Output duration of a clip. */
export function clipOutputDuration(c: Clip): Seconds {
  return sourceLength(c) / clampSpeed(c.speed);
}

/** Total output duration. */
export function getOutputDuration(clips: Clip[]): Seconds {
  let total = 0;
  for (let i = 0; i < clips.length; i++) total += clipOutputDuration(clips[i]);
  return total;
}

/** Output time at which each clip starts (same length as clips). */
export function clipOutputStarts(clips: Clip[]): Seconds[] {
  const starts = new Array<Seconds>(clips.length);
  let acc = 0;
  for (let i = 0; i < clips.length; i++) {
    starts[i] = acc;
    acc += clipOutputDuration(clips[i]);
  }
  return starts;
}

export interface SourcePosition {
  clipIndex: number;
  clip: Clip;
  sourceTime: Seconds;
  /** Output time at which this clip starts. */
  clipOutputStart: Seconds;
}

/**
 * Index of the clip under output time `tOut` (clamped like outputToSource), or -1 when clips is empty.
 * Linear scan, allocation-free.
 */
export function clipIndexAtOutput(clips: Clip[], tOut: Seconds): number {
  const n = clips.length;
  if (n === 0) return -1;
  const t = Number.isNaN(tOut) ? 0 : tOut;
  if (t <= 0) return 0;
  let acc = 0;
  for (let i = 0; i < n - 1; i++) {
    acc += clipOutputDuration(clips[i]);
    // `t` within epsilon of a boundary belongs to the next clip (inclusive starts).
    if (t < acc - TIME_EPSILON) return i;
  }
  return n - 1;
}

/**
 * Map output time to source time. Times < 0 clamp to the first frame, times >= duration clamp to
 * the last frame of the last clip (sourceEnd - 1e-3). Returns null only when clips is empty.
 *
 * O(n) linear scan; the only allocation is the returned object (see outputToSourceTime for a
 * zero-allocation variant). Inside a clip the source time is also capped at `sourceEnd - 1e-3`, which
 * keeps the mapping monotonic right up to the end of the video (no backwards jump at `duration`).
 */
export function outputToSource(clips: Clip[], tOut: Seconds): SourcePosition | null {
  const n = clips.length;
  if (n === 0) return null;
  const t = Number.isNaN(tOut) ? 0 : tOut;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const c = clips[i];
    const end = acc + clipOutputDuration(c);
    if (t < end - TIME_EPSILON || i === n - 1) {
      const local = t > acc ? t - acc : 0;
      // `local` can be Infinity for tOut = +Infinity; clampIntoClip caps it at the last frame.
      const src = c.sourceStart + local * clampSpeed(c.speed);
      return { clipIndex: i, clip: c, sourceTime: clampIntoClip(c, src), clipOutputStart: acc };
    }
    acc = end;
  }
  return null; // unreachable: the loop always returns on the last clip
}

/** Same as outputToSource(...).sourceTime without allocating. Returns NaN when clips is empty. */
export function outputToSourceTime(clips: Clip[], tOut: Seconds): Seconds {
  const n = clips.length;
  if (n === 0) return NaN;
  const t = Number.isNaN(tOut) ? 0 : tOut;
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const c = clips[i];
    const end = acc + clipOutputDuration(c);
    if (t < end - TIME_EPSILON || i === n - 1) {
      const local = t > acc ? t - acc : 0;
      return clampIntoClip(c, c.sourceStart + local * clampSpeed(c.speed));
    }
    acc = end;
  }
  return NaN;
}

/**
 * Map source time to output time. Returns null if that source time was cut out.
 * A clip's (exclusive) source end still maps to the clip's output end, so e.g. a zoom ending exactly at
 * a cut can be drawn up to that cut on the timeline.
 */
export function sourceToOutput(clips: Clip[], tSrc: Seconds): Seconds | null {
  if (!isNum(tSrc)) return null;
  let acc = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const dur = clipOutputDuration(c);
    if (tSrc >= c.sourceStart - TIME_EPSILON && tSrc <= c.sourceEnd + TIME_EPSILON) {
      const local = clamp(tSrc - c.sourceStart, 0, sourceLength(c));
      return acc + local / clampSpeed(c.speed);
    }
    acc += dur;
  }
  return null;
}

/** A half-open range of output time. */
export interface OutputRange {
  start: Seconds;
  end: Seconds;
}

/**
 * The output-time ranges where the SOURCE range [srcStart, srcEnd) is visible (e.g. to draw a zoom
 * segment on the output timeline). Pieces that touch in output time are merged, so for normalized
 * clips (source order = output order) the result is at most ONE range: the parts of the range that
 * were cut out simply collapse. Empty when the source range was entirely cut out.
 */
export function sourceRangeToOutputRanges(clips: Clip[], srcStart: Seconds, srcEnd: Seconds): OutputRange[] {
  const out: OutputRange[] = [];
  if (!isNum(srcStart) || !isNum(srcEnd)) return out;
  const s = Math.min(srcStart, srcEnd);
  const e = Math.max(srcStart, srcEnd);
  let acc = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const dur = clipOutputDuration(c);
    const a = Math.max(s, c.sourceStart);
    const b = Math.min(e, c.sourceEnd);
    if (b - a > TIME_EPSILON) {
      const speed = clampSpeed(c.speed);
      const start = acc + (a - c.sourceStart) / speed;
      const end = acc + (b - c.sourceStart) / speed;
      const prev = out.length > 0 ? out[out.length - 1] : null;
      if (prev && Math.abs(prev.end - start) <= TIME_EPSILON) prev.end = end;
      else out.push({ start, end });
    }
    acc += dur;
  }
  return out;
}

/** A half-open range of source time. */
export interface SourceRange {
  start: Seconds;
  end: Seconds;
}

/**
 * The source ranges the output shows, in source order: the clips' source ranges with source-contiguous
 * clips merged (splitting a clip, e.g. to change its speed, is not a cut). Empty when there are no clips.
 */
export function keptSourceRanges(clips: readonly Clip[] | null | undefined): SourceRange[] {
  const list: SourceRange[] = [];
  for (const c of clips ?? []) {
    if (c && isNum(c.sourceStart) && isNum(c.sourceEnd) && c.sourceEnd - c.sourceStart > TIME_EPSILON) {
      list.push({ start: c.sourceStart, end: c.sourceEnd });
    }
  }
  list.sort((a, b) => a.start - b.start);
  const out: SourceRange[] = [];
  for (const r of list) {
    const prev = out.length > 0 ? out[out.length - 1] : null;
    if (prev && r.start <= prev.end + TIME_EPSILON) prev.end = Math.max(prev.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

/** The kept range containing source time `t` (starts inclusive, ends exclusive), or null when `t` was cut out. */
export function keptRangeAt(ranges: readonly SourceRange[], t: Seconds): SourceRange | null {
  if (!isNum(t)) return null;
  for (const r of ranges) {
    if (t + TIME_EPSILON >= r.start && t + TIME_EPSILON < r.end) return r;
  }
  return null;
}

/** True when part of the source range [start, end) is kept, i.e. sourceRangeToOutputRanges would not be empty. */
export function isSourceRangeKept(ranges: readonly SourceRange[], start: Seconds, end: Seconds): boolean {
  if (!isNum(start) || !isNum(end)) return false;
  for (const r of ranges) {
    if (Math.min(end, r.end) - Math.max(start, r.start) > TIME_EPSILON) return true;
  }
  return false;
}

/**
 * True when some part of the zoom is visible in the output. A zoom that lies entirely in cut-out source
 * must not steer the camera or block editing. Without clips (image projects) every zoom counts as visible.
 */
export function isZoomVisible(clips: readonly Clip[] | null | undefined, zoom: Pick<ZoomSegment, 'start' | 'end'>): boolean {
  if (!clips || clips.length === 0) return true;
  return isSourceRangeKept(keptSourceRanges(clips), zoom.start, zoom.end);
}

// ---------------------------------------------------------------------------
// Clips: editing
// ---------------------------------------------------------------------------

const newClipId = (): string => uid('c');

/** Split the clip under output time tOut into two. No-op if too close to a boundary (< MIN_CLIP_DURATION). */
export function splitAt(clips: Clip[], tOut: Seconds): Clip[] {
  if (!isNum(tOut) || tOut <= 0 || clips.length === 0) return clips;
  let acc = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const end = acc + clipOutputDuration(c);
    if (tOut < end - TIME_EPSILON) {
      const splitSrc = c.sourceStart + (tOut - acc) * clampSpeed(c.speed);
      // Both halves must keep at least MIN_CLIP_DURATION of source (epsilon allows exactly MIN).
      if (splitSrc - c.sourceStart < MIN_CLIP_DURATION - TIME_EPSILON) return clips;
      if (c.sourceEnd - splitSrc < MIN_CLIP_DURATION - TIME_EPSILON) return clips;
      const left: Clip = { ...c, sourceEnd: splitSrc };
      const right: Clip = { ...c, id: newClipId(), sourceStart: splitSrc };
      const next = clips.slice();
      next.splice(i, 1, left, right);
      return next;
    }
    acc = end;
  }
  return clips; // tOut at or past the end
}

/** Remove a clip. Never removes the last remaining clip (returns input unchanged). */
export function removeClip(clips: Clip[], clipId: string): Clip[] {
  if (clips.length <= 1) return clips;
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx < 0) return clips;
  const next = clips.slice();
  next.splice(idx, 1);
  return next;
}

/**
 * Cut the output range [outStart, outEnd) out of the video (may split clips). Never leaves zero clips.
 * Remnants shorter than MIN_CLIP_DURATION (source seconds) are dropped rather than kept as slivers.
 * If the cut would remove everything, the input is returned unchanged.
 */
export function removeOutputRange(clips: Clip[], outStart: Seconds, outEnd: Seconds): Clip[] {
  if (!isNum(outStart) || !isNum(outEnd) || clips.length === 0) return clips;
  const a = Math.min(outStart, outEnd);
  const b = Math.max(outStart, outEnd);
  if (b - a <= TIME_EPSILON) return clips;

  const result: Clip[] = [];
  let changed = false;
  let acc = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const cs = acc;
    const ce = acc + clipOutputDuration(c);
    acc = ce;
    const cutA = Math.max(a, cs);
    const cutB = Math.min(b, ce);
    if (cutB - cutA <= TIME_EPSILON) {
      result.push(c);
      continue;
    }
    changed = true;
    const speed = clampSpeed(c.speed);
    // Left remnant ends where the cut starts; the right remnant is computed from sourceEnd so the
    // untouched edge stays bit-exact.
    const leftEnd = c.sourceStart + (cutA - cs) * speed;
    const rightStart = c.sourceEnd - (ce - cutB) * speed;
    const keepLeft = cutA - cs > TIME_EPSILON && leftEnd - c.sourceStart >= MIN_CLIP_DURATION - TIME_EPSILON;
    const keepRight = ce - cutB > TIME_EPSILON && c.sourceEnd - rightStart >= MIN_CLIP_DURATION - TIME_EPSILON;
    if (keepLeft) result.push({ ...c, sourceEnd: leftEnd });
    if (keepRight) result.push({ ...c, id: keepLeft ? newClipId() : c.id, sourceStart: rightStart });
  }
  if (!changed || result.length === 0) return clips;
  return result;
}

/** Change a clip's speed (clamped to [MIN_SPEED, MAX_SPEED]). Non-finite speeds are ignored. */
export function setClipSpeed(clips: Clip[], clipId: string, speed: number): Clip[] {
  if (!isNum(speed)) return clips;
  const s = clamp(speed, MIN_SPEED, MAX_SPEED);
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx < 0 || clips[idx].speed === s) return clips;
  const next = clips.slice();
  next[idx] = { ...clips[idx], speed: s };
  return next;
}

/** Toggle/set clip mute. */
export function setClipMuted(clips: Clip[], clipId: string, muted: boolean): Clip[] {
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx < 0 || !!clips[idx].muted === !!muted) return clips;
  const next = clips.slice();
  next[idx] = { ...clips[idx], muted: !!muted };
  return next;
}

/**
 * Move one edge of a clip to a new SOURCE time, clamped so it never overlaps neighbours,
 * never goes outside [0, sourceDuration] and keeps >= MIN_CLIP_DURATION.
 * An unknown sourceDuration (non-finite or <= 0) does not limit the end edge.
 */
export function trimClip(clips: Clip[], clipId: string, edge: 'start' | 'end', newSourceTime: Seconds, sourceDuration: Seconds): Clip[] {
  if (!isNum(newSourceTime)) return clips;
  const idx = clips.findIndex((c) => c.id === clipId);
  if (idx < 0) return clips;
  const c = clips[idx];
  const prev = idx > 0 ? clips[idx - 1] : null;
  const nextClip = idx < clips.length - 1 ? clips[idx + 1] : null;

  let lo: number;
  let hi: number;
  if (edge === 'start') {
    lo = prev ? Math.max(0, prev.sourceEnd) : 0;
    hi = c.sourceEnd - MIN_CLIP_DURATION;
  } else {
    lo = c.sourceStart + MIN_CLIP_DURATION;
    hi = nextClip ? nextClip.sourceStart : limitOf(sourceDuration);
  }
  if (!(hi >= lo)) return clips; // no legal position (degenerate neighbours) → leave untouched
  const v = clamp(newSourceTime, lo, hi);
  const current = edge === 'start' ? c.sourceStart : c.sourceEnd;
  if (v === current) return clips;
  const next = clips.slice();
  next[idx] = edge === 'start' ? { ...c, sourceStart: v } : { ...c, sourceEnd: v };
  return next;
}

/**
 * Ensure clips are sorted, non-overlapping, inside [0, sourceDuration], valid speeds.
 * Also: drops malformed entries and clips shorter than MIN_CLIP_DURATION (or than the whole source if
 * it is even shorter), fixes duplicate/missing ids, and — when nothing usable remains but the source
 * duration is known — returns one clip covering the whole source, so a video project always has a clip.
 * Unchanged clips keep their object identity.
 */
export function normalizeClips(clips: Clip[], sourceDuration: Seconds): Clip[] {
  const limit = limitOf(sourceDuration);
  const minLen = Math.min(MIN_CLIP_DURATION, limit);
  const list: Clip[] = Array.isArray(clips) ? clips : [];

  const cleaned: Clip[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    let s = raw.sourceStart;
    let e = raw.sourceEnd;
    if (!isNum(s) || !isNum(e)) continue;
    if (e < s) [s, e] = [e, s];
    s = clamp(s, 0, limit);
    e = clamp(e, 0, limit);
    const speed = clampSpeed(raw.speed);
    const muted = raw.muted === undefined ? undefined : !!raw.muted;
    const same = s === raw.sourceStart && e === raw.sourceEnd && speed === raw.speed && muted === raw.muted;
    cleaned.push(same ? raw : withOptional({ ...raw, sourceStart: s, sourceEnd: e, speed }, 'muted', muted));
  }
  // Stable sort by source start (we do not support re-ordering, so source order IS output order).
  cleaned.sort((x, y) => x.sourceStart - y.sourceStart || x.sourceEnd - y.sourceEnd);

  const out: Clip[] = [];
  const seen = new Set<string>();
  let prevEnd = 0;
  for (const c of cleaned) {
    const s = Math.max(c.sourceStart, prevEnd);
    if (c.sourceEnd - s < minLen - TIME_EPSILON) continue;
    let clip = s === c.sourceStart ? c : { ...c, sourceStart: s };
    if (typeof clip.id !== 'string' || clip.id === '' || seen.has(clip.id)) clip = { ...clip, id: newClipId() };
    seen.add(clip.id);
    out.push(clip);
    prevEnd = clip.sourceEnd;
  }

  if (out.length === 0 && Number.isFinite(limit)) {
    return [{ id: newClipId(), sourceStart: 0, sourceEnd: limit, speed: 1 }];
  }
  // Preserve the input reference when nothing changed.
  if (out.length === list.length && out.every((c, i) => c === list[i])) return list;
  return out;
}

/** Set or remove an optional key without leaving `key: undefined` in serialized data. */
function withOptional<T extends object, K extends keyof T>(obj: T, key: K, value: T[K] | undefined): T {
  if (value === undefined) {
    const copy = { ...obj };
    delete copy[key];
    return copy;
  }
  obj[key] = value;
  return obj;
}

// ---------------- Zoom segments (SOURCE time) ----------------

export const MIN_ZOOM_DURATION = 0.4;
export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 5;
/** Default length of a manually added zoom (seconds of source). */
export const DEFAULT_ZOOM_LENGTH = 2.5;
/** Default zoom factor of a manually added zoom. */
export const DEFAULT_ZOOM_SCALE = 1.8;

const clamp01 = (v: unknown, fallback: number): number => (isNum(v) ? clamp(v, 0, 1) : fallback);

/** Valid content-space point (clamped to [0,1]); keeps object identity when already valid. */
function sanitizePoint(p: Point | null | undefined, fx: number, fy: number): Point {
  if (!p || typeof p !== 'object') return { x: fx, y: fy };
  const x = clamp01(p.x, fx);
  const y = clamp01(p.y, fy);
  return x === p.x && y === p.y ? p : { x, y };
}

/** Finite keys, clamped to content space, sorted by time. Keeps identity when already valid. */
function sanitizeTrack(track: FocusKey[]): FocusKey[] {
  let valid = true;
  for (let i = 0; i < track.length; i++) {
    const k = track[i];
    if (!k || !isNum(k.t) || !isNum(k.x) || !isNum(k.y) || k.x < 0 || k.x > 1 || k.y < 0 || k.y > 1 || (i > 0 && track[i - 1] && k.t < track[i - 1].t)) {
      valid = false;
      break;
    }
  }
  if (valid) return track;
  return track
    .filter((k) => k && isNum(k.t) && isNum(k.x) && isNum(k.y))
    .map((k) => (k.x >= 0 && k.x <= 1 && k.y >= 0 && k.y <= 1 ? k : { ...k, x: clamp(k.x, 0, 1), y: clamp(k.y, 0, 1) }))
    .sort((p, q) => p.t - q.t);
}

/** Sanitize every field of a zoom except its timing (which normalizeZooms handles). */
function sanitizeZoomFields(z: ZoomSegment): ZoomSegment {
  const scale = isNum(z.scale) ? clamp(z.scale, MIN_ZOOM_SCALE, MAX_ZOOM_SCALE) : DEFAULT_ZOOM_SCALE;
  const focus = sanitizePoint(z.focus, 0.5, 0.5);
  const mode = z.mode === 'follow' ? 'follow' : 'fixed';
  const track = Array.isArray(z.track) ? sanitizeTrack(z.track) : undefined;
  const auto = z.auto === undefined ? undefined : !!z.auto;
  if (scale === z.scale && focus === z.focus && mode === z.mode && track === z.track && auto === z.auto) return z;
  let next: ZoomSegment = { ...z, scale, focus, mode };
  next = withOptional(next, 'track', track);
  next = withOptional(next, 'auto', auto);
  return next;
}

/**
 * Sort by start, clamp to [0, sourceDuration], enforce min duration, resolve overlaps by trimming the later one.
 * - A zoom that is intrinsically shorter than MIN_ZOOM_DURATION is extended to it (shifted left if it
 *   sits at the very end of the source).
 * - A zoom trimmed by an overlap below MIN_ZOOM_DURATION is dropped.
 * - Malformed entries are dropped; scale/focus/mode/track are sanitized; ids made unique.
 * An unknown sourceDuration (non-finite or <= 0) does not limit the end.
 */
export function normalizeZooms(zooms: ZoomSegment[], sourceDuration: Seconds): ZoomSegment[] {
  const limit = limitOf(sourceDuration);
  const list: ZoomSegment[] = Array.isArray(zooms) ? zooms : [];

  interface Item { z: ZoomSegment; s: number; e: number }
  const items: Item[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object' || !isNum(raw.start) || !isNum(raw.end)) continue;
    const s = clamp(Math.min(raw.start, raw.end), 0, limit);
    const e = clamp(Math.max(raw.start, raw.end), 0, limit);
    items.push({ z: raw, s, e });
  }
  items.sort((p, q) => p.s - q.s || p.e - q.e);

  const out: ZoomSegment[] = [];
  const seen = new Set<string>();
  let prevEnd = 0;
  for (const it of items) {
    let { s, e } = it;
    if (e - s < MIN_ZOOM_DURATION - TIME_EPSILON) {
      // Enforce the minimum duration by growing to the right (or left when out of room at the end).
      e = Math.min(s + MIN_ZOOM_DURATION, limit);
      s = Math.max(0, e - MIN_ZOOM_DURATION);
    }
    if (s < prevEnd) s = prevEnd; // overlap → trim the later segment's start
    if (e - s < MIN_ZOOM_DURATION - TIME_EPSILON) continue;
    let z = sanitizeZoomFields(it.z);
    if (s !== z.start || e !== z.end) z = { ...z, start: s, end: e };
    if (typeof z.id !== 'string' || z.id === '' || seen.has(z.id)) z = { ...z, id: uid('z') };
    seen.add(z.id);
    out.push(z);
    prevEnd = e;
  }
  if (out.length === list.length && out.every((z, i) => z === list[i])) return list;
  return out;
}

/** The free gap [lo, hi] (source time) around position `t`, ignoring zoom `exceptId`. */
function freeGapAround(zooms: ZoomSegment[], t: Seconds, limit: Seconds, exceptId?: string): { lo: number; hi: number } {
  let lo = 0;
  let hi = limit;
  for (const z of zooms) {
    if (!z || z.id === exceptId || !isNum(z.start) || !isNum(z.end)) continue;
    if (z.start <= t) lo = Math.max(lo, z.end);
    else hi = Math.min(hi, z.start);
  }
  return { lo, hi };
}

/** Zooms that are at least partly visible (all of them without clips): cut-out zooms never block editing. */
function visibleZooms(zooms: ZoomSegment[], ranges: readonly SourceRange[] | null): ZoomSegment[] {
  return ranges ? zooms.filter((z) => z && isSourceRangeKept(ranges, z.start, z.end)) : zooms;
}

/** keptSourceRanges(clips), or null when there are no clips to constrain anything (image projects, legacy callers). */
const keptOrNull = (clips: readonly Clip[] | null | undefined): SourceRange[] | null => {
  const ranges = keptSourceRanges(clips);
  return ranges.length > 0 ? ranges : null;
};

/**
 * Create a new zoom starting at source time `tSrc` with default length (2.5s) fitted into free space
 * (shortened if it would overlap the next zoom). Returns null if there is no room (< MIN_ZOOM_DURATION).
 *
 * Details: if `tSrc` lies inside an existing zoom there is no free space there → null. When the gap
 * after `tSrc` is shorter than MIN_ZOOM_DURATION but the whole free gap is long enough, the new zoom
 * is shifted left so it ends at the gap end (so "add zoom" near the end of the video still works).
 * With `clips`, the free space also ends at the cuts around `tSrc` (the zoom stays in the visible part
 * of the video, shifting left before a cut just like at the end of the video) and zooms that were cut
 * out entirely are ignored.
 * `init` may override id/scale/focus/mode/track/auto; if it carries a valid start/end pair, that
 * length is used as the desired length. The returned zoom is NOT inserted into `zooms`.
 */
export function createZoomAt(
  zooms: ZoomSegment[],
  tSrc: Seconds,
  sourceDuration: Seconds,
  init?: Partial<ZoomSegment>,
  clips?: readonly Clip[],
): ZoomSegment | null {
  const limit = limitOf(sourceDuration);
  const ranges = keptOrNull(clips);
  const list = visibleZooms(Array.isArray(zooms) ? zooms : [], ranges);
  const t = clamp(isNum(tSrc) ? tSrc : 0, 0, limit);

  // Inside an existing zoom? (epsilon: a zoom ending exactly at t does not block it)
  for (const z of list) {
    if (z && isNum(z.start) && isNum(z.end) && t + TIME_EPSILON >= z.start && t + TIME_EPSILON < z.end) return null;
  }
  const gap = freeGapAround(list, t, limit);
  const run = ranges ? keptRangeAt(ranges, t) : null;
  const lo = run ? Math.max(gap.lo, run.start) : gap.lo;
  const hi = run ? Math.min(gap.hi, run.end) : gap.hi;
  if (hi - lo < MIN_ZOOM_DURATION - TIME_EPSILON) return null;

  const wanted = init && isNum(init.start) && isNum(init.end) && init.end - init.start >= MIN_ZOOM_DURATION ? init.end - init.start : DEFAULT_ZOOM_LENGTH;
  let start = t;
  const end = Math.min(t + wanted, hi);
  if (end - start < MIN_ZOOM_DURATION) start = Math.max(lo, end - MIN_ZOOM_DURATION);

  const zoom: ZoomSegment = {
    ...(init ?? {}),
    id: init?.id && typeof init.id === 'string' ? init.id : uid('z'),
    start,
    end,
    scale: init?.scale ?? DEFAULT_ZOOM_SCALE,
    focus: init?.focus ?? { x: 0.5, y: 0.5 },
    mode: init?.mode ?? 'fixed',
  };
  return sanitizeZoomFields(zoom);
}

/**
 * Apply a patch to a zoom and re-normalize.
 * Timing patches are constrained to the free gap the zoom currently sits in, so editing one zoom can
 * never trim or delete its neighbours:
 * - patch with only `start` or only `end`  → edge resize (keeps >= MIN_ZOOM_DURATION),
 * - patch with both and the same duration → move (slides until it touches a neighbour),
 * - patch with both and a new duration    → set both, each clamped into the gap.
 * With `clips`, zooms that were cut out entirely are not neighbours (they are invisible, so they must not
 * act as walls); a cut-out zoom the edited one now overlaps is dropped instead.
 */
export function updateZoom(
  zooms: ZoomSegment[],
  id: string,
  patch: Partial<ZoomSegment>,
  sourceDuration: Seconds,
  clips?: readonly Clip[],
): ZoomSegment[] {
  const idx = zooms.findIndex((z) => z.id === id);
  if (idx < 0 || !patch) return zooms;
  const limit = limitOf(sourceDuration);
  const cur = zooms[idx];
  const ranges = keptOrNull(clips);
  const { lo, hi } = freeGapAround(visibleZooms(zooms, ranges), cur.start, limit, id);

  // A patch that re-sends an unchanged edge (UIs often send both) is treated as a single-edge resize.
  const hasStart = isNum(patch.start) && !(isNum(patch.end) && patch.start === cur.start);
  const hasEnd = isNum(patch.end) && !(isNum(patch.start) && patch.end === cur.end && patch.start !== cur.start);
  let start = hasStart ? (patch.start as number) : cur.start;
  let end = hasEnd ? (patch.end as number) : cur.end;
  // A gap narrower than MIN only exists for un-normalized input: then take the patch as-is and let
  // normalizeZooms resolve the overlaps.
  if (hi - lo >= MIN_ZOOM_DURATION && (hasStart || hasEnd)) {
    start = cur.start;
    end = cur.end;
    if (hasStart && hasEnd) {
      const ps = Math.min(patch.start as number, patch.end as number);
      const pe = Math.max(patch.start as number, patch.end as number);
      const dur = pe - ps;
      if (Math.abs(dur - (cur.end - cur.start)) < 1e-6) {
        const d = Math.min(dur, hi - lo);
        start = clamp(ps, lo, hi - d);
        end = start + d;
      } else {
        start = clamp(ps, lo, hi - MIN_ZOOM_DURATION);
        end = clamp(pe, start + MIN_ZOOM_DURATION, hi);
      }
    } else if (hasStart) {
      start = clamp(patch.start as number, lo, Math.max(lo, end - MIN_ZOOM_DURATION));
    } else {
      end = clamp(patch.end as number, Math.min(hi, start + MIN_ZOOM_DURATION), hi);
    }
  }
  // No effective change → keep identity (lets the store skip a no-op undo step).
  if (start === cur.start && end === cur.end && patchIsNoop(cur, patch)) return normalizeZooms(zooms, sourceDuration);
  const next: ZoomSegment = { ...cur, ...patch, id: cur.id, start, end };
  const list = zooms.slice();
  list[idx] = next;
  // The edited zoom claims the source range of cut-out zooms it now overlaps.
  const kept = ranges
    ? list.filter((z) => z === next || !(z && z.start < end && z.end > start && !isSourceRangeKept(ranges, z.start, z.end)))
    : list;
  return normalizeZooms(kept, sourceDuration);
}

/** True when every non-timing field of `patch` already equals the zoom's value (points compared by value). */
function patchIsNoop(z: ZoomSegment, patch: Partial<ZoomSegment>): boolean {
  for (const key of Object.keys(patch) as (keyof ZoomSegment)[]) {
    if (key === 'id' || key === 'start' || key === 'end') continue;
    const a = z[key];
    const b = patch[key];
    if (a === b) continue;
    if (key === 'focus' && a && b && (a as Point).x === (b as Point).x && (a as Point).y === (b as Point).y) continue;
    return false;
  }
  return true;
}

/** The zoom active at source time t, if any. Allocation-free linear scan. */
export function zoomAt(zooms: ZoomSegment[], tSrc: Seconds): ZoomSegment | null {
  if (!isNum(tSrc)) return null;
  // Shift by epsilon so a time that drifted just below a start still counts as inside (later side wins).
  const t = tSrc + TIME_EPSILON;
  for (let i = 0; i < zooms.length; i++) {
    const z = zooms[i];
    if (t >= z.start && t < z.end) return z;
  }
  return null;
}

// ---------------- Text overlays (OUTPUT time) ----------------

export const OVERLAY_FADE = 0.25; // seconds
/** Overlays shorter than this are considered empty and dropped by normalizeOverlays. */
export const MIN_OVERLAY_DURATION = 0.2;
/** Default length of a new overlay. */
export const DEFAULT_OVERLAY_DURATION = 3;
const OVERLAY_STYLES: readonly OverlayStyle[] = ['pill', 'caption', 'title', 'plain'];
const DEFAULT_OVERLAY_POSITION: Point = { x: 0.5, y: 0.8 };
const DEFAULT_OVERLAY_SIZE = 0.045;
const MIN_OVERLAY_SIZE = 0.01;
const MAX_OVERLAY_SIZE = 0.3;
const DEFAULT_OVERLAY_COLOR = '#ffffff';
const DEFAULT_OVERLAY_BACKGROUND = '#111111';

/**
 * appear ∈ [0,1] of an overlay at output time t: linear 0→1 over OVERLAY_FADE after `start`, 1→0 over
 * OVERLAY_FADE before `end`. For overlays shorter than 2*OVERLAY_FADE the ramps meet in the middle.
 * Returns 0 when not visible.
 */
export function overlayAppear(o: TextOverlay, tOut: Seconds): number {
  if (!(tOut >= o.start - TIME_EPSILON && tOut < o.end)) return 0;
  const dur = o.end - o.start;
  if (!(dur > 0)) return 0;
  const fade = Math.min(OVERLAY_FADE, dur / 2);
  const a = Math.min((tOut - o.start) / fade, (o.end - tOut) / fade);
  return a < 0 ? 0 : a > 1 ? 1 : a;
}

/** Overlays visible at output time t with appear (fade) progress. Array order = draw order. */
export function activeOverlays(overlays: TextOverlay[], tOut: Seconds): ActiveOverlay[] {
  const out: ActiveOverlay[] = [];
  if (!isNum(tOut)) return out;
  for (let i = 0; i < overlays.length; i++) {
    const o = overlays[i];
    if (tOut >= o.start - TIME_EPSILON && tOut < o.end) out.push({ overlay: o, appear: overlayAppear(o, tOut) });
  }
  return out;
}

/**
 * Zero-garbage variant of activeOverlays for per-frame hot paths: fills and returns `out`, reusing its
 * ActiveOverlay objects (pass the same array every frame).
 */
export function activeOverlaysInto(overlays: TextOverlay[], tOut: Seconds, out: ActiveOverlay[]): ActiveOverlay[] {
  let n = 0;
  if (isNum(tOut)) {
    for (let i = 0; i < overlays.length; i++) {
      const o = overlays[i];
      if (!(tOut >= o.start - TIME_EPSILON && tOut < o.end)) continue;
      const slot = out[n];
      if (slot) {
        slot.overlay = o;
        slot.appear = overlayAppear(o, tOut);
      } else {
        out[n] = { overlay: o, appear: overlayAppear(o, tOut) };
      }
      n++;
    }
  }
  out.length = n;
  return out;
}

/** Sanitize every non-timing field of an overlay. Keeps identity when already valid. */
function sanitizeOverlayFields(o: TextOverlay): TextOverlay {
  const text = typeof o.text === 'string' ? o.text : o.text == null ? '' : String(o.text);
  const style = OVERLAY_STYLES.includes(o.style) ? o.style : 'caption';
  const position = sanitizePoint(o.position, DEFAULT_OVERLAY_POSITION.x, DEFAULT_OVERLAY_POSITION.y);
  const size = isNum(o.size) ? clamp(o.size, MIN_OVERLAY_SIZE, MAX_OVERLAY_SIZE) : DEFAULT_OVERLAY_SIZE;
  const color = typeof o.color === 'string' && o.color ? o.color : DEFAULT_OVERLAY_COLOR;
  const background = typeof o.background === 'string' && o.background ? o.background : DEFAULT_OVERLAY_BACKGROUND;
  if (text === o.text && style === o.style && position === o.position && size === o.size && color === o.color && background === o.background) return o;
  return { ...o, text, style, position, size, color, background };
}

/**
 * Clamp overlays into [0, outputDuration], drop empty ones (duration < 0.2s).
 * Array order (= draw order) is preserved; overlays may overlap each other. Other fields are
 * sanitized and ids made unique. An unknown outputDuration (non-finite or <= 0) does not limit the end.
 */
export function normalizeOverlays(overlays: TextOverlay[], outputDuration: Seconds): TextOverlay[] {
  const limit = limitOf(outputDuration);
  const list: TextOverlay[] = Array.isArray(overlays) ? overlays : [];
  const out: TextOverlay[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object' || !isNum(raw.start) || !isNum(raw.end)) continue;
    const s = clamp(Math.min(raw.start, raw.end), 0, limit);
    const e = clamp(Math.max(raw.start, raw.end), 0, limit);
    if (e - s < MIN_OVERLAY_DURATION - TIME_EPSILON) continue;
    let o = sanitizeOverlayFields(raw);
    if (s !== o.start || e !== o.end) o = { ...o, start: s, end: e };
    if (typeof o.id !== 'string' || o.id === '' || seen.has(o.id)) o = { ...o, id: uid('o') };
    seen.add(o.id);
    out.push(o);
  }
  if (out.length === list.length && out.every((o, i) => o === list[i])) return list;
  return out;
}

/**
 * Create an overlay at output time t (default 3s, centered low third, 'caption' style).
 * The overlay always contains `tOut`: near the end of the video it is shifted left so it keeps the
 * default length when possible (videos shorter than 3s get an overlay spanning the whole video).
 * An unknown outputDuration (<= 0, e.g. image projects) does not limit it.
 */
export function createOverlayAt(tOut: Seconds, outputDuration: Seconds, text: string): TextOverlay {
  const limit = limitOf(outputDuration);
  const t = clamp(isNum(tOut) ? tOut : 0, 0, limit);
  const len = Math.min(DEFAULT_OVERLAY_DURATION, limit);
  // Start one fade-length before the playhead so the new text is fully visible right where it was added.
  const start = Math.max(0, Math.min(t - OVERLAY_FADE, limit - len));
  return {
    id: uid('o'),
    start,
    end: start + len,
    text: typeof text === 'string' ? text : '',
    // A plain dark caption box (small radius). The fully rounded 'pill' ("Label") is opt-in.
    style: 'caption',
    position: { ...DEFAULT_OVERLAY_POSITION },
    size: DEFAULT_OVERLAY_SIZE,
    color: DEFAULT_OVERLAY_COLOR,
    background: DEFAULT_OVERLAY_BACKGROUND,
  };
}

// ---------------- Formatting ----------------

const pad2 = (n: number): string => (n < 10 ? '0' : '') + n;

/**
 * 75.3 -> "1:15.3" (tenths) or "1:15" when `tenths` is false. Hours when >= 3600.
 * Time is truncated (like a media player: "0:05.2" until 5.3s is actually reached); a 1e-6 nudge
 * absorbs float drift (4.9999999999 → "0:05.0"). Negative / NaN / Infinity format as zero.
 */
export function formatTime(t: Seconds, tenths = true): string {
  const v = isNum(t) && t > 0 ? t : 0;
  // Work in integer tenths to avoid "0:59.10"-style carry bugs.
  const totalTenths = Math.floor(v * 10 + 1e-6);
  const totalSeconds = Math.floor(totalTenths / 10);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const base = h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
  return tenths ? `${base}.${totalTenths % 10}` : base;
}
