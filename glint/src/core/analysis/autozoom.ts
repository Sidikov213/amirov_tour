/**
 * OWNER: agent "analysis" (Phase 1).
 * Drives motion analysis over a real video file using mediabunny (CanvasSink at low resolution),
 * ideally inside a Web Worker (autozoom.worker.ts) so the UI stays responsive.
 *
 * Strategy
 * --------
 * 1. A worker plans the sampling (first timestamp, end, number of samples) and, for long videos,
 *    probes how far apart key frames are.
 * 2. Videos of a minute or more are split into chunks (at least 30 s and 3× the key-frame distance) analyzed by
 *    up to 4 workers in parallel (one per core, minus one for the UI) (each chunk decodes one extra frame before its range, so the stitched
 *    series is identical to a single pass). Otherwise one worker does the whole range. Decoding is the
 *    bottleneck; analysis of a 160×90 frame costs well under a millisecond.
 * 3. If workers are unavailable (no Worker / OffscreenCanvas / WebCodecs-in-workers, CSP, a worker
 *    that fails to load or dies) the same code runs on the main thread. Friendly media errors
 *    (unsupported file, undecodable codec...) are final and are not retried.
 * Aborting terminates every worker immediately and rejects with an AbortError.
 */
import type { ActivitySample, AutoZoomOptions, Rect, Seconds, ZoomSegment } from '../types';
import { clamp } from '../ids';
import { MediaFileError, abortError, isAbortError, throwIfAborted } from '../media/errors';
import { detectZooms } from './motion';
import {
  deserializeError,
  friendlyAnalysisError,
  planSampling,
  runSampling,
  type SamplingJob,
  type SamplingPlan,
  type SamplingResult,
  type WorkerRequest,
  type WorkerResponse,
} from './sampler';

export interface AnalyzeOptions {
  /** Samples per second (default 6). */
  sampleFps?: number;
  /** Analysis width in px (default 160). */
  width?: number;
  /** Normalized crop applied before analysis (results are in content space). */
  crop?: Rect | null;
  signal?: AbortSignal;
  onProgress?: (p: number) => void;
  /**
   * Upper bound on parallel decoding workers (default: automatic, up to 4 for long videos with dense
   * key frames). Use 1 to keep CPU free, e.g. while an export is running.
   */
  maxWorkers?: number;
}

const DEFAULT_SAMPLE_FPS = 6;
const DEFAULT_WIDTH = 160;
/** Videos shorter than this are analyzed by a single worker (parallel start-up is not worth it). */
const PARALLEL_MIN_SPAN = 60;
/** Each parallel chunk covers at least this many seconds. */
const PARALLEL_MIN_CHUNK = 30;
/**
 * ...and at least this many times the measured key-frame lag: each chunk first decodes from the key
 * frame before its start, so this bounds the wasted work to about 1/3 of a chunk however far apart
 * the key frames are (a 10 s GOP → 30 s chunks; a single key frame at the start → one worker).
 */
const PARALLEL_LAG_FACTOR = 3;
const MAX_WORKERS = 4;

/** How the most recent analysis ran (diagnostics: dev tools, "analyzed in 3.2 s" UI, bug reports). */
export interface AnalysisInfo {
  path: 'worker' | 'main-thread';
  /** Number of workers that produced the result (0 on the main thread). */
  workers: number;
  samples: number;
  /** Analysis frame size in pixels. */
  width: number;
  height: number;
  /** Wall time in milliseconds. */
  ms: number;
  /** Frames read through the fast luma-plane copy vs. the canvas fallback. */
  reads: { copy: number; canvas: number };
}

let lastInfo: AnalysisInfo | null = null;

export function lastAnalysisInfo(): AnalysisInfo | null {
  return lastInfo;
}

// ---------------------------------------------------------------------------
// Worker client
// ---------------------------------------------------------------------------

/** One worker, one request at a time. Rejects with code 'environment' when the worker itself breaks. */
class WorkerClient {
  private readonly worker: Worker;
  private pending: { resolve: (r: WorkerResponse) => void; reject: (e: Error) => void; onProgress?: (done: number) => void } | null = null;
  private broken: Error | null = null;

  constructor() {
    // Literal `new Worker(new URL(...), { type: 'module' })` so Vite bundles the worker.
    this.worker = new Worker(new URL('./autozoom.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => this.onMessage(e.data);
    this.worker.onerror = (e: ErrorEvent) => {
      e.preventDefault();
      this.fail(new MediaFileError('environment', `The analysis worker failed: ${e.message || 'script error'}`));
    };
    this.worker.onmessageerror = () => this.fail(new MediaFileError('environment', 'The analysis worker sent an unreadable message.'));
  }

  private onMessage(msg: WorkerResponse): void {
    const p = this.pending;
    if (!p) return;
    if (msg.type === 'progress') {
      p.onProgress?.(msg.done);
      return;
    }
    this.pending = null;
    if (msg.type === 'error') p.reject(deserializeError(msg.error));
    else p.resolve(msg);
  }

  private fail(err: Error): void {
    this.broken = err;
    const p = this.pending;
    this.pending = null;
    p?.reject(err);
  }

  request(req: WorkerRequest, onProgress?: (done: number) => void): Promise<WorkerResponse> {
    if (this.broken) return Promise.reject(this.broken);
    if (this.pending) return Promise.reject(new Error('WorkerClient: request already in flight'));
    return new Promise<WorkerResponse>((resolve, reject) => {
      this.pending = { resolve, reject, onProgress };
      try {
        this.worker.postMessage(req);
      } catch (e) {
        this.pending = null;
        reject(new MediaFileError('environment', `Couldn't send the video to the analysis worker: ${String(e)}`));
      }
    });
  }

  terminate(reason: Error): void {
    this.worker.terminate();
    this.fail(reason);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface ResolvedOptions {
  sampleFps: number;
  width: number;
  crop: Rect | null;
  signal?: AbortSignal;
  maxWorkers: number;
  /** Reports samples done out of the plan's count. */
  report: (done: number, total: number) => void;
}

function finiteOr(v: number | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/** Monotonic progress reporter (never goes backwards, swallows callback errors). */
function progressReporter(cb?: (p: number) => void): (p: number) => void {
  let last = -1;
  return (p) => {
    if (!cb) return;
    const v = clamp(p, 0, 1);
    if (v <= last) return;
    last = v;
    try {
      cb(v);
    } catch (e) {
      console.error('[glint] autozoom onProgress callback threw', e);
    }
  };
}

const workersSupported = (): boolean => typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

/** Retry on the main thread only when the worker environment, not the file, is the problem. */
function shouldFallBack(e: unknown): boolean {
  if (isAbortError(e)) return false;
  if (e instanceof MediaFileError) return e.code === 'environment';
  return true; // unexpected worker-side failure: the main thread may still succeed
}

/** Split [0, count) into `parts` contiguous ranges of near-equal size. */
function splitRange(count: number, parts: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < parts; k++) {
    const a = Math.round((count * k) / parts);
    const b = Math.round((count * (k + 1)) / parts);
    if (b > a) out.push([a, b]);
  }
  return out;
}

const hardwareCores = (): number => (typeof navigator !== 'undefined' && navigator.hardwareConcurrency > 0 ? navigator.hardwareConcurrency : 2);

/** How many parallel decoding workers analyze `plan` (exported for tests). */
export function workerCountFor(plan: SamplingPlan, maxWorkers: number, cores: number = hardwareCores()): number {
  const span = plan.end - plan.t0;
  if (maxWorkers <= 1 || span < PARALLEL_MIN_SPAN || !Number.isFinite(plan.keyframeLag) || plan.keyframeLag < 0) return 1;
  const minChunk = Math.max(PARALLEL_MIN_CHUNK, PARALLEL_LAG_FACTOR * plan.keyframeLag);
  // Decoding is CPU-bound: one worker per core, keeping one core for the UI (measured on 4 cores, 1080p
  // VP9 software decode: 1 worker 40 s, 3 workers 26 s, 4 workers 26 s for 10 minutes of video).
  return clamp(Math.min(cores - 1, Math.floor(span / minChunk), maxWorkers), 1, MAX_WORKERS);
}

function stitch(parts: SamplingResult[]): SamplingResult {
  const samples: ActivitySample[] = [];
  for (const p of parts) for (const s of p.samples) samples.push(s);
  const size = parts.find((p) => p.size.w > 0)?.size ?? { w: 0, h: 0 };
  const reads = { copy: 0, canvas: 0 };
  for (const p of parts) {
    reads.copy += p.reads?.copy ?? 0;
    reads.canvas += p.reads?.canvas ?? 0;
  }
  return { samples, size, reads };
}

// ---------------------------------------------------------------------------
// Worker path
// ---------------------------------------------------------------------------

async function analyzeInWorkers(video: Blob, o: ResolvedOptions): Promise<SamplingResult & { workers: number }> {
  const clients: WorkerClient[] = [];
  const spawn = (): WorkerClient => {
    const c = new WorkerClient();
    clients.push(c);
    return c;
  };
  const terminateAll = (reason: Error): void => {
    for (const c of clients.splice(0)) c.terminate(reason);
  };
  const onAbort = (): void => terminateAll(abortError());
  o.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const first = spawn();
    const planMsg = await first.request({ type: 'plan', blob: video, sampleFps: o.sampleFps, keyframeProbeMinSpan: PARALLEL_MIN_SPAN });
    throwIfAborted(o.signal);
    if (planMsg.type !== 'plan') throw new Error('Unexpected worker response');
    const plan = planMsg.plan;

    const run = async (workers: WorkerClient[]): Promise<SamplingResult> => {
      const ranges = splitRange(plan.count, workers.length);
      const done = ranges.map(() => 0);
      const results = await Promise.all(
        ranges.map(async ([from, to], k) => {
          const job: SamplingJob = { plan, from, to, width: o.width, crop: o.crop };
          const msg = await workers[k].request({ type: 'run', blob: video, job }, (d) => {
            done[k] = d;
            o.report(done.reduce((a, b) => a + b, 0), plan.count);
          });
          if (msg.type !== 'result') throw new Error('Unexpected worker response');
          return msg.result;
        }),
      );
      return stitch(results);
    };

    const n = workerCountFor(plan, o.maxWorkers);
    if (n <= 1) return { ...(await run([first])), workers: 1 };
    const pool = [first];
    for (let k = 1; k < n; k++) pool.push(spawn());
    try {
      return { ...(await run(pool)), workers: n };
    } catch (e) {
      // Too many concurrent decoders, a worker died...: retry once with a single fresh worker.
      if (isAbortError(e) || (e instanceof MediaFileError && e.code !== 'environment')) throw e;
      terminateAll(new Error('restarting analysis with one worker'));
      return { ...(await run([spawn()])), workers: 1 };
    }
  } finally {
    o.signal?.removeEventListener('abort', onAbort);
    for (const c of clients.splice(0)) c.terminate(new Error('analysis finished'));
  }
}

// ---------------------------------------------------------------------------
// Main-thread fallback
// ---------------------------------------------------------------------------

async function analyzeOnMainThread(video: Blob, o: ResolvedOptions): Promise<SamplingResult> {
  const plan = await planSampling(video, o.sampleFps);
  throwIfAborted(o.signal);
  return runSampling(
    video,
    { plan, from: 0, to: plan.count, width: o.width, crop: o.crop },
    { onSample: (d) => o.report(d, plan.count), isAborted: () => o.signal?.aborted === true },
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

async function analyze(video: Blob, opts: AnalyzeOptions = {}): Promise<SamplingResult> {
  throwIfAborted(opts.signal);
  const progress = progressReporter(opts.onProgress);
  const o: ResolvedOptions = {
    sampleFps: clamp(finiteOr(opts.sampleFps, DEFAULT_SAMPLE_FPS), 0.5, 30),
    width: Math.round(clamp(finiteOr(opts.width, DEFAULT_WIDTH), 32, 1920)),
    crop: opts.crop ?? null,
    signal: opts.signal,
    maxWorkers: Math.floor(clamp(finiteOr(opts.maxWorkers, MAX_WORKERS), 1, MAX_WORKERS)),
    // Keep 1.0 for "done" (reported after stitching).
    report: (done, total) => progress(total > 0 ? (0.99 * done) / total : 0),
  };
  progress(0);
  const t0 = performance.now();

  let result: SamplingResult | null = null;
  let workers = 0;
  if (workersSupported()) {
    try {
      const r = await analyzeInWorkers(video, o);
      workers = r.workers;
      result = { samples: r.samples, size: r.size, reads: r.reads };
    } catch (e) {
      if (!shouldFallBack(e)) throw friendlyAnalysisError(e);
      console.info('[glint] auto-zoom: analysis worker unavailable, analyzing on the main thread.', e);
    }
  }
  if (!result) {
    try {
      result = await analyzeOnMainThread(video, o);
    } catch (e) {
      throw friendlyAnalysisError(e);
    }
  }
  throwIfAborted(opts.signal);
  lastInfo = {
    path: workers > 0 ? 'worker' : 'main-thread',
    workers,
    samples: result.samples.length,
    width: result.size.w,
    height: result.size.h,
    ms: Math.round(performance.now() - t0),
    reads: result.reads ?? { copy: 0, canvas: 0 },
  };
  progress(1);
  return result;
}

export async function analyzeActivity(video: Blob, opts?: AnalyzeOptions): Promise<ActivitySample[]> {
  return (await analyze(video, opts)).samples;
}

/** analyzeActivity + detectZooms. */
export async function autoZoom(video: Blob, duration: Seconds, opts?: AnalyzeOptions & AutoZoomOptions): Promise<ZoomSegment[]> {
  const { samples, size } = await analyze(video, opts);
  return detectZooms(samples, duration, {
    scale: opts?.scale,
    minDuration: opts?.minDuration,
    maxPerMinute: opts?.maxPerMinute,
    sensitivity: opts?.sensitivity,
    contentSize: size.w > 0 && size.h > 0 ? size : undefined,
  });
}
