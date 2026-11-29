/**
 * Export errors. Every user-facing failure is an ExportError with a stable `code` so the UI can show
 * `t('export.error.' + code)` and fall back to the English `message`. Cancellation is NOT an
 * ExportError: it is the standard DOMException named 'AbortError'.
 */

export type ExportErrorCode =
  /** The browser lacks WebCodecs / OffscreenCanvas / canvas encoding. */
  | 'environment'
  /** No encodable codec for the requested container at this size / frame rate. */
  | 'codec'
  /** Nothing to export (no clips, zero duration, missing media). */
  | 'empty'
  /** The source media could not be decoded. */
  | 'decode'
  /** The encoder or muxer failed mid-way. */
  | 'encode'
  /** The output would exceed what the browser can allocate. */
  | 'too-large';

const MESSAGES: Record<ExportErrorCode, string> = {
  environment: "Your browser can't export videos. Please use a recent Chrome, Edge or Safari.",
  codec: "Your browser can't encode this format at this size. Try another format or a lower resolution.",
  empty: 'There is nothing to export yet.',
  decode: "The recording couldn't be read for export. It may be damaged.",
  encode: 'Encoding failed. Try a lower resolution or another format.',
  'too-large': 'The output is too large for this browser. Try a lower resolution or scale.',
};

export class ExportError extends Error {
  readonly code: ExportErrorCode;
  constructor(code: ExportErrorCode, message: string = MESSAGES[code], options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ExportError';
    this.code = code;
  }
}

/** The rejection value of a canceled export. */
export function exportCanceled(): DOMException {
  return new DOMException('Export canceled', 'AbortError');
}

export function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';
}

export function throwIfCanceled(signal: AbortSignal | null | undefined): void {
  if (signal?.aborted) throw exportCanceled();
}

/** Wrap an unknown failure: abort errors and ExportErrors pass through, anything else becomes `code`. */
export function asExportError(e: unknown, code: ExportErrorCode): Error {
  if (isAbortError(e) || e instanceof ExportError) return e as Error;
  return new ExportError(code, undefined, { cause: e });
}
