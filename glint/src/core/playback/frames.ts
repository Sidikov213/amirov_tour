/**
 * Frame bookkeeping for <video> sources:
 * - FrameWatcher: requestVideoFrameCallback bookkeeping (which frame is presented, when, how many).
 * - FrameHold: a copy of the last good frame, drawn while the element is seeking. While seeking the
 *   element's readyState drops to HAVE_METADATA, which the compositor (rightly) treats as "no frame"
 *   and would draw the placeholder for — visible as a flash when settings change mid-scrub.
 */
import type { FrameImage, Seconds } from '../types';
import { HAVE_CURRENT_DATA, supportsVideoFrameCallback } from './media';

export class FrameWatcher {
  /** Incremented for every presented frame. */
  serial = 0;
  /** Media time (source seconds) of the last presented frame; -1 when unknown (e.g. right after a seek). */
  mediaTime: Seconds = -1;
  /** performance.now() of the last callback. */
  lastAt = -Infinity;
  /** Presented frames counted for the fps statistic (reset by the reader). */
  counted = 0;

  private el: HTMLVideoElement | null = null;
  private handle = 0;

  /** Start watching `el` (stops watching the previous element). */
  watch(el: HTMLVideoElement | null): void {
    if (el === this.el) return;
    this.stop();
    if (!el || !supportsVideoFrameCallback(el)) return;
    this.el = el;
    this.handle = el.requestVideoFrameCallback(this.onFrame);
  }

  stop(): void {
    if (this.el && this.handle && typeof this.el.cancelVideoFrameCallback === 'function') {
      this.el.cancelVideoFrameCallback(this.handle);
    }
    this.el = null;
    this.handle = 0;
    this.mediaTime = -1;
  }

  /** Whether frame callbacks are arriving (within `withinMs` of `now`). */
  alive(now: number, withinMs: number): boolean {
    return this.el !== null && now - this.lastAt < withinMs;
  }

  private readonly onFrame = (now: number, meta: VideoFrameCallbackMetadata): void => {
    const el = this.el;
    if (!el) return;
    this.serial++;
    this.counted++;
    this.mediaTime = meta.mediaTime;
    this.lastAt = now;
    this.handle = el.requestVideoFrameCallback(this.onFrame);
  };
}

export class FrameHold {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private valid = false;

  /** Copy the element's current frame (no-op when it has none). Cheap: a GPU-side blit. */
  capture(el: HTMLVideoElement | null): void {
    if (!el || el.readyState < HAVE_CURRENT_DATA || !el.videoWidth || !el.videoHeight) return;
    if (typeof document === 'undefined') return;
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.ctx = this.canvas.getContext('2d');
    }
    const c = this.canvas;
    const ctx = this.ctx;
    if (!ctx) return;
    // The hold must have the element's intrinsic size: layout.sourceCrop is in those pixels.
    if (c.width !== el.videoWidth) c.width = el.videoWidth;
    if (c.height !== el.videoHeight) c.height = el.videoHeight;
    try {
      ctx.drawImage(el, 0, 0, c.width, c.height);
      this.valid = true;
    } catch {
      this.valid = false;
    }
  }

  /**
   * What to draw for `el`: the element itself when it has a current frame, else the held copy, else
   * the element anyway (some browsers still draw the previous frame; the compositor shows its
   * placeholder otherwise).
   */
  frameFor(el: HTMLVideoElement | null): FrameImage | null {
    if (!el) return null;
    if (el.readyState >= HAVE_CURRENT_DATA && el.videoWidth > 0) return el;
    return this.valid && this.canvas ? this.canvas : el;
  }

  invalidate(): void {
    this.valid = false;
  }

  dispose(): void {
    this.valid = false;
    if (this.canvas) {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
    this.canvas = null;
    this.ctx = null;
  }
}
