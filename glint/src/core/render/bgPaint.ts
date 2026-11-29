/**
 * Paints backgrounds (gradient / mesh / solid / image / transparent) and caches the result.
 *
 * The background never moves (the camera only scales the card), so gradient, mesh and image
 * backgrounds are rendered ONCE per (background, output size) into an off-screen surface and
 * blitted 1:1 every frame — the most expensive layer becomes the cheapest.
 */
import type { Background, FrameImage, Size } from '../types';
import { meshBlobs, MESH_FALLOFF } from './backgrounds';
import { createCanvas, ensureSize, get2d, noiseTile, releaseCanvas, supportsCanvasFilter, type Ctx2D, type Surface } from './canvas';
import { averageColor, mix, parseColor, rgba, type RGBA } from './color';

/** Fallback when a gradient/mesh is unusable or an image background has no decoded image yet. */
const FALLBACK_STOPS: Array<[string, number]> = [
  ['#3b3e47', 0],
  ['#1c1d22', 1],
];

/** settings.background.blur is expressed in pixels at a 1080 px short side (scaled with the output). */
export const IMAGE_BLUR_REFERENCE = 1080;
/** Hard cap on the blur radius as a fraction of the short side. */
const IMAGE_BLUR_MAX = 0.12;

// ---------------------------------------------------------------------------
// Painters (draw into any 2D context at identity transform, covering [0,W]x[0,H])
// ---------------------------------------------------------------------------

/** CSS linear-gradient geometry: angle 0 = to top, 90 = to right; the line spans the box diagonal projection. */
export function paintGradient(ctx: Ctx2D, angle: number, stops: Array<{ color: string; pos: number }>, W: number, H: number): void {
  const rad = ((Number.isFinite(angle) ? angle : 135) * Math.PI) / 180;
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);
  const half = (Math.abs(W * dx) + Math.abs(H * dy)) / 2;
  const grad = ctx.createLinearGradient(W / 2 - dx * half, H / 2 - dy * half, W / 2 + dx * half, H / 2 + dy * half);
  let added = 0;
  const sorted = stops.slice().sort((a, b) => a.pos - b.pos);
  for (const s of sorted) {
    try {
      grad.addColorStop(Math.max(0, Math.min(1, Number.isFinite(s.pos) ? s.pos : 0)), s.color);
      added++;
    } catch {
      /* invalid colour: skip the stop */
    }
  }
  if (added === 0) {
    for (const [c, p] of FALLBACK_STOPS) grad.addColorStop(p, c);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
}

/** Base colour + soft elliptical blobs (geometry shared with the CSS swatch, see backgrounds.ts). */
export function paintMesh(ctx: Ctx2D, presetId: string | undefined, colors: string[], W: number, H: number): void {
  const base = parseColor(colors[0] ?? '') ?? parseColor(FALLBACK_STOPS[1][0])!;
  ctx.fillStyle = rgba(base, 1);
  ctx.fillRect(0, 0, W, H);
  for (const b of meshBlobs({ presetId, colors })) {
    // Unit circle in a scaled/translated space = an ellipse with radii (rx·W, ry·H).
    ctx.setTransform(b.rx * W, 0, 0, b.ry * H, b.x * W, b.y * H);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [t, a] of MESH_FALLOFF) grad.addColorStop(t, rgba(b.color, a * b.opacity));
    ctx.fillStyle = grad;
    ctx.fillRect(-1, -1, 2, 2);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Static film grain on top of smooth gradients (kills 8-bit banding, adds a tactile finish). */
export function paintGrain(ctx: Ctx2D, W: number, H: number): void {
  const tile = noiseTile();
  if (!tile) return;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return;
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, W, H);
}

/** Cover-fit rect of an image (iw×ih) over W×H, overscanned by `bleed` px on each side. */
function coverRect(iw: number, ih: number, W: number, H: number, bleed: number): { x: number; y: number; w: number; h: number } {
  const s = Math.max((W + 2 * bleed) / iw, (H + 2 * bleed) / ih);
  const w = iw * s;
  const h = ih * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/**
 * Blur fallback without ctx.filter (Safari, some workers): halve repeatedly with bilinear sampling
 * (each halving is an exact 2×2 box filter), then double back up step by step (bilinear upsampling
 * ≈ a tent filter per step, which avoids the blocky look of one big upscale). Effective σ ≈ 0.5·f.
 */
function blurByResampling(ctx: Ctx2D, src: Surface, W: number, H: number, sigma: number): void {
  const f = Math.min(64, Math.max(1, 2 * sigma));
  let levels = Math.max(1, Math.round(Math.log2(f)));
  let cur: Surface = src;
  let cw = W;
  let ch = H;
  const chain: Surface[] = [];
  while (levels-- > 0 && cw > 2 && ch > 2) {
    const nw = Math.max(1, Math.round(cw / 2));
    const nh = Math.max(1, Math.round(ch / 2));
    const next = createCanvas(nw, nh);
    const nctx = get2d(next);
    if (!next || !nctx) break;
    nctx.imageSmoothingEnabled = true;
    nctx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
    chain.push(next);
    cur = next;
    cw = nw;
    ch = nh;
  }
  // Walk back up through the same sizes.
  for (let i = chain.length - 2; i >= 0; i--) {
    const up = chain[i];
    const uctx = get2d(up)!;
    uctx.clearRect(0, 0, up.width, up.height);
    uctx.imageSmoothingEnabled = true;
    uctx.drawImage(cur, 0, 0, cw, ch, 0, 0, up.width, up.height);
    cur = up;
    cw = up.width;
    ch = up.height;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, W, H);
  for (const c of chain) releaseCanvas(c);
}

/** User image background: cover-fit, blurred (blur = px at 1080p), dimmed with black. */
export function paintImage(ctx: Ctx2D, image: FrameImage, imageSize: Size, blur: number, dim: number, W: number, H: number): void {
  const S = Math.min(W, H);
  const sigma = Math.min(Math.max(0, Number.isFinite(blur) ? blur : 0) * (S / IMAGE_BLUR_REFERENCE), IMAGE_BLUR_MAX * S);
  ctx.fillStyle = '#111114';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const iw = imageSize.w;
  const ih = imageSize.h;
  if (sigma < 0.3) {
    const r = coverRect(iw, ih, W, H, 0);
    ctx.drawImage(image, r.x, r.y, r.w, r.h);
  } else if (supportsCanvasFilter()) {
    // Overscan by 3σ so the blur never pulls transparent pixels in from outside the image.
    const r = coverRect(iw, ih, W, H, 3 * sigma);
    ctx.filter = `blur(${sigma.toFixed(2)}px)`;
    ctx.drawImage(image, r.x, r.y, r.w, r.h);
    ctx.filter = 'none';
  } else {
    const tmp = createCanvas(W, H);
    const tctx = get2d(tmp);
    const r = coverRect(iw, ih, W, H, 3 * sigma);
    if (tmp && tctx) {
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(image, r.x, r.y, r.w, r.h);
      blurByResampling(ctx, tmp, W, H, sigma);
      releaseCanvas(tmp);
    } else {
      ctx.drawImage(image, r.x, r.y, r.w, r.h);
    }
  }
  const d = Math.max(0, Math.min(1, Number.isFinite(dim) ? dim : 0));
  if (d > 0) {
    ctx.fillStyle = `rgba(0,0,0,${d})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/**
 * Colour of the card's drop shadow for a background: mostly black with a hint of the background's
 * own hue — shadows on a coloured surface are a darker version of that surface, never neutral grey.
 */
export function shadowTint(bg: Background): RGBA {
  const black: RGBA = { r: 0, g: 0, b: 0, a: 1 };
  let avg: RGBA | null = null;
  if (bg.type === 'gradient') avg = averageColor(bg.stops.map((s) => s.color));
  else if (bg.type === 'mesh') avg = averageColor(bg.colors);
  else if (bg.type === 'solid') avg = parseColor(bg.color);
  if (!avg) return { r: 6, g: 6, b: 12, a: 1 };
  return mix(black, avg, 0.2);
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

function backgroundKey(bg: Background, W: number, H: number): string {
  switch (bg.type) {
    case 'gradient':
      return `g|${bg.angle}|${bg.stops.map((s) => `${s.color}@${s.pos}`).join(',')}|${W}x${H}`;
    case 'mesh':
      return `m|${bg.presetId ?? ''}|${bg.colors.join(',')}|${W}x${H}`;
    case 'image':
      return `i|${bg.mediaId}|${bg.blur}|${bg.dim}|${W}x${H}`;
    case 'solid':
      return `s|${bg.color}`;
    default:
      return 't';
  }
}

/** Backgrounds that are painted once into an off-screen surface (vs. a plain fill/clear). */
const isCachedKind = (bg: Background): boolean => bg.type === 'gradient' || bg.type === 'mesh' || bg.type === 'image';

/**
 * Cached background layer. The hot path is a reference + size comparison (no allocation);
 * a string key is only computed when the Background object identity changes, so a re-created but
 * equal background (e.g. after undo) does not trigger a repaint either.
 * `version` changes whenever the painted result changes, so composite caches can depend on it.
 */
export class BackgroundLayer {
  private surface: Surface | null = null;
  private ref: Background | null = null;
  private image: FrameImage | null = null;
  private key = '';
  private w = 0;
  private h = 0;
  private ver = 0;

  /**
   * Make sure the cache matches (bg, size, image) and return its version. Cheap when nothing
   * changed. Solid / transparent backgrounds are not cached but still get a version.
   */
  prepare(bg: Background, W: number, H: number, image: FrameImage | null | undefined, imageSize: Size | undefined): number {
    const img = bg?.type === 'image' && image && imageSize && imageSize.w > 0 && imageSize.h > 0 ? image : null;
    if (this.isFresh(bg, W, H, img)) return this.ver;
    this.ver++;
    this.ref = bg;
    this.image = img;
    this.key = bg ? backgroundKey(bg, W, H) : '';
    this.w = W;
    this.h = H;
    if (bg && isCachedKind(bg)) this.rebuild(bg, W, H, img, imageSize);
    return this.ver;
  }

  /** Whether this background fully covers the canvas (false for 'transparent'). */
  static isOpaque(bg: Background): boolean {
    return !!bg && bg.type !== 'transparent';
  }

  /** Draw the background covering the whole output (identity transform expected). */
  draw(ctx: Ctx2D, bg: Background, W: number, H: number, image: FrameImage | null | undefined, imageSize: Size | undefined): void {
    this.prepare(bg, W, H, image, imageSize);
    if (!bg || bg.type === 'transparent') {
      ctx.clearRect(0, 0, W, H);
    } else if (bg.type === 'solid') {
      ctx.fillStyle = '#000';
      ctx.fillStyle = bg.color;
      ctx.fillRect(0, 0, W, H);
    } else if (this.surface) {
      ctx.drawImage(this.surface, 0, 0);
    } else {
      this.paint(ctx, bg, W, H, this.image, imageSize); // no off-screen surface available: paint directly
    }
  }

  private isFresh(bg: Background, W: number, H: number, img: FrameImage | null): boolean {
    if (this.ver === 0 || this.w !== W || this.h !== H || this.image !== img) return false;
    if (bg && isCachedKind(bg) && !this.surface && createCanvasPossible()) return false;
    if (this.ref === bg) return true;
    if (!bg) return false;
    const key = backgroundKey(bg, W, H);
    if (key !== this.key) return false;
    this.ref = bg;
    return true;
  }

  private rebuild(bg: Background, W: number, H: number, img: FrameImage | null, imageSize: Size | undefined): void {
    if (!this.surface) this.surface = createCanvas(W, H);
    const ctx = get2d(this.surface);
    if (!this.surface || !ctx) {
      this.surface = null;
      return;
    }
    ensureSize(this.surface, W, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    this.paint(ctx, bg, W, H, img, imageSize);
  }

  private paint(ctx: Ctx2D, bg: Background, W: number, H: number, img: FrameImage | null, imageSize: Size | undefined): void {
    if (bg.type === 'gradient') {
      paintGradient(ctx, bg.angle, Array.isArray(bg.stops) ? bg.stops : [], W, H);
      paintGrain(ctx, W, H);
    } else if (bg.type === 'mesh') {
      paintMesh(ctx, bg.presetId, Array.isArray(bg.colors) ? bg.colors : [], W, H);
      paintGrain(ctx, W, H);
    } else if (bg.type === 'image' && img && imageSize) {
      paintImage(ctx, img, imageSize, bg.blur, bg.dim, W, H);
    } else {
      // Image not decoded yet (or missing): neutral graphite so the card still reads well.
      paintGradient(ctx, 160, FALLBACK_STOPS.map(([color, pos]) => ({ color, pos })), W, H);
      paintGrain(ctx, W, H);
    }
  }

  dispose(): void {
    releaseCanvas(this.surface);
    this.surface = null;
    this.ref = null;
    this.image = null;
    this.key = '';
    this.ver++;
  }
}

/** Off-screen surfaces exist on this platform (false in Node). */
let canCreate: boolean | undefined;
function createCanvasPossible(): boolean {
  if (canCreate === undefined) canCreate = typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined';
  return canCreate;
}
