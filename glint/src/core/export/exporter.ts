/**
 * OWNER: agent "export" (Phase 1).
 * Frame-accurate offline export with mediabunny (WebCodecs): MP4 (H.264/AAC, falls back to Opus audio),
 * WebM (VP9/Opus) and GIF (gifenc). Also still-image export for screenshot projects.
 *
 * Module map (all in core/export):
 *   capabilities.ts  encoder probing (cached)          sizing.ts  output sizes, frame counts, estimates
 *   session.ts       per-frame decode + compositor      frames.ts  monotonic frame iterators (mediabunny)
 *   video.ts         MP4/WebM/GIF encoding              audio.ts   edited soundtrack (cuts, speed, gain)
 *   gif.ts           palette/dither/delta GIF writer    image.ts   PNG/JPEG/WebP stills
 *   naming.ts        file names                         errors.ts  ExportError codes + AbortError
 *
 * Errors: user-facing failures reject with an ExportError (stable `code`, see errors.ts); a canceled
 * export rejects with a DOMException named 'AbortError'.
 */
import type { ExportOptions, ExportProgress, ExportResolution, ExportResult, ImageExportOptions, Project, ProjectMedia, Size } from '../types';
import { getOutputDuration } from '../timeline';
import { cachedCapabilities, probeCapabilities, type ExportCapabilities } from './capabilities';
import { ExportError } from './errors';
import { encodeImage } from './image';
import { fileNameFor } from './naming';
import {
  cameraMotionFraction,
  estimateGifBytes,
  estimateVideoBytes,
  exportSizeFor,
  frameCount,
  maxVideoResolution,
  sanitizeGifFps,
  screenSizeOf,
} from './sizing';
import { encodeGif, encodeVideo, sanitizeVideoFps } from './video';

export type { ContainerCapability, ExportCapabilities } from './capabilities';
export { ExportError, isAbortError, type ExportErrorCode } from './errors';
export { imageExportSize } from './sizing';

/** Probe what this browser can encode at the given size/fps. Cached per size+fps. */
export async function getExportCapabilities(size: Size, fps: number): Promise<ExportCapabilities> {
  return probeCapabilities(size, fps);
}

/** Output pixel size the export will use. */
export function exportSize(project: Project, opts: ExportOptions): Size {
  return exportSizeFor(project, opts);
}

/**
 * Highest MP4/WebM resolution that doesn't upscale this project's screen recording (720p minimum).
 * Higher choices are capped to it by exportSize(); the export dialog can use this to label them.
 */
export function maxExportResolution(project: Project): ExportResolution {
  return maxVideoResolution(project.settings, screenSizeOf(project));
}

/** Rough output size estimate in bytes (for the export dialog). */
export function estimateExportBytes(project: Project, opts: ExportOptions): number {
  const duration = getOutputDuration(project.clips ?? []);
  if (project.kind !== 'video' || !(duration > 0)) return 0;
  const size = exportSizeFor(project, opts);
  const motion = cameraMotionFraction(project);
  if (opts.format === 'gif') return estimateGifBytes(size, frameCount(duration, sanitizeGifFps(opts.gifFps)), motion);

  const fps = sanitizeVideoFps(opts.fps);
  const caps = cachedCapabilities(size, fps);
  const cap = opts.format === 'mp4' ? caps?.mp4 : caps?.webm;
  const videoCodec = cap?.video ?? (opts.format === 'mp4' ? 'avc' : 'vp9');
  const audioCodec = cap ? cap.audio : opts.format === 'mp4' ? 'aac' : 'opus';
  const audible = project.screen.hasAudio && !project.settings.audio.muted && project.settings.audio.volume > 0;
  return estimateVideoBytes({
    size,
    duration,
    fps,
    quality: opts.quality,
    videoCodec,
    audioCodec: audible && (audioCodec === 'aac' || audioCodec === 'opus') ? audioCodec : null,
    motionFraction: motion,
  });
}

export interface ExportControl {
  signal?: AbortSignal;
  onProgress?: (p: ExportProgress) => void;
}

/** Render + encode the whole edited video. Rejects with an AbortError (DOMException name 'AbortError') if aborted. */
export async function exportVideo(project: Project, media: ProjectMedia, opts: ExportOptions, ctl?: ExportControl): Promise<ExportResult> {
  if (opts.format === 'gif') return encodeGif(project, media, opts, ctl);
  if (opts.format === 'mp4' || opts.format === 'webm') return encodeVideo(project, media, opts, ctl);
  throw new ExportError('codec', `Unknown export format: ${String((opts as { format?: unknown }).format)}`);
}

/** Render a still (image projects, or the current frame of a video project at output time `atTime`). */
export async function exportImage(project: Project, media: ProjectMedia, opts: ImageExportOptions, atTime?: number): Promise<ExportResult> {
  return encodeImage(project, media, opts, atTime);
}

/** "my-demo-2026-11-29.mp4" — safe ASCII-ish slug of the project name + extension. */
export function suggestFileName(project: Project, ext: string): string {
  return fileNameFor(project?.name ?? '', ext);
}
