/**
 * Timeline filmstrip frames, decoded off the main thread.
 *
 * extractFilmstrip (media.ts) decodes full-size frames and downscales them through a canvas; on the
 * main thread that is tens of milliseconds of jank per frame for minutes of video, right when people
 * start editing. Here the same code runs in a Web Worker (filmstrip.worker.ts) and the ImageBitmaps
 * are transferred back. Without workers (no Worker / OffscreenCanvas / WebCodecs in workers, a worker
 * that fails to load) it falls back to the main thread, and `offThread()` reports it so callers can
 * pace themselves.
 */
import type { Seconds } from '../types';
import { MediaFileError, abortError, isAbortError, throwIfAborted, type MediaErrorCode } from './errors';
import { extractFilmstrip } from './media';

/** Messages main thread → worker. */
export type FilmstripRequest =
  | { type: 'extract'; id: number; blob: Blob; times: Seconds[]; height: number }
  | { type: 'cancel'; id: number };

/** Messages worker → main thread. */
export type FilmstripResponse =
  | { type: 'result'; id: number; bitmaps: ImageBitmap[] }
  | { type: 'error'; id: number; error: { name: string; message: string; code?: string } };

interface Pending {
  resolve: (b: ImageBitmap[]) => void;
  reject: (e: Error) => void;
}

let worker: Worker | null = null;
/** The worker path failed for environmental reasons: stay on the main thread from now on. */
let workerBroken = !(typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined');
let nextId = 1;
const pending = new Map<number, Pending>();

function toError(e: { name: string; message: string; code?: string }): Error {
  if (e.name === 'AbortError') return abortError();
  if (e.code) return new MediaFileError(e.code as MediaErrorCode, e.message);
  const err = new Error(e.message);
  err.name = e.name;
  return err;
}

function breakWorker(reason: Error): void {
  workerBroken = true;
  worker?.terminate();
  worker = null;
  const all = [...pending.values()];
  pending.clear();
  for (const p of all) p.reject(reason);
}

function getWorker(): Worker | null {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    // Literal `new Worker(new URL(...), { type: 'module' })` so Vite bundles the worker.
    const w = new Worker(new URL('./filmstrip.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<FilmstripResponse>) => {
      const msg = e.data;
      const p = pending.get(msg.id);
      if (!p) {
        if (msg.type === 'result') for (const b of msg.bitmaps) b.close();
        return;
      }
      pending.delete(msg.id);
      if (msg.type === 'result') p.resolve(msg.bitmaps);
      else p.reject(toError(msg.error));
    };
    w.onerror = (e: ErrorEvent) => {
      e.preventDefault();
      breakWorker(new MediaFileError('environment', `The filmstrip worker failed: ${e.message || 'script error'}`));
    };
    w.onmessageerror = () => breakWorker(new MediaFileError('environment', 'The filmstrip worker sent an unreadable message.'));
    worker = w;
    return w;
  } catch {
    workerBroken = true;
    return null;
  }
}

function inWorker(w: Worker, blob: Blob, times: Seconds[], height: number, signal?: AbortSignal): Promise<ImageBitmap[]> {
  const id = nextId++;
  return new Promise<ImageBitmap[]>((resolve, reject) => {
    const onAbort = (): void => {
      if (!pending.delete(id)) return;
      w.postMessage({ type: 'cancel', id } satisfies FilmstripRequest);
      reject(abortError());
    };
    pending.set(id, {
      resolve: (b) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(b);
      },
      reject: (e) => {
        signal?.removeEventListener('abort', onAbort);
        reject(e);
      },
    });
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      w.postMessage({ type: 'extract', id, blob, times, height } satisfies FilmstripRequest);
    } catch (e) {
      pending.delete(id);
      signal?.removeEventListener('abort', onAbort);
      reject(new MediaFileError('environment', `Couldn't send the video to the filmstrip worker: ${String(e)}`));
    }
  });
}

/** Whether frames are currently decoded off the main thread. */
export function filmstripOffThread(): boolean {
  return !workerBroken;
}

/** Same contract as extractFilmstrip (media.ts), preferably computed in a worker. */
export async function extractFilmstripFrames(blob: Blob, times: Seconds[], height: number, signal?: AbortSignal): Promise<ImageBitmap[]> {
  throwIfAborted(signal);
  const w = getWorker();
  if (w) {
    try {
      return await inWorker(w, blob, times, height, signal);
    } catch (e) {
      // Aborts and problems with the file itself are final; a worker that can't do the job falls back.
      if (isAbortError(e) || (e instanceof MediaFileError && e.code !== 'environment')) throw e;
      if (e instanceof MediaFileError && !workerBroken) breakWorker(e);
      console.info('[glint] filmstrip: worker unavailable, decoding on the main thread.', e);
    }
  }
  return extractFilmstrip(blob, times, height, signal);
}
