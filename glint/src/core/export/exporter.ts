/**
 * OWNER: agent "export" (Phase 1).
 * Frame-accurate offline export with mediabunny (WebCodecs): MP4 (H.264/AAC, falls back to Opus audio),
 * WebM (VP9/Opus) and GIF (gifenc). Also still-image export for screenshot projects.
 */
import type { AudioCodec, VideoCodec } from 'mediabunny';
import type { ExportOptions, ExportProgress, ExportResult, ImageExportOptions, Project, ProjectMedia, Size } from '../types';

export interface ContainerCapability {
  video: VideoCodec;
  audio: AudioCodec | null;
}

export interface ExportCapabilities {
  mp4: ContainerCapability | null;
  webm: ContainerCapability | null;
  gif: boolean;
}

/** Probe what this browser can encode at the given size/fps. Cached per size+fps. */
export async function getExportCapabilities(size: Size, fps: number): Promise<ExportCapabilities> { void size; void fps; throw new Error('TODO'); }

/** Output pixel size the export will use. */
export function exportSize(project: Project, opts: ExportOptions): Size { void project; void opts; throw new Error('TODO'); }

/** Rough output size estimate in bytes (for the export dialog). */
export function estimateExportBytes(project: Project, opts: ExportOptions): number { void project; void opts; throw new Error('TODO'); }

export interface ExportControl {
  signal?: AbortSignal;
  onProgress?: (p: ExportProgress) => void;
}

/** Render + encode the whole edited video. Rejects with an AbortError (DOMException name 'AbortError') if aborted. */
export async function exportVideo(project: Project, media: ProjectMedia, opts: ExportOptions, ctl?: ExportControl): Promise<ExportResult> {
  void project; void media; void opts; void ctl; throw new Error('TODO');
}

/** Render a still (image projects, or the current frame of a video project at output time `atTime`). */
export async function exportImage(project: Project, media: ProjectMedia, opts: ImageExportOptions, atTime?: number): Promise<ExportResult> {
  void project; void media; void opts; void atTime; throw new Error('TODO');
}

/** "my-demo-2026-11-29.mp4" — safe ASCII-ish slug of the project name + extension. */
export function suggestFileName(project: Project, ext: string): string { void project; void ext; throw new Error('TODO'); }
