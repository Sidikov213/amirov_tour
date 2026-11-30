/**
 * Module-level caches for the timeline's filmstrip thumbnails and audio waveform, keyed by media id.
 * Computed once per source (in SOURCE time), shared by every clip cut from it, and kept across
 * re-mounts. Extraction is progressive (left to right, in chunks) and stops when nobody listens.
 */
import { extractWaveform, isAbortError } from '../../../../core/media/media';
import { extractFilmstripFrames, filmstripOffThread } from '../../../../core/media/filmstrip';

const FRAMES_PER_SECOND = 4;
const MAX_FRAMES = 320;
const CHUNK = 24;
/** Smaller chunks when frames have to be decoded on the main thread (no worker support). */
const MAIN_THREAD_CHUNK = 4;
const WAVE_BUCKETS_PER_SECOND = 100;
const MAX_WAVE_BUCKETS = 240_000;
const MAX_ENTRIES = 2;
const IDLE_ABORT_MS = 2500;

type Listener = () => void;

export interface Filmstrip {
  /** Source seconds covered by one frame slot. */
  step: number;
  frames: (ImageBitmap | null)[];
  /** Bitmap height in px. */
  height: number;
  done: boolean;
  failed: boolean;
}

interface FilmEntry extends Filmstrip {
  blob: Blob;
  duration: number;
  listeners: Set<Listener>;
  running: boolean;
  controller: AbortController | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  usedAt: number;
}

const films = new Map<string, FilmEntry>();

function evict(): void {
  if (films.size <= MAX_ENTRIES) return;
  const idle = [...films.entries()].filter(([, e]) => e.listeners.size === 0).sort((a, b) => a[1].usedAt - b[1].usedAt);
  while (films.size > MAX_ENTRIES && idle.length > 0) {
    const [id, e] = idle.shift()!;
    e.controller?.abort();
    for (const f of e.frames) f?.close();
    films.delete(id);
  }
}

function emit(set: Set<Listener>): void {
  set.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.error(err);
    }
  });
}

function breathe(): Promise<void> {
  return new Promise((resolve) => {
    if (!filmstripOffThread() && typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 1000 });
    else setTimeout(resolve, 0);
  });
}

async function runFilm(e: FilmEntry): Promise<void> {
  if (e.running || e.done || e.failed) return;
  e.running = true;
  const ctrl = new AbortController();
  e.controller = ctrl;
  try {
    for (;;) {
      const missing: number[] = [];
      const chunk = filmstripOffThread() ? CHUNK : MAIN_THREAD_CHUNK;
      for (let i = 0; i < e.frames.length && missing.length < chunk; i++) if (!e.frames[i]) missing.push(i);
      if (missing.length === 0) {
        e.done = true;
        emit(e.listeners);
        break;
      }
      const last = Math.max(0, e.duration - 0.02);
      const times = missing.map((i) => Math.min(last, (i + 0.5) * e.step));
      const bitmaps = await extractFilmstripFrames(e.blob, times, e.height, ctrl.signal);
      if (ctrl.signal.aborted) {
        for (const b of bitmaps) b.close();
        break;
      }
      bitmaps.forEach((b, j) => {
        const slot = missing[j];
        if (e.frames[slot]) b.close();
        else e.frames[slot] = b;
      });
      emit(e.listeners);
      // Let the UI breathe between chunks (on the main thread: only when it is idle).
      await breathe();
    }
  } catch (err) {
    if (!isAbortError(err)) {
      console.warn('Glint timeline: filmstrip unavailable', err);
      e.failed = true;
      emit(e.listeners);
    }
  } finally {
    e.running = false;
    if (e.controller === ctrl) e.controller = null;
  }
}

/**
 * Subscribe to the filmstrip of a source. Starts (or resumes) extraction; `onChange` fires whenever
 * new frames arrive. Returns the live entry and an unsubscribe function.
 */
export function subscribeFilmstrip(
  mediaId: string,
  blob: Blob,
  duration: number,
  height: number,
  onChange: Listener,
): { strip: Filmstrip; unsubscribe: () => void } {
  let e = films.get(mediaId);
  if (!e) {
    const dur = Number.isFinite(duration) && duration > 0 ? duration : 1;
    const count = Math.max(1, Math.min(MAX_FRAMES, Math.ceil(dur * FRAMES_PER_SECOND)));
    e = {
      blob,
      duration: dur,
      step: dur / count,
      frames: new Array<ImageBitmap | null>(count).fill(null),
      height: Math.max(16, Math.round(height)),
      done: false,
      failed: false,
      listeners: new Set(),
      running: false,
      controller: null,
      idleTimer: null,
      usedAt: Date.now(),
    };
    films.set(mediaId, e);
    evict();
  }
  const entry = e;
  entry.usedAt = Date.now();
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
  entry.listeners.add(onChange);
  void runFilm(entry);
  return {
    strip: entry,
    unsubscribe: () => {
      entry.listeners.delete(onChange);
      if (entry.listeners.size === 0 && entry.running) {
        entry.idleTimer = setTimeout(() => {
          entry.idleTimer = null;
          if (entry.listeners.size === 0) entry.controller?.abort();
        }, IDLE_ABORT_MS);
      }
    },
  };
}

/** The frame for a source time (exact slot only; null while it is still loading). */
export function frameAt(strip: Filmstrip, sourceTime: number): ImageBitmap | null {
  const n = strip.frames.length;
  if (n === 0) return null;
  const i = Math.min(n - 1, Math.max(0, Math.floor(sourceTime / strip.step)));
  return strip.frames[i];
}

// ---------------------------------------------------------------------------
// Waveform
// ---------------------------------------------------------------------------

export interface Waveform {
  status: 'loading' | 'ready' | 'none' | 'error';
  peaks: Float32Array | null;
  /** Source seconds per bucket. */
  bucket: number;
}

interface WaveEntry extends Waveform {
  listeners: Set<Listener>;
  usedAt: number;
}

const waves = new Map<string, WaveEntry>();

export function subscribeWaveform(
  mediaId: string,
  blob: Blob,
  duration: number,
  onChange: Listener,
): { wave: Waveform; unsubscribe: () => void } {
  let e = waves.get(mediaId);
  if (!e) {
    const dur = Number.isFinite(duration) && duration > 0 ? duration : 1;
    const buckets = Math.max(1, Math.min(MAX_WAVE_BUCKETS, Math.round(dur * WAVE_BUCKETS_PER_SECOND)));
    const entry: WaveEntry = { status: 'loading', peaks: null, bucket: dur / buckets, listeners: new Set(), usedAt: Date.now() };
    e = entry;
    waves.set(mediaId, entry);
    if (waves.size > MAX_ENTRIES) {
      const oldest = [...waves.entries()].filter(([, w]) => w.listeners.size === 0).sort((a, b) => a[1].usedAt - b[1].usedAt)[0];
      if (oldest) waves.delete(oldest[0]);
    }
    extractWaveform(blob, buckets)
      .then((peaks) => {
        entry.peaks = peaks;
        entry.status = peaks ? 'ready' : 'none';
        emit(entry.listeners);
      })
      .catch((err) => {
        console.warn('Glint timeline: waveform unavailable', err);
        entry.status = 'error';
        emit(entry.listeners);
      });
  }
  const entry = e;
  entry.usedAt = Date.now();
  entry.listeners.add(onChange);
  return {
    wave: entry,
    unsubscribe: () => {
      entry.listeners.delete(onChange);
    },
  };
}

/** Peak (0..1) over the source range [a, b). */
export function peakIn(w: Waveform, a: number, b: number): number {
  const peaks = w.peaks;
  if (!peaks) return 0;
  const n = peaks.length;
  let i0 = Math.floor(a / w.bucket);
  let i1 = Math.ceil(b / w.bucket);
  if (i1 <= i0) i1 = i0 + 1;
  if (i0 < 0) i0 = 0;
  if (i1 > n) i1 = n;
  let m = 0;
  for (let i = i0; i < i1; i++) if (peaks[i] > m) m = peaks[i];
  return m;
}
