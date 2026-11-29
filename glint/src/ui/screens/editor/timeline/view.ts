/**
 * Timeline view controller: pixel <-> time mapping, horizontal zoom (px per output second), scroll
 * position and a tiny change bus for the imperative layers (canvases, playhead, snap guide).
 *
 * React never re-renders for scroll or zoom: block positions are pure CSS (`--tl-pps` on the content
 * element × each block's `--t0/--t1`), and canvases/playhead redraw from `subscribe()` notifications.
 * The store's `pxPerSecond` is the source of truth for the zoom level (the editor shell's +/- keys
 * write it too); this class mirrors it and applies it atomically with the scroll anchor.
 */
import { createContext, useContext } from 'react';
import { clamp } from '../../../../core/ids';
import { useEditor } from '../../../../state/editorStore';

/** Left inset (CSS px) of output time 0 inside the scrolling content. */
export const X0 = 16;
/** Empty space after the end of the video. */
export const TAIL = 40;
export const MAX_PPS = 600;
export const MIN_PPS = 10;
/** The store refuses anything below this. */
const STORE_MIN_PPS = 5;

/** Track geometry in CSS px (mirrored by the --tl-*-h custom properties in timeline.css). */
export const RULER_H = 26;
export const VIDEO_H = 58;
export const LANE_H = 28;
/** Gap between adjacent clips (shows the cut). */
export const CLIP_GAP = 2;

export type ViewChange = 'scroll' | 'zoom' | 'resize' | 'hold';

export interface HoldState {
  /** Index of the first clip that is visually held in place while a trim shrinks a clip. */
  fromClip: number;
  /** Output time (post-ripple) from which zoom blocks / playhead are held. */
  fromTime: number;
  /** Held distance in output seconds (>= 0). */
  sec: number;
  /** Ghost of the material being trimmed away: source range drawn dimmed at output time `at`. */
  ghost: { at: number; srcStart: number; srcEnd: number; speed: number } | null;
}

export class TimelineView {
  scroller: HTMLDivElement | null = null;
  content: HTMLDivElement | null = null;
  pps = 80;
  duration = 0;
  scrollLeft = 0;
  viewportWidth = 0;
  /** True while the user drags something on the timeline (suspends playhead auto-reveal). */
  interacting = false;
  /** True while scrubbing (the playhead follows the pointer, not the store). */
  scrubbing = false;
  snapEnabled = true;
  hold: HoldState | null = null;
  /** Guide elements registered by the Timeline (snap line, drag readout). */
  snapEl: HTMLElement | null = null;
  readoutEl: HTMLElement | null = null;
  private pendingAnchor: { time: number; offset: number } | null = null;
  private listeners = new Set<(why: ViewChange) => void>();

  subscribe(fn: (why: ViewChange) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  notify(why: ViewChange): void {
    this.listeners.forEach((fn) => fn(why));
  }

  /** Content x (CSS px) of output time t. */
  x(t: number): number {
    return X0 + t * this.pps;
  }

  /** Output time under a viewport clientX (accounts for the live scroll position). */
  timeAtClientX(clientX: number): number {
    const el = this.scroller;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return (clientX - r.left + el.scrollLeft - X0) / this.pps;
  }

  contentWidth(): number {
    return Math.max(this.viewportWidth, Math.ceil(X0 + this.duration * this.pps + TAIL));
  }

  /** px/s that shows the whole video in the viewport. */
  fitPps(): number {
    if (this.viewportWidth <= 0 || this.duration <= 0) return this.pps;
    return (this.viewportWidth - X0 - TAIL) / this.duration;
  }

  minPps(): number {
    return clamp(Math.min(MIN_PPS, this.fitPps()), STORE_MIN_PPS, MIN_PPS);
  }

  clampPps(v: number): number {
    return clamp(v, this.minPps(), MAX_PPS);
  }

  /** Request a zoom level; keeps `anchorClientX` (or the playhead / centre) fixed on screen. */
  requestZoom(pps: number, anchorClientX?: number): void {
    const next = this.clampPps(pps);
    const el = this.scroller;
    if (el && anchorClientX !== undefined) {
      const r = el.getBoundingClientRect();
      const offset = anchorClientX - r.left;
      this.pendingAnchor = { time: (el.scrollLeft + offset - X0) / this.pps, offset };
    }
    if (Math.abs(next - useEditor.getState().pxPerSecond) < 1e-9) {
      this.pendingAnchor = null;
      return;
    }
    useEditor.getState().setPxPerSecond(next);
  }

  zoomBy(factor: number, anchorClientX?: number): void {
    this.requestZoom(this.pps * factor, anchorClientX);
  }

  fit(): void {
    const target = this.clampPps(this.fitPps());
    this.pendingAnchor = { time: 0, offset: X0 };
    if (Math.abs(target - useEditor.getState().pxPerSecond) < 1e-9) {
      this.pendingAnchor = null;
      this.setScroll(0);
      return;
    }
    useEditor.getState().setPxPerSecond(target);
  }

  /** Apply a zoom level (called from the store subscription). Synchronous: CSS var + width + scroll. */
  applyPps(pps: number): void {
    const old = this.pps;
    this.pps = pps;
    const anchor = this.pendingAnchor ?? this.defaultAnchor(old);
    this.pendingAnchor = null;
    this.writeLayout();
    this.setScroll(X0 + anchor.time * pps - anchor.offset, false);
    this.notify('zoom');
  }

  setDuration(d: number): void {
    if (d === this.duration) return;
    this.duration = d;
    this.writeLayout();
    if (this.scroller) this.scrollLeft = this.scroller.scrollLeft;
    this.notify('resize');
  }

  setViewportWidth(w: number): void {
    if (w === this.viewportWidth) return;
    this.viewportWidth = w;
    this.writeLayout();
    this.notify('resize');
  }

  /** Writes --tl-pps and the content width (sync; the next scrollLeft write sees the new width). */
  writeLayout(): void {
    const c = this.content;
    if (!c) return;
    c.style.setProperty('--tl-pps', `${this.pps}px`);
    c.style.width = `${this.contentWidth()}px`;
  }

  setScroll(left: number, notify = true): void {
    const el = this.scroller;
    if (!el) return;
    const max = Math.max(0, this.contentWidth() - this.viewportWidth);
    el.scrollLeft = clamp(left, 0, max);
    this.scrollLeft = el.scrollLeft;
    if (notify) this.notify('scroll');
  }

  /** Scroll so output time t is visible (no-op when it already is, with a margin). */
  reveal(t: number, mode: 'nearest' | 'page' = 'nearest', smooth = false): void {
    const el = this.scroller;
    if (!el || this.viewportWidth <= 0) return;
    const x = this.x(t);
    const sl = el.scrollLeft;
    const vw = this.viewportWidth;
    const margin = Math.min(48, vw * 0.08);
    if (x >= sl + margin && x <= sl + vw - margin) return;
    let target: number;
    if (mode === 'page') target = x - vw * 0.12;
    else target = x < sl + margin ? x - vw * 0.25 : x - vw * 0.75;
    const max = Math.max(0, this.contentWidth() - vw);
    target = clamp(target, 0, max);
    if (smooth) el.scrollTo({ left: target, behavior: 'smooth' });
    else this.setScroll(target);
  }

  setHold(h: HoldState | null): void {
    this.hold = h;
    const c = this.content;
    if (c) c.style.setProperty('--tl-hold', String(h ? h.sec : 0));
    this.notify('hold');
  }

  /** Show the snap guide at output time t (null hides it). */
  showSnap(t: number | null): void {
    const el = this.snapEl;
    if (!el) return;
    if (t === null) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.style.transform = `translate3d(${this.x(t)}px,0,0)`;
  }

  /** Show a small readout pill above the tracks at output time t (null hides it). */
  showReadout(t: number | null, text = '', side: 'after' | 'before' = 'after'): void {
    const el = this.readoutEl;
    if (!el) return;
    if (t === null) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    if (el.textContent !== text) el.textContent = text;
    // Beside the edge (not centred on it) so it never covers the playhead head.
    const shift = side === 'after' ? '10px' : 'calc(-100% - 10px)';
    el.style.transform = `translate3d(${this.x(t)}px,0,0) translateX(${shift})`;
  }

  private defaultAnchor(oldPps: number): { time: number; offset: number } {
    const vw = this.viewportWidth;
    const sl = this.scroller ? this.scroller.scrollLeft : this.scrollLeft;
    const p = useEditor.getState().playhead;
    const px = X0 + p * oldPps - sl;
    if (px >= 0 && px <= vw) return { time: p, offset: px };
    return { time: (sl + vw / 2 - X0) / oldPps, offset: vw / 2 };
  }
}

export const ViewContext = createContext<TimelineView | null>(null);

export function useView(): TimelineView {
  const v = useContext(ViewContext);
  if (!v) throw new Error('Timeline view missing');
  return v;
}

/** Logarithmic slider mapping for the zoom slider (0..100). */
export function ppsToSlider(pps: number, min: number): number {
  const lo = Math.log(min);
  const hi = Math.log(MAX_PPS);
  return hi - lo < 1e-6 ? 100 : clamp(((Math.log(pps) - lo) / (hi - lo)) * 100, 0, 100);
}

export function sliderToPps(v: number, min: number): number {
  const lo = Math.log(min);
  const hi = Math.log(MAX_PPS);
  return Math.exp(lo + (clamp(v, 0, 100) / 100) * (hi - lo));
}
