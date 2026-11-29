/**
 * Pointer interaction helpers for the timeline: a rAF-throttled drag driver with edge auto-scroll,
 * snapping, scrubbing and a few output/source time helpers.
 */
import { clamp } from '../../../../core/ids';
import {
  clampSpeed,
  clipOutputDuration,
  clipOutputStarts,
  sourceRangeToOutputRanges,
} from '../../../../core/timeline';
import type { Clip, Project, Seconds } from '../../../../core/types';
import { player } from '../../../../app/player';
import { useEditor } from '../../../../state/editorStore';
import type { TimelineView } from './view';

/** Snap distance in CSS px. */
export const SNAP_PX = 6;
const DRAG_THRESHOLD = 3;
const EDGE_ZONE = 32;

export interface DragMods {
  alt: boolean;
  shift: boolean;
}

export interface DragHandlers {
  /** Called at most once per frame with the latest pointer position (also while auto-scrolling). */
  move(clientX: number, mods: DragMods): void;
  end?(): void;
}

export interface DragOptions {
  /** Called instead of a drag when the pointer is released without moving. */
  onClick?: (e: PointerEvent) => void;
  /** Start dragging immediately (no threshold), e.g. for scrubbing. */
  immediate?: boolean;
  cursor?: string;
  autoScroll?: boolean;
}

/** Drives a pointer drag from a pointerdown. Moves are coalesced to one per animation frame. */
export function startDrag(view: TimelineView, down: PointerEvent, h: DragHandlers, opts: DragOptions = {}): void {
  const startX = down.clientX;
  const startY = down.clientY;
  let dragging = !!opts.immediate;
  let lastX = down.clientX;
  let mods: DragMods = { alt: down.altKey, shift: down.shiftKey };
  let pending = dragging;
  let raf = 0;
  let ended = false;
  const prevCursor = document.body.style.cursor;

  const begin = () => {
    dragging = true;
    view.interacting = true;
    document.documentElement.classList.add('tl-is-dragging');
    if (opts.cursor) document.body.style.cursor = opts.cursor;
  };
  if (dragging) begin();

  const autoScrollStep = (): number => {
    const el = view.scroller;
    if (!el || opts.autoScroll === false) return 0;
    const r = el.getBoundingClientRect();
    if (lastX < r.left + EDGE_ZONE) return -Math.ceil(((r.left + EDGE_ZONE - lastX) / EDGE_ZONE) * 14);
    if (lastX > r.right - EDGE_ZONE) return Math.ceil(((lastX - (r.right - EDGE_ZONE)) / EDGE_ZONE) * 14);
    return 0;
  };

  const frame = () => {
    raf = 0;
    if (ended || !dragging) return;
    const step = autoScrollStep();
    if (step !== 0) view.setScroll(view.scrollLeft + step);
    if (pending || step !== 0) {
      pending = false;
      h.move(lastX, mods);
    }
    if (step !== 0) raf = requestAnimationFrame(frame);
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== down.pointerId) return;
    lastX = e.clientX;
    mods = { alt: e.altKey, shift: e.shiftKey };
    if (!dragging) {
      if (Math.abs(e.clientX - startX) < DRAG_THRESHOLD && Math.abs(e.clientY - startY) < DRAG_THRESHOLD) return;
      begin();
    }
    pending = true;
    schedule();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Alt' && dragging) {
      mods = { ...mods, alt: e.type === 'keydown' };
      pending = true;
      schedule();
    }
  };
  const finish = (e: PointerEvent | null) => {
    if (ended) return;
    if (e && e.pointerId !== down.pointerId) return;
    ended = true;
    if (raf) cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKey);
    window.removeEventListener('blur', onBlur);
    if (dragging) {
      // Flush the final position so a quick flick ends exactly where the pointer was released.
      if (pending && e) h.move(lastX, mods);
      document.documentElement.classList.remove('tl-is-dragging');
      document.body.style.cursor = prevCursor;
      view.interacting = false;
      h.end?.();
    } else if (e && e.type === 'pointerup' && opts.onClick) {
      opts.onClick(e);
    } else {
      // Cancelled before it became a drag (pointercancel, window blur): let the owner clean up.
      h.end?.();
    }
  };
  const onUp = (e: PointerEvent) => finish(e);
  const onCancel = (e: PointerEvent) => finish(e);
  const onBlur = () => finish(null);

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKey);
  window.addEventListener('blur', onBlur);
  if (dragging) {
    pending = true;
    schedule();
  }
}

// ---------------------------------------------------------------------------
// Snapping
// ---------------------------------------------------------------------------

export interface SnapResult {
  /** Output-time correction to apply. */
  delta: number;
  /** Output time of the target that was snapped to. */
  at: number;
}

/** Snap any of `times` to the nearest target within SNAP_PX. */
export function snapTimes(times: number[], targets: number[], pps: number): SnapResult | null {
  const limit = SNAP_PX / pps;
  let best: SnapResult | null = null;
  let bestDist = limit;
  for (const t of times) {
    for (const g of targets) {
      const d = Math.abs(g - t);
      if (d <= bestDist) {
        bestDist = d;
        best = { delta: g - t, at: g };
      }
    }
  }
  return best;
}

export interface TargetExclude {
  clipEdge?: { id: string; edge: 'start' | 'end' };
  zoomId?: string;
  overlayId?: string;
}

/** Output times worth snapping to: playhead, 0/end, cuts, zoom and text edges. */
export function snapTargets(p: Project, exclude: TargetExclude = {}): number[] {
  const out: number[] = [useEditor.getState().playhead, 0];
  const starts = clipOutputStarts(p.clips);
  p.clips.forEach((c, i) => {
    const s = starts[i];
    const e = s + clipOutputDuration(c);
    const ex = exclude.clipEdge && exclude.clipEdge.id === c.id ? exclude.clipEdge.edge : null;
    if (ex !== 'start') out.push(s);
    if (ex !== 'end') out.push(e);
  });
  for (const z of p.zooms) {
    if (z.id === exclude.zoomId) continue;
    const r = sourceRangeToOutputRanges(p.clips, z.start, z.end)[0];
    if (r) out.push(r.start, r.end);
  }
  for (const o of p.overlays) {
    if (o.id === exclude.overlayId) continue;
    out.push(o.start, o.end);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Time helpers
// ---------------------------------------------------------------------------

/**
 * Output → source time that prefers the EARLIER clip at a boundary (for end edges: the end of a
 * zoom dragged onto a cut belongs to the clip before the cut).
 */
export function outputToSourceEnd(clips: Clip[], tOut: Seconds): Seconds {
  let acc = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const dur = clipOutputDuration(c);
    if (tOut <= acc + dur + 1e-9 || i === clips.length - 1) {
      return c.sourceStart + clamp(tOut - acc, 0, dur) * clampSpeed(c.speed);
    }
    acc += dur;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Scrubbing
// ---------------------------------------------------------------------------

type PlayheadMover = (t: number) => void;
let movePlayheadVisual: PlayheadMover | null = null;

/** The Playhead component registers its imperative mover so scrubbing can move it without lag. */
export function registerPlayheadMover(fn: PlayheadMover | null): void {
  movePlayheadVisual = fn;
}

/** Move the playhead visual directly (while view.scrubbing suspends store-driven placement). */
export function showPlayheadAt(t: number): void {
  movePlayheadVisual?.(t);
}

/** Scrub from a pointerdown on the ruler / playhead head. Seeks are throttled to one per frame. */
export function startScrub(view: TimelineView, e: PointerEvent, onLabel?: (t: number | null) => void): void {
  const s = useEditor.getState();
  if (!s.project || s.duration <= 0) return;
  const wasPlaying = s.playing;
  if (wasPlaying) player.pause();
  view.scrubbing = true;
  const p = s.project;
  const targets = snapTargets(p).filter((_, i) => i > 0); // not the playhead itself
  let last = s.playhead;
  const apply = (clientX: number, mods: DragMods) => {
    const dur = useEditor.getState().duration;
    let t = clamp(view.timeAtClientX(clientX), 0, dur);
    if (view.snapEnabled && !mods.alt) {
      const sn = snapTimes([t], targets, view.pps);
      if (sn) t = sn.at;
    }
    last = t;
    movePlayheadVisual?.(t);
    onLabel?.(t);
    player.seek(t);
  };
  startDrag(
    view,
    e,
    {
      move: apply,
      end: () => {
        view.scrubbing = false;
        onLabel?.(null);
        movePlayheadVisual?.(last);
        if (wasPlaying) player.play();
      },
    },
    { immediate: true, cursor: 'ew-resize' },
  );
}
