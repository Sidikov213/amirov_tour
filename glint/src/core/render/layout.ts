/**
 * Pure layout math of the compositor (no canvas needed; unit-tested in Node).
 *
 * Geometry
 * --------
 *   output ─┬─ padding P = frame.padding · min(output.w, output.h) on every side
 *           └─ card (centered, largest that fits) = chrome bar (height c·W) + content (W × W/a)
 * where W is the card width, a the aspect of the CROPPED source and c = chromeRatio(chrome, a).
 * Every size is relative (fractions of the output's shorter side or of the card width) so a
 * project looks identical at 720p and 4K.
 *
 * Camera
 * ------
 * The camera zooms by scaling the whole card (chrome, content, border, shadow) by s = camera.scale
 * about a point chosen so that the viewport rect (content space, {cx - 0.5/s, cy - 0.5/s, 1/s, 1/s})
 * lands exactly on layout.content. As an affine map from layout pixels to output pixels:
 *     device = s · p + t,   t = content.xy · (1 - s) - v.xy · content.wh · s
 * where v.xy is the viewport's top-left corner in content space.
 */
import type { AspectRatio, CameraState, Layout, Point, ProjectSettings, Rect, Size, WindowChrome } from '../types';

/** Chrome bar height as a fraction of the card width. */
export const CHROME_BAR_RATIO = 0.042;
/** …but never more than this fraction of the content height (very wide sources). */
export const CHROME_MAX_OF_CONTENT = 0.12;
/** Output aspect ratios are clamped to [1/4, 4] (extreme crops would otherwise make absurd canvases). */
export const MAX_OUTPUT_ASPECT = 4;
/** Webcam bubble size factor while the camera is fully zoomed in (shrinkOnZoom). */
export const WEBCAM_SHRUNK_FACTOR = 0.65;

const FALLBACK_SCREEN: Size = { w: 1920, h: 1080 };
const MAX_PADDING = 0.35;
const MIN_SHORT_SIDE = 2;
const MAX_SHORT_SIDE = 8192;

const FIXED_ASPECTS: Record<Exclude<AspectRatio, 'auto'>, number> = {
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '1:1': 1,
  '4:5': 4 / 5,
  '4:3': 4 / 3,
};

const isPos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const fin = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const clamp01 = (v: number): number => clamp(fin(v, 0), 0, 1);
/** Round to the nearest even integer >= 2 (video encoders want even dimensions). */
const even = (v: number): number => Math.max(2, 2 * Math.round(v / 2));

/** A usable pixel size (finite, > 0) or the 1080p fallback. */
export function sanitizeSize(s: Size | null | undefined): Size {
  return s && isPos(s.w) && isPos(s.h) ? { w: s.w, h: s.h } : { ...FALLBACK_SCREEN };
}

/** settings.crop (normalized) → source pixels, clamped inside the frame. null / degenerate → full frame. */
export function sourceCropRect(crop: Rect | null | undefined, screen: Size): Rect {
  const W = screen.w;
  const H = screen.h;
  if (!crop) return { x: 0, y: 0, w: W, h: H };
  const x = clamp01(crop.x);
  const y = clamp01(crop.y);
  const w = Math.min(fin(crop.w, 0), 1 - x);
  const h = Math.min(fin(crop.h, 0), 1 - y);
  if (!(w > 0 && h > 0)) return { x: 0, y: 0, w: W, h: H };
  // At least one source pixel on each axis.
  const pw = Math.min(W, Math.max(w * W, 1));
  const ph = Math.min(H, Math.max(h * H, 1));
  return { x: Math.min(x * W, W - pw), y: Math.min(y * H, H - ph), w: pw, h: ph };
}

/**
 * Chrome bar height / card width. ≈4.2 % of the card width (chunky enough to read in a video
 * thumbnail), capped to 12 % of the content height so ultra-wide sources don't get a huge bar.
 */
export function chromeRatio(chrome: WindowChrome, contentAspect: number): number {
  if (chrome === 'none' || !isPos(contentAspect)) return 0;
  return Math.min(CHROME_BAR_RATIO, CHROME_MAX_OF_CONTENT / contentAspect);
}

function paddingFraction(settings: ProjectSettings): number {
  return clamp(fin(settings.frame?.padding, 0), 0, MAX_PADDING);
}

/** Aspect (w/h) of the cropped source. */
function contentAspect(settings: ProjectSettings, screenSize: Size): number {
  const crop = sourceCropRect(settings.crop, sanitizeSize(screenSize));
  return crop.w / crop.h;
}

/** A platform-friendly output ratio that aspect 'auto' snaps to. */
export interface StandardAspect {
  /** Display label, e.g. '16:9'. */
  label: string;
  /** w / h */
  ratio: number;
}

/** Ratios players and social sites show without bars; 'auto' snaps to the nearest one when the source is close. */
export const STANDARD_ASPECTS: readonly StandardAspect[] = [
  { label: '16:9', ratio: 16 / 9 },
  { label: '16:10', ratio: 16 / 10 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '1:1', ratio: 1 },
  { label: '4:5', ratio: 4 / 5 },
  { label: '3:4', ratio: 3 / 4 },
  { label: '10:16', ratio: 10 / 16 },
  { label: '9:16', ratio: 9 / 16 },
];
/**
 * How far (relative) the cropped source aspect may be from a standard ratio for 'auto' to snap to it.
 * 8 % covers a 16:9 screen with a cropped menu bar / dock, a 1366×768 laptop or a 16:10 MacBook.
 */
export const AUTO_SNAP_TOLERANCE = 0.08;

/**
 * The standard ratio aspect 'auto' resolves to for this source/crop, or null when the source is not close to
 * one (then the output follows the source aspect plus room for padding & chrome).
 */
export function autoStandardAspect(settings: ProjectSettings, screenSize: Size): StandardAspect | null {
  const a = contentAspect(settings, screenSize);
  let best: StandardAspect | null = null;
  let bestDist = Math.log(1 + AUTO_SNAP_TOLERANCE);
  for (const std of STANDARD_ASPECTS) {
    const d = Math.abs(Math.log(a / std.ratio));
    if (d <= bestDist) {
      best = std;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Output canvas size for the given settings.
 * - aspect 'auto' → the standard ratio closest to the CROPPED source (16:9 for a 16:9 recording; padding and chrome
 *   fit inside it), or, for sources far from every standard ratio, the source aspect + room for padding & chrome
 *   so the card keeps the source aspect.
 * - otherwise the fixed ratio.
 * `shortSide` is the target length of the shorter side in px (e.g. 1080). Both dimensions are rounded to EVEN integers.
 */
export function getOutputSize(settings: ProjectSettings, screenSize: Size, shortSide: number): Size {
  const short = even(clamp(fin(shortSide, 1080) > 0 ? fin(shortSide, 1080) : 1080, MIN_SHORT_SIDE, MAX_SHORT_SIDE));
  const fixed = settings.aspect !== 'auto' ? FIXED_ASPECTS[settings.aspect] : autoStandardAspect(settings, screenSize)?.ratio;

  let ratio: number; // output w / h
  if (fixed !== undefined) {
    ratio = fixed;
  } else {
    // Card = W × W·k with k = 1/a + c (content height + chrome bar, both proportional to W).
    // With padding P = p·short on every side and the card's short side filling short - 2P:
    //   landscape card: OH = short, H = short(1-2p), W = H / k, OW = W + 2P   (and vice versa).
    const a = contentAspect(settings, screenSize);
    const k = 1 / a + chromeRatio(settings.frame?.chrome ?? 'none', a);
    const p = paddingFraction(settings);
    const inner = short * (1 - 2 * p);
    const pad = 2 * p * short;
    const cardAspect = 1 / k;
    ratio = cardAspect >= 1 ? (inner * cardAspect + pad) / short : short / (inner / cardAspect + pad);
  }
  ratio = clamp(ratio, 1 / MAX_OUTPUT_ASPECT, MAX_OUTPUT_ASPECT);
  return ratio >= 1 ? { w: even(short * ratio), h: short } : { w: short, h: even(short / ratio) };
}

/** Card/content placement. The card is the largest rect of the content's aspect (+chrome bar) that fits inside output minus padding. */
export function computeLayout(settings: ProjectSettings, screenSize: Size, output: Size): Layout {
  const screen = sanitizeSize(screenSize);
  const out: Size = { w: Math.max(0, fin(output?.w, 0)), h: Math.max(0, fin(output?.h, 0)) };
  const sourceCrop = sourceCropRect(settings.crop, screen);
  const a = sourceCrop.w / sourceCrop.h;
  const c = chromeRatio(settings.frame?.chrome ?? 'none', a);
  const k = 1 / a + c; // card height / card width

  const S = Math.min(out.w, out.h);
  const P = paddingFraction(settings) * S;
  const availW = Math.max(0, out.w - 2 * P);
  const availH = Math.max(0, out.h - 2 * P);
  const W = Math.min(availW, availH / k);
  const H = W * k;
  const x = (out.w - W) / 2;
  const y = (out.h - H) / 2;
  const chromeHeight = W * c;
  const radius = clamp(fin(settings.frame?.radius, 0) * S, 0, Math.min(W, H) / 2);

  return {
    output: out,
    card: { x, y, w: W, h: H },
    content: { x, y: y + chromeHeight, w: W, h: W / a },
    chromeHeight,
    radius,
    sourceCrop,
  };
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

/** Affine map layout px → output px: device = s · p + (tx, ty). */
export interface CameraTransform {
  s: number;
  tx: number;
  ty: number;
}

/** Center of a viewport of size 1/s clamped inside [0,1] (camera.ts does this too; idempotent). */
function clampCenter(c: number, s: number): number {
  const half = 0.5 / s;
  if (!(half < 0.5) || c !== c) return 0.5;
  return c < half ? half : c > 1 - half ? 1 - half : c;
}

/** Sanitized zoom factor (finite, >= 1). */
export function cameraScale(camera: CameraState | null | undefined): number {
  const s = camera?.scale;
  return typeof s === 'number' && Number.isFinite(s) && s >= 1 ? s : 1;
}

/**
 * Camera transform for a layout. Writes into `out` when given (allocation-free hot path).
 * The viewport is computed inline ({cx - 0.5/s, cy - 0.5/s, 1/s, 1/s}, same as camera.ts viewportRect).
 */
export function cameraTransform(layout: Layout, camera: CameraState | null | undefined, out?: CameraTransform): CameraTransform {
  const res = out ?? { s: 1, tx: 0, ty: 0 };
  const s = cameraScale(camera);
  const vx = clampCenter(fin(camera?.center?.x, 0.5), s) - 0.5 / s;
  const vy = clampCenter(fin(camera?.center?.y, 0.5), s) - 0.5 / s;
  const { content } = layout;
  res.s = s;
  res.tx = content.x * (1 - s) - vx * content.w * s;
  res.ty = content.y * (1 - s) - vy * content.h * s;
  return res;
}

/** Apply a camera transform to a layout rect (writes into `out` when given). */
export function transformRect(r: Rect, t: CameraTransform, out?: Rect): Rect {
  const res = out ?? { x: 0, y: 0, w: 0, h: 0 };
  res.x = r.x * t.s + t.tx;
  res.y = r.y * t.s + t.ty;
  res.w = r.w * t.s;
  res.h = r.h * t.s;
  return res;
}

/**
 * The on-screen transform of the card for a camera: the camera zooms into the content by scaling the
 * whole card around the focus so that viewportRect(camera) fills the card's content area.
 * Returns the content rectangle in output pixels after the camera transform (may extend beyond the canvas).
 */
export function cameraContentRect(layout: Layout, camera: CameraState): Rect {
  return transformRect(layout.content, cameraTransform(layout, camera));
}

/** Convert an output-pixel point to content space (0..1) under the given camera. null if outside the content. */
export function outputToContent(layout: Layout, camera: CameraState, p: Point): Point | null {
  const r = cameraContentRect(layout, camera);
  if (!(r.w > 0 && r.h > 0) || !p) return null;
  const x = (fin(p.x, NaN) - r.x) / r.w;
  const y = (fin(p.y, NaN) - r.y) / r.h;
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
  return { x, y };
}

// ---------------------------------------------------------------------------
// Webcam
// ---------------------------------------------------------------------------

/** Current shrink factor of the webcam bubble (1 → 0.65 as the camera zooms in, when enabled). */
export function webcamShrink(settings: ProjectSettings, camera: CameraState | null | undefined): number {
  if (!settings.webcam?.shrinkOnZoom) return 1;
  const z = clamp01(fin(camera?.zoomAmount, 0));
  return 1 + (WEBCAM_SHRUNK_FACTOR - 1) * z;
}

/** Unshrunk bubble side in px. */
export function webcamBaseSize(settings: ProjectSettings, output: Size): number {
  const S = Math.min(output.w, output.h);
  return Math.min(clamp(fin(settings.webcam?.size, 0.22), 0.02, 1) * S, output.w, output.h);
}

/** Webcam bubble rect in output pixels (or null if webcam disabled/absent). */
export function webcamRect(settings: ProjectSettings, layout: Layout, camera: CameraState, hasWebcam: boolean): Rect | null {
  return webcamRectInto(settings, layout.output, camera, hasWebcam, { x: 0, y: 0, w: 0, h: 0 });
}

/** webcamRect writing into `out` (allocation-free; used by the per-frame renderer). */
export function webcamRectInto(
  settings: ProjectSettings,
  output: Size,
  camera: CameraState | null | undefined,
  hasWebcam: boolean,
  out: Rect,
): Rect | null {
  const wc = settings.webcam;
  if (!hasWebcam || !wc || !wc.enabled || !(output.w > 0 && output.h > 0)) return null;
  const S = Math.min(output.w, output.h);
  const D = webcamBaseSize(settings, output) * webcamShrink(settings, camera);
  if (!(D > 0)) return null;
  out.w = D;
  out.h = D;

  const custom = wc.customPosition;
  if (custom && Number.isFinite(custom.x) && Number.isFinite(custom.y)) {
    // Dragged bubble: keep its center, but never let it leave the canvas.
    out.x = clamp(custom.x * output.w - D / 2, 0, output.w - D);
    out.y = clamp(custom.y * output.h - D / 2, 0, output.h - D);
    return out;
  }
  // Corner placement; when shrinking, the bubble stays anchored to its corner.
  const m = clamp(fin(wc.margin, 0.04), 0, 0.5) * S;
  const corner = wc.corner ?? 'bottom-right';
  const right = corner === 'bottom-right' || corner === 'top-right';
  const bottom = corner === 'bottom-right' || corner === 'bottom-left';
  out.x = clamp(right ? output.w - m - D : m, 0, output.w - D);
  out.y = clamp(bottom ? output.h - m - D : m, 0, output.h - D);
  return out;
}
