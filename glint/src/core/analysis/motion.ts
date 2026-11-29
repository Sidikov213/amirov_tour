/**
 * OWNER: agent "analysis" (Phase 1).
 * PURE motion analysis used by auto-zoom. No DOM, no mediabunny — unit-testable in node.
 */
import type { ActivitySample, AutoZoomOptions, Rect, Seconds, ZoomSegment } from '../types';

/** A downscaled luminance frame. */
export interface GrayFrame {
  t: Seconds;
  w: number;
  h: number;
  data: Uint8Array;
}

/** RGBA → luminance (Rec.601), optionally restricted to a normalized crop rect. */
export function toGray(rgba: Uint8ClampedArray, w: number, h: number, t: Seconds, crop?: Rect | null): GrayFrame {
  void rgba; void w; void h; void t; void crop; throw new Error('TODO');
}

/** Compare two frames → activity (changed fraction, bbox, centroid in normalized coords). Noise-robust (threshold + small-blob suppression). */
export function diffFrames(prev: GrayFrame, cur: GrayFrame): ActivitySample { void prev; void cur; throw new Error('TODO'); }

/** Activity series for consecutive frames (first sample has changed=0). */
export function computeActivity(frames: Iterable<GrayFrame>): ActivitySample[] { void frames; throw new Error('TODO'); }

/**
 * Turn an activity series into zoom segments (source time).
 * Heuristics: zoom when change is CONCENTRATED (bbox small: typing, clicking, cursor work) and sustained;
 * never zoom on global changes (scrolls, page loads, window switches); merge nearby moments with similar
 * focus; respect minDuration/maxPerMinute; scale from bbox size (clamped 1.4..2.6, default ~1.8);
 * set mode 'follow' + smoothed track when the focus drifts inside a segment; mark auto: true.
 */
export function detectZooms(samples: ActivitySample[], duration: Seconds, opts?: AutoZoomOptions): ZoomSegment[] {
  void samples; void duration; void opts; throw new Error('TODO');
}
