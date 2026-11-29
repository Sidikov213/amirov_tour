/**
 * OWNER: agent "analysis" (Phase 1).
 * Media helpers built on mediabunny + DOM: probing, fixing MediaRecorder output, thumbnails, waveform, filmstrip.
 */
import type { MediaKind, Seconds } from '../types';

export interface MediaInfo {
  kind: MediaKind;
  mimeType: string;
  width: number;
  height: number;
  duration: Seconds;
  hasAudio: boolean;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
}

export function isImageBlob(b: Blob & { name?: string }): boolean { void b; throw new Error('TODO'); }
export function isVideoBlob(b: Blob & { name?: string }): boolean { void b; throw new Error('TODO'); }

/** Probe a video or image blob. Throws a friendly Error for unsupported files. */
export async function probeMedia(blob: Blob): Promise<MediaInfo> { void blob; throw new Error('TODO'); }

/**
 * MediaRecorder WebM files have no duration/cues → slow & broken seeking. Remux (no re-encode) with
 * mediabunny into a clean WebM (or MP4 if the codecs need it). Falls back to the input on failure.
 */
export async function prepareRecording(blob: Blob, onProgress?: (p: number) => void): Promise<Blob> { void blob; void onProgress; throw new Error('TODO'); }

/** JPEG data URL thumbnail (max width 480 by default). For videos uses the frame at `atTime` (default 10% in, max 1s). */
export async function makeThumbnail(blob: Blob, kind: MediaKind, atTime?: Seconds, maxWidth?: number): Promise<string> {
  void blob; void kind; void atTime; void maxWidth; throw new Error('TODO');
}

/** Decode an image blob for drawing. */
export async function loadImageBitmap(blob: Blob): Promise<ImageBitmap> { void blob; throw new Error('TODO'); }

/** Peak amplitudes (0..1) in `buckets` equal slices of the whole file's audio; null if no audio. */
export async function extractWaveform(blob: Blob, buckets: number, signal?: AbortSignal): Promise<Float32Array | null> {
  void blob; void buckets; void signal; throw new Error('TODO');
}

/** Small frames (ImageBitmaps of the given height) at the given source times, for the timeline filmstrip. */
export async function extractFilmstrip(blob: Blob, times: Seconds[], height: number, signal?: AbortSignal): Promise<ImageBitmap[]> {
  void blob; void times; void height; void signal; throw new Error('TODO');
}
