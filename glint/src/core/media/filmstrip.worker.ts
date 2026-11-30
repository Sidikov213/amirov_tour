/**
 * Module Web Worker that decodes and downscales the timeline filmstrip off the main thread
 * (decoding a 1080p frame and shrinking it to a thumbnail costs 10–50 ms each on software canvas).
 *
 *   → { type: 'extract', id, blob, times, height }   ← { type: 'result', id, bitmaps } (bitmaps transferred)
 *   → { type: 'cancel', id }                          ← { type: 'error', id, error } (AbortError)
 *   ← { type: 'error', id, error } — error.code 'environment' means "this worker can't do it, use the main thread".
 *
 * Several requests may run at once; each has its own mediabunny Input.
 */
import { MediaFileError, abortError } from './errors';
import { extractFilmstrip } from './media';
import type { FilmstripRequest, FilmstripResponse } from './filmstrip';

/** The bits of DedicatedWorkerGlobalScope we use (the project compiles against the DOM lib only). */
interface WorkerScope {
  postMessage(message: FilmstripResponse, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<FilmstripRequest>) => void) | null;
}

const scope = self as unknown as WorkerScope;
const running = new Map<number, AbortController>();

function serialize(e: unknown): { name: string; message: string; code?: string } {
  if (e instanceof MediaFileError) return { name: e.name, message: e.message, code: e.code };
  if (e instanceof Error || e instanceof DOMException) return { name: e.name, message: e.message };
  return { name: 'Error', message: String(e) };
}

async function extract(req: Extract<FilmstripRequest, { type: 'extract' }>): Promise<void> {
  const ctl = new AbortController();
  running.set(req.id, ctl);
  try {
    if (typeof OffscreenCanvas === 'undefined') throw new MediaFileError('environment', 'OffscreenCanvas is not available in workers.');
    if (typeof VideoDecoder === 'undefined') throw new MediaFileError('environment', 'WebCodecs is not available in workers.');
    if (typeof createImageBitmap !== 'function') throw new MediaFileError('environment', 'createImageBitmap is not available in workers.');
    const bitmaps = await extractFilmstrip(req.blob, req.times, req.height, ctl.signal);
    if (ctl.signal.aborted) {
      for (const b of bitmaps) b.close();
      throw abortError();
    }
    scope.postMessage({ type: 'result', id: req.id, bitmaps }, bitmaps);
  } catch (e) {
    scope.postMessage({ type: 'error', id: req.id, error: serialize(e) });
  } finally {
    running.delete(req.id);
  }
}

scope.onmessage = (e) => {
  const req = e.data;
  if (req.type === 'cancel') running.get(req.id)?.abort();
  else void extract(req);
};
