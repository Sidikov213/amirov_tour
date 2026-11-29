/**
 * Keeps a secondary media element (the webcam recording) in sync with the master clock.
 *
 * Small drift is absorbed by nudging playbackRate (inaudible: the webcam is muted, invisible as a
 * hitch); large drift (> DRIFT_SEEK) is corrected by seeking slightly AHEAD of the master — by the
 * measured seek latency — so that after the seek completes the element lands on time instead of
 * lagging again by the seek duration (which would cause an endless seek loop on slow decoders).
 *
 * The element interface is minimal so the logic is unit-testable with a plain object.
 */
import type { Seconds } from '../types';

export interface SyncedMedia {
  currentTime: number;
  playbackRate: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly seeking: boolean;
  readonly ended: boolean;
  play(): Promise<void>;
  pause(): void;
}

/** Drift (s) above which we seek. */
export const DRIFT_SEEK = 0.08;
/** Drift (s) above which playbackRate is nudged. */
export const DRIFT_NUDGE = 0.02;
/** Max relative playbackRate nudge (±6% is visually imperceptible on a talking head). */
export const MAX_NUDGE = 0.06;
/** Paused: tolerated mismatch before re-seeking (about half a 30 fps frame). */
export const PAUSED_TOLERANCE = 0.015;
/** Minimum time between two corrective seeks while playing (ms). */
const SEEK_COOLDOWN_MS = 250;
/** Keep the element this far before its end: seeking to `duration` exactly can yield no frame. */
const END_GUARD = 1e-3;
/** Browser-supported playbackRate range. */
const MIN_RATE = 0.0625;
const MAX_RATE = 16;

export class MediaFollower {
  /** Exponential moving average of how long a seek takes (seconds of wall time). */
  private seekLatency = 0.1;
  private seekStartedAt = -1;
  private lastSeekAt = -Infinity;
  private playPending = false;
  /** Paused: the time we last asked the element to hold (dedupes seeks, see follow()). */
  private held = NaN;

  constructor(
    readonly el: SyncedMedia,
    private readonly now: () => number = () => performance.now(),
    /** Called right before every seek this follower issues (lets the engine keep a copy of the frame). */
    private readonly onBeforeSeek?: () => void,
  ) {}

  /** Clamp a desired element time into the element's playable range. */
  clampTime(t: Seconds): Seconds {
    const d = this.el.duration;
    const last = Number.isFinite(d) && d > 0 ? Math.max(0, d - END_GUARD) : Infinity;
    if (!Number.isFinite(t) || t <= 0) return 0;
    return t < last ? t : last;
  }

  /** Whether the element has content for `t` (webcam recordings may start/end at other times). */
  covers(t: Seconds): boolean {
    const d = this.el.duration;
    return t >= 0 && (!(Number.isFinite(d) && d > 0) || t < d - END_GUARD);
  }

  /**
   * Called every animation frame while the master plays (and on demand while paused).
   * `target` = desired element time, `rate` = master playbackRate.
   */
  follow(target: Seconds, rate: number, playing: boolean): void {
    const el = this.el;
    const inside = this.covers(target);
    if (!playing || !inside) {
      // Paused, or the recording has no frame for this time: hold the nearest frame. Seeks are
      // deduped against the last held target rather than el.currentTime, so a browser that snaps
      // currentTime to frame boundaries can never make us seek in a loop.
      if (!el.paused) el.pause();
      const t = this.clampTime(target);
      if (Number.isNaN(this.held) || Math.abs(t - this.held) > PAUSED_TOLERANCE) {
        this.held = t;
        if (Math.abs(el.currentTime - t) > 1e-3 || el.seeking) this.seekTo(t);
      }
      return;
    }
    this.held = NaN;
    if (el.seeking) return; // a correction is in flight
    const drift = el.currentTime - target; // > 0: the element is ahead
    const absDrift = Math.abs(drift);
    if (absDrift > DRIFT_SEEK) {
      const now = this.now();
      if (now - this.lastSeekAt >= SEEK_COOLDOWN_MS) {
        const lead = Math.min(0.5, this.seekLatency * clampRate(rate));
        this.seekTo(this.clampTime(target + lead));
        this.setRate(rate);
        this.ensurePlaying();
        return;
      }
    }
    this.ensurePlaying();
    if (absDrift > DRIFT_NUDGE) {
      // Proportional controller: 0.1 s ahead → 6% slower (capped), converging within ~1-2 s.
      const k = Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, drift * 0.6));
      this.setRate(rate * (1 - k));
    } else {
      this.setRate(rate);
    }
  }

  /** Must be wired to the element's `seeked` event (measures seek latency). */
  notifySeeked(): void {
    if (this.seekStartedAt < 0) return;
    const dt = (this.now() - this.seekStartedAt) / 1000;
    this.seekStartedAt = -1;
    if (dt > 0 && dt < 3) this.seekLatency = this.seekLatency * 0.7 + dt * 0.3;
  }

  pause(): void {
    if (!this.el.paused) this.el.pause();
    this.held = NaN;
  }

  /** Record that the engine itself positioned the element at `t` while paused (no follow-up seek). */
  markHeld(t: Seconds): void {
    this.held = t;
  }

  /** Current seek latency estimate in seconds (exposed for stats/tests). */
  get latency(): Seconds {
    return this.seekLatency;
  }

  private seekTo(t: Seconds): void {
    const now = this.now();
    this.seekStartedAt = now;
    this.lastSeekAt = now;
    this.onBeforeSeek?.();
    try {
      this.el.currentTime = t;
    } catch {
      /* element torn down */
    }
  }

  private setRate(rate: number): void {
    const r = clampRate(rate);
    if (Math.abs(this.el.playbackRate - r) > 1e-3) this.el.playbackRate = r;
  }

  private ensurePlaying(): void {
    const el = this.el;
    if (!el.paused || el.ended || this.playPending) return;
    this.playPending = true;
    el.play().then(
      () => {
        this.playPending = false;
      },
      () => {
        this.playPending = false;
      },
    );
  }
}

function clampRate(r: number): number {
  if (!Number.isFinite(r) || r <= 0) return 1;
  return r < MIN_RATE ? MIN_RATE : r > MAX_RATE ? MAX_RATE : r;
}
