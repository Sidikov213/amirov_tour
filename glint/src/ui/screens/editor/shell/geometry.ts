/**
 * Pure geometry helpers for the interactive preview overlays (webcam drag, text boxes, crop editor)
 * and the derived "what the engine should draw" project (crop mode / inline text editing).
 * All rects here are in canvas (device) pixels unless the name says otherwise.
 */
import type { OverlayStyle, Point, Project, ProjectSettings, Rect, Size, TextOverlay, WebcamCorner } from '../../../../core/types';
import { activeOverlays } from '../../../../core/timeline';
import { computeLayout } from '../../../../core/render/compositor';
import { fontEpoch, fontString, wrapText } from '../../../../core/render/text';

// ---------------------------------------------------------------------------
// Engine project (what the preview renders)
// ---------------------------------------------------------------------------

let memoSrc: Project | null = null;
let memoCrop = false;
let memoEditing: string | null = null;
let memoOut: Project | null = null;
// Sub-object memos so the engine sees stable references (it compares settings/clips by identity).
let cropSettingsFor: ProjectSettings | null = null;
let cropSettings: ProjectSettings | null = null;
let editOverlaysFor: TextOverlay[] | null = null;
let editOverlaysId: string | null = null;
let editOverlays: TextOverlay[] | null = null;

/**
 * Project handed to the PlaybackEngine.
 * - crop mode: the full, uncropped frame without zooms/overlays/webcam so the crop can be judged;
 * - inline text editing: the edited overlay is blanked (the HTML editor draws it instead).
 */
export function engineProject(p: Project, cropMode: boolean, editingId: string | null): Project {
  if (p === memoSrc && cropMode === memoCrop && editingId === memoEditing && memoOut) return memoOut;
  let out = p;
  if (cropMode) {
    if (cropSettingsFor !== p.settings || !cropSettings) {
      cropSettingsFor = p.settings;
      cropSettings = { ...p.settings, crop: null, webcam: { ...p.settings.webcam, enabled: false } };
    }
    out = { ...p, settings: cropSettings, zooms: [], overlays: [] };
  } else if (editingId && p.overlays.some((o) => o.id === editingId)) {
    if (editOverlaysFor !== p.overlays || editOverlaysId !== editingId || !editOverlays) {
      editOverlaysFor = p.overlays;
      editOverlaysId = editingId;
      editOverlays = p.overlays.map((o) => (o.id === editingId ? { ...o, text: '' } : o));
    }
    out = { ...p, overlays: editOverlays };
  }
  memoSrc = p;
  memoCrop = cropMode;
  memoEditing = editingId;
  memoOut = out;
  return out;
}

export function screenSizeOf(p: Project): Size {
  return { w: p.screen.width || 1920, h: p.screen.height || 1080 };
}

/** Layout of the (derived) project for a canvas size. Mirrors what the engine computes. */
export function layoutFor(p: Project, canvas: Size) {
  return computeLayout(p.settings, screenSizeOf(p), canvas);
}

// ---------------------------------------------------------------------------
// Text overlays — mirrors core/render/overlays.ts measurement (see contract request: overlayBox export)
// ---------------------------------------------------------------------------

interface StyleMetrics {
  weight: number;
  line: number;
  padX: number;
  padY: number;
  tracking: number;
  box: boolean;
}

export const OVERLAY_METRICS: Record<OverlayStyle, StyleMetrics> = {
  pill: { weight: 600, line: 1.25, padX: 0.95, padY: 0.46, tracking: -0.008, box: true },
  caption: { weight: 600, line: 1.3, padX: 0.62, padY: 0.34, tracking: -0.004, box: true },
  title: { weight: 700, line: 1.12, padX: 0, padY: 0, tracking: -0.022, box: false },
  plain: { weight: 600, line: 1.22, padX: 0, padY: 0, tracking: -0.01, box: false },
};

const MAX_WIDTH = 0.8;
const EDGE_MARGIN = 0.02;

export interface OverlayBox extends Rect {
  /** Font size in canvas px. */
  px: number;
  /** Corner radius in canvas px. */
  radius: number;
  /** Clamped box centre (canvas px). */
  cx: number;
  cy: number;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
const boxCache = new Map<string, { bw: number; bh: number; px: number; radius: number }>();

function measure(o: TextOverlay, out: Size): { bw: number; bh: number; px: number; radius: number } {
  const key = `${fontEpoch()}|${o.style}|${o.size}|${out.w}x${out.h}|${o.text}`;
  const hit = boxCache.get(key);
  if (hit) return hit;
  const spec = OVERLAY_METRICS[o.style] ?? OVERLAY_METRICS.pill;
  const size = Number.isFinite(o.size) ? o.size : 0.05;
  const px = Math.max(4, Math.min(out.h * 0.4, size * out.h));
  const padX = spec.padX * px;
  const padY = spec.padY * px;
  const lineH = spec.line * px;
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
  const ctx = measureCtx;
  let textW = px * Math.max(1, o.text.length) * 0.55;
  let lines = 1;
  if (ctx) {
    ctx.font = fontString(spec.weight, px);
    const ls = ctx as unknown as { letterSpacing?: string };
    if (typeof ls.letterSpacing === 'string') ls.letterSpacing = `${(spec.tracking * px).toFixed(2)}px`;
    const wrapped = wrapText(ctx, o.text, Math.max(px * 2, out.w * MAX_WIDTH - 2 * padX));
    lines = wrapped.length;
    textW = 0;
    for (const l of wrapped) textW = Math.max(textW, ctx.measureText(l).width);
    if (typeof ls.letterSpacing === 'string') ls.letterSpacing = '0px';
  }
  const bw = Math.ceil(textW + 2 * padX);
  const bh = Math.ceil(lines * lineH + 2 * padY);
  const radius = o.style === 'pill' ? Math.min(bh / 2, 1.05 * px) : o.style === 'caption' ? 0.3 * px : 0;
  const res = { bw, bh, px, radius };
  if (boxCache.size > 200) boxCache.clear();
  boxCache.set(key, res);
  return res;
}

/** Where an overlay's box is drawn on the canvas (same clamping as the renderer, without the appear slide). */
export function overlayBox(o: TextOverlay, out: Size): OverlayBox {
  const { bw, bh, px, radius } = measure(o, out);
  const S = Math.min(out.w, out.h);
  const edge = EDGE_MARGIN * S;
  const pxn = Number.isFinite(o.position?.x) ? o.position.x : 0.5;
  const pyn = Number.isFinite(o.position?.y) ? o.position.y : 0.85;
  const cx = bw + 2 * edge >= out.w ? out.w / 2 : Math.min(out.w - edge - bw / 2, Math.max(edge + bw / 2, pxn * out.w));
  const cy = bh + 2 * edge >= out.h ? out.h / 2 : Math.min(out.h - edge - bh / 2, Math.max(edge + bh / 2, pyn * out.h));
  return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh, px, radius, cx, cy };
}

/** Normalized centre range an overlay can occupy (the renderer clamps boxes on screen). */
export function overlayPositionBounds(o: TextOverlay, out: Size): { minX: number; maxX: number; minY: number; maxY: number } {
  const { bw, bh } = measure(o, out);
  const edge = EDGE_MARGIN * Math.min(out.w, out.h);
  const minX = (edge + bw / 2) / out.w;
  const maxX = (out.w - edge - bw / 2) / out.w;
  const minY = (edge + bh / 2) / out.h;
  const maxY = (out.h - edge - bh / 2) / out.h;
  return {
    minX: Math.min(minX, 0.5),
    maxX: Math.max(maxX, 0.5),
    minY: Math.min(minY, 0.5),
    maxY: Math.max(maxY, 0.5),
  };
}

/**
 * Overlays that get an interactive handle at output time t: the visible ones, plus the selected one
 * while the playhead is inside its time range (it may still be fading in). Image projects: all.
 */
export function visibleOverlayIds(p: Project, t: number, selectedId: string | null): string {
  if (p.kind === 'image') return p.overlays.map((o) => o.id).join('|');
  return activeOverlays(p.overlays, t)
    .filter((a) => a.appear > 0.05 || a.overlay.id === selectedId)
    .map((a) => a.overlay.id)
    .join('|');
}

// ---------------------------------------------------------------------------
// Webcam corners
// ---------------------------------------------------------------------------

export const CORNERS: WebcamCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

/** Centre (normalized output space) of the bubble when docked to a corner. */
export function cornerCenter(settings: ProjectSettings, out: Size, D: number, corner: WebcamCorner): Point {
  const S = Math.min(out.w, out.h);
  const m = Math.min(Math.max(Number.isFinite(settings.webcam.margin) ? settings.webcam.margin : 0.04, 0), 0.5) * S;
  const right = corner === 'bottom-right' || corner === 'top-right';
  const bottom = corner === 'bottom-right' || corner === 'bottom-left';
  const x = Math.min(Math.max(right ? out.w - m - D : m, 0), out.w - D) + D / 2;
  const y = Math.min(Math.max(bottom ? out.h - m - D : m, 0), out.h - D) + D / 2;
  return { x: x / out.w, y: y / out.h };
}

// ---------------------------------------------------------------------------
// Crop
// ---------------------------------------------------------------------------

export type CropAspect = 'free' | '16:9' | '4:3' | '1:1' | '9:16';
export const CROP_ASPECTS: CropAspect[] = ['free', '16:9', '4:3', '1:1', '9:16'];
const ASPECT_VALUE: Record<Exclude<CropAspect, 'free'>, number> = { '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '9:16': 9 / 16 };

export const FULL_CROP: Rect = { x: 0, y: 0, w: 1, h: 1 };

/** Aspect in normalized units (w_n / h_n) for a pixel aspect on a source of size `src`. */
export function normAspect(aspect: CropAspect, src: Size): number | null {
  if (aspect === 'free') return null;
  return (ASPECT_VALUE[aspect] * src.h) / src.w;
}

/** Largest rect of the aspect, centred on `around`'s centre, inside the unit square. */
export function fitAspect(around: Rect, r: number): Rect {
  const cx = around.x + around.w / 2;
  const cy = around.y + around.h / 2;
  // Start from the full-frame fit, then shrink to the current rect's area where possible.
  let w = r >= 1 ? 1 : r;
  let h = w / r;
  if (h > 1) {
    h = 1;
    w = r;
  }
  const area = around.w * around.h;
  const k = Math.sqrt(Math.max(area, 0.0001) / (w * h));
  if (k < 1) {
    w *= Math.max(k, 0.5);
    h *= Math.max(k, 0.5);
  }
  const x = Math.min(Math.max(cx - w / 2, 0), 1 - w);
  const y = Math.min(Math.max(cy - h / 2, 0), 1 - h);
  return { x, y, w, h };
}

/** Detect which preset (if any) a crop already matches. */
export function detectAspect(crop: Rect, src: Size): CropAspect {
  const px = (crop.w * src.w) / Math.max(1e-6, crop.h * src.h);
  for (const a of CROP_ASPECTS) {
    if (a === 'free') continue;
    if (Math.abs(px / ASPECT_VALUE[a] - 1) < 0.01) return a;
  }
  return 'free';
}

export function isFullCrop(c: Rect): boolean {
  return c.x < 0.002 && c.y < 0.002 && c.x + c.w > 0.998 && c.y + c.h > 0.998;
}

export type CropHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const CROP_HANDLES: CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/**
 * Resize a crop rect (normalized) by dragging a handle. `dx/dy` = pointer delta (normalized) since the
 * drag started from `start`. `r` = locked normalized aspect or null. `min` = minimum normalized w/h.
 */
export function resizeCrop(start: Rect, handle: CropHandle, dx: number, dy: number, r: number | null, min: Size): Rect {
  const L0 = start.x;
  const T0 = start.y;
  const R0 = start.x + start.w;
  const B0 = start.y + start.h;
  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');

  if (r === null) {
    let L = L0;
    let T = T0;
    let R = R0;
    let B = B0;
    if (hasW) L = Math.min(Math.max(L0 + dx, 0), R0 - min.w);
    if (hasE) R = Math.max(Math.min(R0 + dx, 1), L0 + min.w);
    if (hasN) T = Math.min(Math.max(T0 + dy, 0), B0 - min.h);
    if (hasS) B = Math.max(Math.min(B0 + dy, 1), T0 + min.h);
    return { x: L, y: T, w: R - L, h: B - T };
  }

  const minW = Math.max(min.w, min.h * r);
  const corner = (hasW || hasE) && (hasN || hasS);
  if (corner) {
    // Anchor the opposite corner; size follows whichever axis the pointer moved further.
    const ax = hasW ? R0 : L0;
    const ay = hasN ? B0 : T0;
    const wFromX = hasW ? start.w - dx : start.w + dx;
    const hFromY = hasN ? start.h - dy : start.h + dy;
    let w = Math.max(wFromX, hFromY * r);
    const maxW = Math.min(hasW ? ax : 1 - ax, (hasN ? ay : 1 - ay) * r);
    w = Math.min(Math.max(w, minW), maxW);
    const h = w / r;
    return { x: hasW ? ax - w : ax, y: hasN ? ay - h : ay, w, h };
  }
  if (hasW || hasE) {
    const ax = hasW ? R0 : L0;
    const cy = T0 + start.h / 2;
    let w = hasW ? start.w - dx : start.w + dx;
    const maxW = Math.min(hasW ? ax : 1 - ax, 2 * Math.min(cy, 1 - cy) * r);
    w = Math.min(Math.max(w, minW), maxW);
    const h = w / r;
    return { x: hasW ? ax - w : ax, y: cy - h / 2, w, h };
  }
  const ay = hasN ? B0 : T0;
  const cx = L0 + start.w / 2;
  let h = hasN ? start.h - dy : start.h + dy;
  const maxH = Math.min(hasN ? ay : 1 - ay, (2 * Math.min(cx, 1 - cx)) / r);
  h = Math.min(Math.max(h, minW / r), maxH);
  const w = h * r;
  return { x: cx - w / 2, y: hasN ? ay - h : ay, w, h };
}

export function moveCrop(start: Rect, dx: number, dy: number): Rect {
  return {
    x: Math.min(Math.max(start.x + dx, 0), 1 - start.w),
    y: Math.min(Math.max(start.y + dy, 0), 1 - start.h),
    w: start.w,
    h: start.h,
  };
}
