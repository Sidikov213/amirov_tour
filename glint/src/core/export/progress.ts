/**
 * Throttled export progress: stage + overall progress + frames + render speed + ETA.
 * Stage changes are emitted immediately; frame updates at most every `intervalMs` (~10/s), so a fast
 * export doesn't flood React with hundreds of state updates per second.
 */
import type { ExportProgress, ExportStage } from '../types';

/** Overall-progress ranges per stage (rendering dominates; finalizing an in-memory MP4 is quick). */
const RANGES: Record<ExportStage, [number, number]> = {
  preparing: [0, 0.02],
  rendering: [0.02, 0.95],
  audio: [0.95, 0.97],
  finalizing: [0.97, 1],
  done: [1, 1],
};

/** Weight of the newest speed sample in the exponential moving average. */
const FPS_SMOOTHING = 0.3;

export class ProgressReporter {
  private readonly cb: ((p: ExportProgress) => void) | undefined;
  private readonly now: () => number;
  private readonly intervalMs: number;
  private stageName: ExportStage = 'preparing';
  private lastEmit = -Infinity;
  private lastProgress = 0;
  private totalFrames = 0;
  private framesDone = 0;
  private renderStarted = false;
  private renderStart = 0;
  private speedT = 0;
  private speedFrames = 0;
  private fps = 0;

  constructor(cb?: (p: ExportProgress) => void, now: () => number = defaultNow, intervalMs = 100) {
    this.cb = cb;
    this.now = now;
    this.intervalMs = intervalMs;
  }

  /** Enter a stage; `fraction` is the progress within that stage (0..1). Always emits. */
  stage(stage: ExportStage, fraction = 0): void {
    this.stageName = stage;
    if (stage === 'rendering' && !this.renderStarted) {
      this.renderStarted = true;
      this.renderStart = this.speedT = this.now();
      this.speedFrames = this.framesDone;
    }
    this.emit(this.overall(stage, fraction));
  }

  /** Announce the number of frames that will be rendered. */
  setTotalFrames(n: number): void {
    this.totalFrames = Math.max(0, Math.floor(n));
  }

  /** Report rendered frames (throttled). */
  frame(done: number): void {
    this.framesDone = done;
    const t = this.now();
    if (t - this.lastEmit < this.intervalMs && done < this.totalFrames) return;
    this.updateSpeed(t);
    const f = this.totalFrames > 0 ? done / this.totalFrames : 0;
    this.emit(this.overall('rendering', f));
  }

  /** Average render speed since rendering started (frames per second). */
  averageFps(): number {
    const dt = (this.now() - this.renderStart) / 1000;
    return this.renderStarted && dt > 0 ? this.framesDone / dt : 0;
  }

  private updateSpeed(t: number): void {
    const dt = (t - this.speedT) / 1000;
    if (dt <= 0) return;
    const inst = (this.framesDone - this.speedFrames) / dt;
    this.fps = this.fps > 0 ? this.fps + FPS_SMOOTHING * (inst - this.fps) : inst;
    this.speedT = t;
    this.speedFrames = this.framesDone;
  }

  private overall(stage: ExportStage, fraction: number): number {
    const [a, b] = RANGES[stage];
    const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
    return a + (b - a) * f;
  }

  private emit(progress: number): void {
    if (!this.cb) return;
    // Never go backwards (e.g. the audio stage starting after a 100% render).
    const p = Math.max(this.lastProgress, progress);
    this.lastProgress = p;
    this.lastEmit = this.now();
    const out: ExportProgress = { stage: this.stageName, progress: p };
    if (this.totalFrames > 0) {
      out.frame = this.framesDone;
      out.totalFrames = this.totalFrames;
    }
    if (this.fps > 0) {
      out.fps = Math.round(this.fps * 10) / 10;
      if (this.stageName === 'rendering') out.eta = Math.max(0, (this.totalFrames - this.framesDone) / this.fps);
    }
    try {
      this.cb(out);
    } catch (e) {
      // A throwing UI callback must not abort the export.
      console.warn('[export] onProgress threw', e);
    }
  }
}

function defaultNow(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Yield to the event loop with a macrotask so the UI can paint progress. MessageChannel is used
 * instead of setTimeout because background tabs clamp timers to >= 1 s.
 */
export function yieldToEventLoop(): Promise<void> {
  if (typeof MessageChannel === 'undefined') return new Promise((r) => setTimeout(r, 0));
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}
