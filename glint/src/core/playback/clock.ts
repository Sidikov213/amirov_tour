/**
 * Pure, allocation-light helpers for the preview engine: clip tables, source↔output mapping within a
 * clip, boundary lookahead, audio rules and canvas fitting. No DOM access (unit-tested in node).
 */
import type { AudioSettings, Clip, Seconds, Size } from '../types';
import { clampSpeed, clipOutputDuration, TIME_EPSILON } from '../timeline';

/**
 * Two clips are "contiguous" when the next one starts where the previous one ends in source time
 * (e.g. a clip split to give its second half another speed). Crossing such a boundary needs no seek —
 * only a playbackRate / mute change. One millisecond is far below a frame and above float drift.
 */
export const CONTIGUOUS_EPSILON = 1e-3;

/** Duration of one display frame we plan for when looking ahead at clip ends (60 Hz). */
export const DISPLAY_FRAME = 1 / 60;

/** Output start time of every clip, written into `out` (reused between calls). */
export function clipStartsInto(clips: Clip[], out: number[]): number[] {
  let acc = 0;
  out.length = clips.length;
  for (let i = 0; i < clips.length; i++) {
    out[i] = acc;
    acc += clipOutputDuration(clips[i]);
  }
  return out;
}

/**
 * Output time of source time `src` played inside clip `clip` (which starts at output `clipStart`).
 * The source time is clamped into the clip so a video that overshot the end by a frame never maps
 * past the clip's output end.
 */
export function clipSourceToOutput(clip: Clip, clipStart: Seconds, src: Seconds): Seconds {
  const s = src < clip.sourceStart ? clip.sourceStart : src > clip.sourceEnd ? clip.sourceEnd : src;
  const t = clipStart + (s - clip.sourceStart) / clampSpeed(clip.speed);
  return Number.isFinite(t) ? t : clipStart;
}

/** True when clip `i + 1` continues exactly where clip `i` ends (no seek needed between them). */
export function isContiguous(clips: Clip[], i: number): boolean {
  const a = clips[i];
  const b = clips[i + 1];
  return !!a && !!b && Math.abs(b.sourceStart - a.sourceEnd) < CONTIGUOUS_EPSILON;
}

/**
 * Index of the first clip after `from` that requires a seek to reach (its source start is not
 * where the previous clip ends), or -1 when playback can run to the end without seeking.
 */
export function nextDiscontinuity(clips: Clip[], from: number): number {
  for (let i = Math.max(0, from); i < clips.length - 1; i++) {
    if (!isContiguous(clips, i)) return i + 1;
  }
  return -1;
}

/**
 * Where source time `src` falls in `clips`:
 *  - index of the clip containing it (sourceStart <= src < sourceEnd), `inside = true`;
 *  - otherwise the index of the first clip starting after it (src sits in a cut), `inside = false`;
 *  - `index = -1` when src is past the last clip.
 * Writes into `out` to stay allocation-free.
 */
export interface SourceLookup {
  index: number;
  inside: boolean;
}
export function locateSource(clips: Clip[], src: Seconds, out: SourceLookup): SourceLookup {
  out.index = -1;
  out.inside = false;
  if (!Number.isFinite(src)) return out;
  const t = src + TIME_EPSILON; // a time that drifted just below a start still belongs to that clip
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (t < c.sourceEnd) {
      out.index = i;
      out.inside = t >= c.sourceStart;
      return out;
    }
  }
  return out;
}

/**
 * How early (in source seconds) we treat the clip end as reached while playing at `rate`.
 * The <video> picks the frame to present up to one display frame ahead of `currentTime`, so we switch
 * one display frame early: at most ~16 ms × rate of the clip end is lost, but a frame that was cut
 * out is never drawn.
 */
export function boundaryLookahead(rate: number): Seconds {
  return DISPLAY_FRAME * clampSpeed(rate);
}

/** Whether the screen audio must be silent for `clip` (clip mute, global mute, or muted sped-up clips). */
export function clipAudioMuted(clip: Clip | undefined, audio: AudioSettings | undefined): boolean {
  if (!audio) return !!clip?.muted;
  if (audio.muted) return true;
  if (!clip) return false;
  if (clip.muted) return true;
  return !!audio.muteSpedUp && Math.abs(clampSpeed(clip.speed) - 1) > 1e-6;
}

/**
 * Element volume (0..1) for the project gain × preview volume. Gains above 1 cannot be expressed on a
 * media element without Web Audio; the preview clamps them (export applies the real gain).
 */
export function elementVolume(audio: AudioSettings | undefined, previewVolume: number): number {
  const g = audio && Number.isFinite(audio.volume) ? audio.volume : 1;
  const p = Number.isFinite(previewVolume) ? previewVolume : 1;
  const v = g * p;
  return v > 0 ? (v < 1 ? v : 1) : 0;
}

/**
 * Largest integer size with the aspect of `aspect` that fits inside `viewport`, with the shorter side
 * capped at `maxShort`. Never smaller than 2×2 (a zero-sized canvas cannot be drawn to or measured).
 */
export function fitSize(viewport: Size, aspect: Size, maxShort: number): Size {
  const ar = aspect.w > 0 && aspect.h > 0 && Number.isFinite(aspect.w / aspect.h) ? aspect.w / aspect.h : 16 / 9;
  let vw = Number.isFinite(viewport.w) ? Math.floor(viewport.w) : 0;
  let vh = Number.isFinite(viewport.h) ? Math.floor(viewport.h) : 0;
  vw = Math.max(2, vw);
  vh = Math.max(2, vh);
  let w: number;
  let h: number;
  if (vw / vh > ar) {
    h = vh;
    w = Math.round(vh * ar);
  } else {
    w = vw;
    h = Math.round(vw / ar);
  }
  const cap = Number.isFinite(maxShort) && maxShort > 0 ? maxShort : Infinity;
  const short = Math.min(w, h);
  if (short > cap) {
    const k = cap / short;
    w = Math.round(w * k);
    h = Math.round(h * k);
  }
  return { w: Math.max(2, Math.min(w, vw)), h: Math.max(2, Math.min(h, vh)) };
}

/** Clamp an output time into [0, duration] (NaN → 0). */
export function clampOutputTime(t: Seconds, duration: Seconds): Seconds {
  if (!Number.isFinite(t) || t <= 0) return t === Infinity && duration > 0 ? duration : 0;
  return duration > 0 ? (t < duration ? t : duration) : 0;
}
