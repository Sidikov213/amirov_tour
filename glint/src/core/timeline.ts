/**
 * OWNER: agent "timeline" (Phase 1).
 * Pure functions mapping output time <-> source time and editing clips/zooms/overlays.
 * All functions are immutable: they return new arrays and never mutate inputs.
 */
import type { Clip, Seconds, TextOverlay, ZoomSegment, ActiveOverlay } from './types';

export const MIN_CLIP_DURATION = 0.1; // source seconds
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 16;

/** Output duration of a clip. */
export function clipOutputDuration(c: Clip): Seconds { void c; throw new Error('TODO'); }

/** Total output duration. */
export function getOutputDuration(clips: Clip[]): Seconds { void clips; throw new Error('TODO'); }

/** Output time at which each clip starts (same length as clips). */
export function clipOutputStarts(clips: Clip[]): Seconds[] { void clips; throw new Error('TODO'); }

export interface SourcePosition {
  clipIndex: number;
  clip: Clip;
  sourceTime: Seconds;
  /** Output time at which this clip starts. */
  clipOutputStart: Seconds;
}

/**
 * Map output time to source time. Times < 0 clamp to the first frame, times >= duration clamp to
 * the last frame of the last clip (sourceEnd - 1e-3). Returns null only when clips is empty.
 */
export function outputToSource(clips: Clip[], tOut: Seconds): SourcePosition | null { void clips; void tOut; throw new Error('TODO'); }

/** Map source time to output time. Returns null if that source time was cut out. */
export function sourceToOutput(clips: Clip[], tSrc: Seconds): Seconds | null { void clips; void tSrc; throw new Error('TODO'); }

/** Split the clip under output time tOut into two. No-op if too close to a boundary (< MIN_CLIP_DURATION). */
export function splitAt(clips: Clip[], tOut: Seconds): Clip[] { void clips; void tOut; throw new Error('TODO'); }

/** Remove a clip. Never removes the last remaining clip (returns input unchanged). */
export function removeClip(clips: Clip[], clipId: string): Clip[] { void clips; void clipId; throw new Error('TODO'); }

/** Cut the output range [outStart, outEnd) out of the video (may split clips). Never leaves zero clips. */
export function removeOutputRange(clips: Clip[], outStart: Seconds, outEnd: Seconds): Clip[] { void clips; void outStart; void outEnd; throw new Error('TODO'); }

/** Change a clip's speed (clamped to [MIN_SPEED, MAX_SPEED]). */
export function setClipSpeed(clips: Clip[], clipId: string, speed: number): Clip[] { void clips; void clipId; void speed; throw new Error('TODO'); }

/** Toggle/set clip mute. */
export function setClipMuted(clips: Clip[], clipId: string, muted: boolean): Clip[] { void clips; void clipId; void muted; throw new Error('TODO'); }

/**
 * Move one edge of a clip to a new SOURCE time, clamped so it never overlaps neighbours,
 * never goes outside [0, sourceDuration] and keeps >= MIN_CLIP_DURATION.
 */
export function trimClip(clips: Clip[], clipId: string, edge: 'start' | 'end', newSourceTime: Seconds, sourceDuration: Seconds): Clip[] {
  void clips; void clipId; void edge; void newSourceTime; void sourceDuration; throw new Error('TODO');
}

/** Ensure clips are sorted, non-overlapping, inside [0, sourceDuration], valid speeds. */
export function normalizeClips(clips: Clip[], sourceDuration: Seconds): Clip[] { void clips; void sourceDuration; throw new Error('TODO'); }

// ---------------- Zoom segments (SOURCE time) ----------------

export const MIN_ZOOM_DURATION = 0.4;
export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 5;

/** Sort by start, clamp to [0, sourceDuration], enforce min duration, resolve overlaps by trimming the later one. */
export function normalizeZooms(zooms: ZoomSegment[], sourceDuration: Seconds): ZoomSegment[] { void zooms; void sourceDuration; throw new Error('TODO'); }

/**
 * Create a new zoom starting at source time `tSrc` with default length (2.5s) fitted into free space
 * (shortened if it would overlap the next zoom). Returns null if there is no room (< MIN_ZOOM_DURATION).
 */
export function createZoomAt(zooms: ZoomSegment[], tSrc: Seconds, sourceDuration: Seconds, init?: Partial<ZoomSegment>): ZoomSegment | null {
  void zooms; void tSrc; void sourceDuration; void init; throw new Error('TODO');
}

/** Apply a patch to a zoom and re-normalize. */
export function updateZoom(zooms: ZoomSegment[], id: string, patch: Partial<ZoomSegment>, sourceDuration: Seconds): ZoomSegment[] {
  void zooms; void id; void patch; void sourceDuration; throw new Error('TODO');
}

/** The zoom active at source time t, if any. */
export function zoomAt(zooms: ZoomSegment[], tSrc: Seconds): ZoomSegment | null { void zooms; void tSrc; throw new Error('TODO'); }

// ---------------- Text overlays (OUTPUT time) ----------------

export const OVERLAY_FADE = 0.25; // seconds

/** Overlays visible at output time t with appear (fade) progress. */
export function activeOverlays(overlays: TextOverlay[], tOut: Seconds): ActiveOverlay[] { void overlays; void tOut; throw new Error('TODO'); }

/** Clamp overlays into [0, outputDuration], drop empty ones (duration < 0.2s). */
export function normalizeOverlays(overlays: TextOverlay[], outputDuration: Seconds): TextOverlay[] { void overlays; void outputDuration; throw new Error('TODO'); }

/** Create an overlay at output time t (default 3s, centered low third, 'pill' style). */
export function createOverlayAt(tOut: Seconds, outputDuration: Seconds, text: string): TextOverlay { void tOut; void outputDuration; void text; throw new Error('TODO'); }

// ---------------- Formatting ----------------

/** 75.3 -> "1:15.3" (tenths) or "1:15" when `tenths` is false. Hours when >= 3600. */
export function formatTime(t: Seconds, tenths?: boolean): string { void t; void tenths; throw new Error('TODO'); }
