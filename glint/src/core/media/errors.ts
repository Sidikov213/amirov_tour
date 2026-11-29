/**
 * OWNER: agent "analysis" (Phase 1).
 * Friendly, localizable media errors + AbortSignal helpers shared by core/media and core/analysis.
 *
 * Every error thrown for a user-facing reason is a MediaFileError with a stable `code`; the UI can show
 * `t('common.mediaError.' + code)` and fall back to the English `message`.
 */

export type MediaErrorCode =
  /** Unknown/unsupported container or file type. */
  | 'unsupported'
  /** The file has no video track (e.g. an audio file). */
  | 'no-video'
  /** The video (or audio) codec cannot be decoded by this browser. */
  | 'codec'
  /** The file is empty, truncated or damaged. */
  | 'empty'
  /** An image could not be decoded. */
  | 'image'
  /** The browser lacks the required APIs (WebCodecs, OffscreenCanvas...). */
  | 'environment';

const MESSAGES: Record<MediaErrorCode, string> = {
  unsupported: "This file type isn't supported. Try an MP4, WebM or MOV video, or a PNG, JPEG or WebP image.",
  'no-video': 'This file has no video. Glint needs a screen recording (video) or a screenshot (image).',
  codec: "This video uses a format your browser can't decode. Try converting it to MP4 (H.264) or WebM (VP9).",
  empty: 'This file looks empty or damaged.',
  image: "This image couldn't be opened. It may be damaged or in a format your browser can't read (such as HEIC).",
  environment: "Your browser doesn't support the video features Glint needs. Please use a recent Chrome, Edge, Firefox or Safari.",
};

export class MediaFileError extends Error {
  readonly code: MediaErrorCode;
  constructor(code: MediaErrorCode, message: string = MESSAGES[code], options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MediaFileError';
    this.code = code;
  }
}

/** Human-readable codec names (e.g. for "H.264 + AAC" summaries). */
const CODEC_LABELS: Record<string, string> = {
  avc: 'H.264',
  hevc: 'HEVC',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
  prores: 'ProRes',
  aac: 'AAC',
  opus: 'Opus',
  mp3: 'MP3',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  dts: 'DTS',
  truehd: 'TrueHD',
  ulaw: 'μ-law',
  alaw: 'A-law',
};

export function codecLabel(codec: string | null | undefined): string {
  if (!codec) return 'unknown';
  if (codec.startsWith('pcm-')) return 'PCM';
  return CODEC_LABELS[codec] ?? codec.toUpperCase();
}

/** The standard error for aborted operations (matches fetch()/AbortSignal semantics). */
export function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

export function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';
}

export function throwIfAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) throw abortError();
}
