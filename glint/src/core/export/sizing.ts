/**
 * Pure size / frame-count / file-size math for exports (no DOM, unit-tested in Node).
 */
import type { ExportOptions, ExportQuality, ExportResolution, Project, ProjectSettings, Size } from '../types';
import { computeLayout, getOutputSize, sanitizeSize } from '../render/layout';
import { getOutputDuration, isSourceRangeKept, keptSourceRanges } from '../timeline';

export const RESOLUTION_SHORT_SIDE: Record<ExportResolution, number> = {
  '720p': 720,
  '1080p': 1080,
  '1440p': 1440,
  '2160p': 2160,
};

const STANDARD_SHORT_SIDES = [720, 1080, 1440, 2160];

/**
 * How far past 1:1 (output px per source px) a video export may go before we drop to a lower step.
 * 1.15 lets a 1080p recording with default padding (native ≈ 1170px) export at 1080p... and a
 * 1440p-native one at 1440p, but stops a 1080p source from being blown up to 4K (bigger file, no detail).
 */
const UPSCALE_TOLERANCE = 1.15;

/**
 * Longest output side for video. Hardware H.264/VP9 encoders commonly top out at 4096; ultra-wide
 * 'auto' layouts would otherwise ask for 7680×2160 and fail to configure.
 */
export const MAX_VIDEO_LONG_SIDE = 4096;

/** Longest side of a still image export (37 MP at 16:9: plenty, and allocatable everywhere). */
export const MAX_IMAGE_LONG_SIDE = 8192;
/** Base (scale 1) still sizes stay within these short sides. */
const MIN_IMAGE_SHORT_SIDE = 480;
const MAX_IMAGE_BASE_SHORT_SIDE = 2160;

export const DEFAULT_GIF_WIDTH = 720;
export const DEFAULT_GIF_FPS = 15;
const MIN_GIF_WIDTH = 120;
const MAX_GIF_WIDTH = 1920;
/** Browsers clamp GIF delays below 2 centiseconds to 100 ms, so anything above 50 fps breaks; 30 is the sane cap. */
const MAX_GIF_FPS = 30;

const isPos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** Nearest even integer >= 2 (encoders want even dimensions). */
export const even = (v: number): number => Math.max(2, 2 * Math.round(v / 2));
/** Largest even integer <= v (>= 2). */
const evenFloor = (v: number): number => Math.max(2, 2 * Math.floor(v / 2));

/** Screen size of a project, sanitized (falls back to 1920×1080 when unknown). */
export function screenSizeOf(project: Project): Size {
  return sanitizeSize({ w: project.screen?.width, h: project.screen?.height });
}

/**
 * Output short side at which the screen content is drawn 1:1 with the (cropped) source pixels.
 * Measured on a reference layout, so padding, chrome bar and fixed aspects are all accounted for.
 */
export function nativeShortSide(settings: ProjectSettings, screen: Size): number {
  const s = sanitizeSize(screen);
  const ref = getOutputSize(settings, s, 1080);
  const layout = computeLayout(settings, s, ref);
  const refShort = Math.min(ref.w, ref.h);
  if (!(layout.content.w > 0 && layout.sourceCrop.w > 0)) return refShort;
  return refShort * (layout.sourceCrop.w / layout.content.w);
}

/** Highest standard export resolution that doesn't upscale the source (720p at minimum). */
export function maxVideoResolution(settings: ProjectSettings, screen: Size): ExportResolution {
  const cap = nativeShortSide(settings, screen) * UPSCALE_TOLERANCE;
  let best: ExportResolution = '720p';
  for (const r of Object.keys(RESOLUTION_SHORT_SIDE) as ExportResolution[]) {
    if (RESOLUTION_SHORT_SIDE[r] <= cap) best = r;
  }
  return best;
}

/** Shrink `size` (keeping the layout's aspect) until its long side fits `maxLong`. */
function fitLongSide(settings: ProjectSettings, screen: Size, size: Size, maxLong: number): Size {
  const long = Math.max(size.w, size.h);
  if (long <= maxLong) return size;
  const short = Math.min(size.w, size.h);
  return getOutputSize(settings, screen, evenFloor((short * maxLong) / long));
}

/** Pixel size of an MP4/WebM export: the requested short side, capped to avoid pointless upscaling. */
export function videoExportSize(settings: ProjectSettings, screen: Size, resolution: ExportResolution): Size {
  const s = sanitizeSize(screen);
  const target = RESOLUTION_SHORT_SIDE[resolution] ?? 1080;
  const limit = RESOLUTION_SHORT_SIDE[maxVideoResolution(settings, s)];
  const short = Math.min(target, Math.max(STANDARD_SHORT_SIDES[0], limit));
  return fitLongSide(settings, s, getOutputSize(settings, s, short), MAX_VIDEO_LONG_SIDE);
}

export function sanitizeGifWidth(w: number | undefined): number {
  return even(clamp(isPos(w) ? w : DEFAULT_GIF_WIDTH, MIN_GIF_WIDTH, MAX_GIF_WIDTH));
}

export function sanitizeGifFps(fps: number | undefined): number {
  return clamp(isPos(fps) ? Math.round(fps) : DEFAULT_GIF_FPS, 1, MAX_GIF_FPS);
}

/** GIF size: exactly `gifWidth` wide (even), height from the layout's aspect. */
export function gifExportSize(settings: ProjectSettings, screen: Size, gifWidth: number | undefined): Size {
  const w = sanitizeGifWidth(gifWidth);
  const ref = getOutputSize(settings, sanitizeSize(screen), 1080);
  return { w, h: even((w * ref.h) / ref.w) };
}

/**
 * Base (scale 1) size of a still: content drawn ~1:1 with the source pixels, with the short side kept
 * in [480, 2160]. `scale` multiplies it; the long side is capped at MAX_IMAGE_LONG_SIDE.
 */
export function imageExportSize(settings: ProjectSettings, screen: Size, scale: number): Size {
  const s = sanitizeSize(screen);
  const base = clamp(Math.round(nativeShortSide(settings, s)), MIN_IMAGE_SHORT_SIDE, MAX_IMAGE_BASE_SHORT_SIDE);
  const k = scale === 2 || scale === 3 ? scale : 1;
  return fitLongSide(settings, s, getOutputSize(settings, s, base * k), MAX_IMAGE_LONG_SIDE);
}

/** Output size for any export options (GIF uses gifWidth, video the resolution). */
export function exportSizeFor(project: Project, opts: ExportOptions): Size {
  const screen = screenSizeOf(project);
  return opts.format === 'gif'
    ? gifExportSize(project.settings, screen, opts.gifWidth)
    : videoExportSize(project.settings, screen, opts.resolution);
}

/** Number of frames for `duration` seconds at `fps` (>= 1 for any positive duration, 0 otherwise). */
export function frameCount(duration: number, fps: number): number {
  if (!(isPos(duration) && isPos(fps))) return 0;
  return Math.max(1, Math.round(duration * fps));
}

/**
 * GIF frame delays in ms. GIF stores centiseconds, so 15 fps (6.67 cs) can't be exact; the error is
 * diffused (7,7,6,7,7,6…) so the total length matches the video instead of drifting by 5%.
 */
export function gifFrameDelayMs(index: number, fps: number): number {
  const cs = Math.round(((index + 1) * 100) / fps) - Math.round((index * 100) / fps);
  return Math.max(2, cs) * 10;
}

// ---------------------------------------------------------------------------
// Size estimates
// ---------------------------------------------------------------------------

/** mediabunny's Quality → bitrate factor (src/encode.ts): 0.3·e^(2.5538·q). */
const QUALITY_LEVEL: Record<ExportQuality, number> = { low: 0.25, medium: 0.5, high: 0.75, 'very-high': 1 };
const bitrateFactor = (q: ExportQuality): number => 0.3 * Math.exp(2.5538 * (QUALITY_LEVEL[q] ?? 0.75));
const CODEC_EFFICIENCY: Record<string, number> = { avc: 1, hevc: 0.6, vp9: 0.6, av1: 0.4, vp8: 1.2 };

/**
 * mediabunny encodes with a constant quantizer when it can, so screen recordings (mostly static) come
 * out far below its nominal bitrate. Measured on the synthetic fixtures (dev/export): H.264 ≈ 0.25–0.4×
 * nominal, VP9 ≈ 0.2×. Real screens carry more detail (text, photos), so these factors sit ~1.5× above
 * the measurements: the dialog should rather over- than under-promise.
 */
const SCREEN_CONTENT_FACTOR: Record<string, number> = { avc: 0.45, hevc: 0.35, vp9: 0.3, av1: 0.3, vp8: 0.45 };

/** Nominal bitrate (bits/s) mediabunny would target for this codec/size/quality. */
export function nominalVideoBitrate(codec: string, size: Size, quality: ExportQuality): number {
  const pixels = Math.max(1, size.w * size.h);
  const base = 3_000_000 * Math.pow(pixels / (1920 * 1080), 0.95);
  return base * (CODEC_EFFICIENCY[codec] ?? 1) * bitrateFactor(quality);
}

/** Audio bitrate (bits/s) used by the exporter for this codec (stereo). */
export function audioBitrate(codec: 'aac' | 'opus'): number {
  // Audio is always encoded at QUALITY_HIGH (see video.ts): AAC snaps to 192k, Opus ≈ 130k.
  return codec === 'aac' ? 192_000 : 130_000;
}

export interface EstimateInput {
  size: Size;
  duration: number;
  fps: number;
  quality: ExportQuality;
  videoCodec: string;
  audioCodec: 'aac' | 'opus' | null;
  /** Fraction of the time the camera is moving (zoom transitions): those frames cost much more. */
  motionFraction: number;
}

export function estimateVideoBytes(e: EstimateInput): number {
  if (!(e.duration > 0)) return 0;
  const nominal = nominalVideoBitrate(e.videoCodec, e.size, e.quality);
  // More frames per second cost more bits, but sub-linearly (deltas between frames get smaller).
  const fpsFactor = Math.pow(Math.max(1, e.fps) / 30, 0.3);
  // Camera moves re-encode the whole picture: up to ~2× while the camera is in motion.
  const content = (SCREEN_CONTENT_FACTOR[e.videoCodec] ?? 0.45) * (1 + clamp(e.motionFraction, 0, 1));
  const video = (nominal * fpsFactor * content * e.duration) / 8;
  const audio = e.audioCodec ? (audioBitrate(e.audioCodec) * e.duration) / 8 : 0;
  // Container overhead is ~1% for these sizes.
  return Math.round((video + audio) * 1.01 + 4096);
}

/**
 * GIF bytes: the first frame is a full picture (~0.3 B/px for screen content); later frames only
 * encode pixels that changed (the rest are transparent and LZW-compress to almost nothing, ~0.02 B/px),
 * except while the camera moves (~0.15 B/px). Measured on the fixtures at 0.1 / 0.008 / 0.055 B/px,
 * padded ~3× for real, busier screens.
 */
export function estimateGifBytes(size: Size, frames: number, motionFraction: number): number {
  if (!(frames > 0)) return 0;
  const px = size.w * size.h;
  const motion = clamp(motionFraction, 0, 1);
  const perFrame = px * (0.15 * motion + 0.02 * (1 - motion));
  return Math.round(px * 0.3 + perFrame * Math.max(0, frames - 1) + 1024);
}

/** Rough fraction of the output timeline during which the camera is in a zoom transition. */
export function cameraMotionFraction(project: Project): number {
  const duration = getOutputDuration(project.clips ?? []);
  if (!(duration > 0)) return 0;
  const T = isPos(project.settings?.camera?.transition) ? project.settings.camera.transition : 0.8;
  const kept = keptSourceRanges(project.clips);
  let moving = 0;
  for (const z of project.zooms ?? []) {
    const len = z.end - z.start;
    if (!(len > 0) || !isSourceRangeKept(kept, z.start, z.end)) continue; // cut-out zooms never move the camera
    // In + out transitions; 'follow' zooms pan during the hold, count half of it.
    moving += Math.min(len, 2 * T) + (z.mode === 'follow' ? Math.max(0, len - 2 * T) * 0.5 : 0);
  }
  return clamp(moving / duration, 0, 1);
}
