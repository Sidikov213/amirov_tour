/**
 * Pre-rendered soft shadows.
 *
 * ctx.shadowBlur on a 1920-px card costs several ms per frame (and much more at 4K), so shadows are
 * rendered ONCE into a small sprite and blitted. The card shadow is a 9-slice sprite: along a
 * straight edge, far enough from the corners, a blurred rounded rect's shadow is translation-
 * invariant, so the sprite only needs the four corners plus a thin strip that gets stretched. That
 * keeps the sprite tiny (a few hundred px) at any output size, and it is drawn with device-pixel-
 * snapped slices so neighbouring pieces never leave hairline seams.
 *
 * The inside of the shape is punched out (like CSS box-shadow), so screenshots with transparent
 * areas don't show a dark ghost through them. The punch is inset by ~1.5 px so the card's own
 * anti-aliased edge still sits on full shadow (no light fringe).
 */
import { createCanvas, ensureSize, get2d, releaseCanvas, type Ctx2D, type Surface } from './canvas';
import { rgba, type RGBA } from './color';
import { smoothRectPath } from './shapes';

/** One Gaussian shadow layer. Lengths in layout px. */
export interface ShadowLayer {
  /** Gaussian standard deviation. */
  sigma: number;
  /** Vertical offset (light from above). */
  dy: number;
  /** Peak opacity. */
  alpha: number;
}

/**
 * Card shadow = three stacked layers (how real objects look under soft studio light):
 *  - ambient: very wide, offset down, carries most of the depth;
 *  - key:     medium blur close to the card, defines its silhouette;
 *  - contact: a 1–2 px occlusion line that crisps the edge on light backgrounds.
 * Sizes are fractions of the output's shorter side S; opacity scales with intensity.
 */
export function cardShadowLayers(S: number, intensity: number): ShadowLayer[] {
  const k = Math.max(0, Math.min(1, intensity));
  return [
    { sigma: 0.04 * S, dy: 0.024 * S, alpha: 0.42 * k },
    { sigma: 0.009 * S, dy: 0.006 * S, alpha: 0.3 * k },
    { sigma: 0.0014 * S, dy: 0.0005 * S, alpha: 0.22 * k },
  ];
}

/** Webcam bubble shadow, relative to the bubble's diameter D. */
export function bubbleShadowLayers(D: number, intensity: number): ShadowLayer[] {
  const k = Math.max(0, Math.min(1, intensity));
  return [
    { sigma: 0.075 * D, dy: 0.04 * D, alpha: 0.42 * k },
    { sigma: 0.02 * D, dy: 0.01 * D, alpha: 0.28 * k },
  ];
}

/** The shape casting a shadow. */
export interface ShadowShape {
  w: number;
  h: number;
  /** Corner radius (smooth corners). Ignored for circles. */
  radius: number;
  circle: boolean;
}

/** Extra slice length kept in the middle of a 9-slice sprite (sprite px). */
const STRIP = 4;
/** Punch-out inset in sprite px (see header). */
const PUNCH_INSET = 1.5;
/** Depth (sprite px) into the card that edge slices keep: the punch inset + its anti-aliasing. */
const EDGE_KEEP = PUNCH_INSET + 1.5;

function shapePath(ctx: Ctx2D, x: number, y: number, w: number, h: number, shape: ShadowShape, r: number): void {
  if (shape.circle) {
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(0, w / 2), Math.max(0, h / 2), 0, 0, Math.PI * 2);
  } else {
    smoothRectPath(ctx, x, y, w, h, r);
  }
}

/** Shadow reach beyond the shape (layout px): 3σ covers 99.7 % of a Gaussian. */
function reachOf(layers: ShadowLayer[]): number {
  let reach = 0;
  for (const l of layers) reach = Math.max(reach, 3 * l.sigma + Math.abs(l.dy));
  return reach;
}

/**
 * A cached shadow sprite. With `slice`, it is a 9-slice sprite whose middle row/column can be
 * stretched to any card size; without, it is a full sprite drawn scaled.
 */
export class ShadowSprite {
  private surface: Surface | null = null;
  /** Sprite px per layout px. */
  private ss = 1;
  /** Margin around the shape in sprite px. */
  private ms = 0;
  /** Shape size inside the sprite (sprite px). */
  private sw = 0;
  private sh = 0;
  /** 9-slice cuts (sprite px). */
  private ax = 0;
  private bx = 0;
  private ay = 0;
  private by = 0;
  private SW = 0;
  private SH = 0;

  /** Numeric signature of the parameters the sprite was built with (allocation-free cache check). */
  private sig: number[] = [];

  /** True when the sprite exists and was built with exactly this signature (first `n` entries of `sig`). */
  isCurrent(sig: ArrayLike<number>, n: number): boolean {
    if (!this.surface || this.sig.length !== n) return false;
    for (let i = 0; i < n; i++) if (this.sig[i] !== sig[i]) return false;
    return true;
  }

  /**
   * (Re)build the sprite. `sig` must capture everything that affects the pixels (the caller
   * derives it from its inputs); it is stored for isCurrent().
   */
  rebuild(sig: ArrayLike<number>, n: number, shape: ShadowShape, layers: ShadowLayer[], tint: RGBA, slice: boolean, scale: number): boolean {
    this.version++;
    this.sig.length = n;
    for (let i = 0; i < n; i++) this.sig[i] = sig[i];
    const ok = this.build(shape, layers, tint, slice, scale);
    if (!ok) this.sig.length = 0;
    return ok;
  }

  /** Incremented on every rebuild (lets composite caches depend on the sprite). */
  version = 0;

  /** Whether a sprite is available to draw. */
  get ready(): boolean {
    return this.surface !== null;
  }

  private build(shape: ShadowShape, layers: ShadowLayer[], tint: RGBA, slice: boolean, scale: number): boolean {
    const ss = Math.max(0.05, Math.min(1, scale));
    const reach = reachOf(layers);
    const ms = Math.ceil((reach + 2) * ss);
    const fullW = shape.w * ss;
    const fullH = shape.h * ss;
    let sw = fullW;
    let sh = fullH;
    if (slice && !shape.circle) {
      // Distance from a corner along an edge after which the shadow profile is invariant:
      // the smooth corner's extent (1.6 r) plus the blur reach.
      const cs = Math.ceil((Math.min(shape.radius * 1.6, shape.w / 2, shape.h / 2) + reach + 2) * ss);
      sw = Math.min(fullW, 2 * cs + STRIP);
      sh = Math.min(fullH, 2 * cs + STRIP);
      this.ax = ms + (sw < fullW ? cs : Math.floor(sw / 2));
      this.ay = ms + (sh < fullH ? cs : Math.floor(sh / 2));
      this.bx = sw < fullW ? this.ax + STRIP : this.ax;
      this.by = sh < fullH ? this.ay + STRIP : this.ay;
    }
    const SW = Math.ceil(2 * ms + sw);
    const SH = Math.ceil(2 * ms + sh);
    if (!this.surface) this.surface = createCanvas(SW, SH);
    const ctx = get2d(this.surface);
    if (!this.surface || !ctx || !(sw > 0 && sh > 0)) {
      this.dispose();
      return false;
    }
    ensureSize(this.surface, SW, SH);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, SW, SH);

    // Classic trick: draw the shape far off to the left and push only its shadow back into view.
    const off = SW + 64;
    const r = shape.radius * ss;
    ctx.fillStyle = '#000';
    for (const l of layers) {
      if (!(l.alpha > 0.001)) continue;
      ctx.shadowColor = rgba(tint, l.alpha);
      ctx.shadowBlur = 2 * l.sigma * ss; // canvas shadowBlur = 2σ
      ctx.shadowOffsetX = off;
      ctx.shadowOffsetY = l.dy * ss;
      ctx.beginPath();
      shapePath(ctx, ms - off, ms, sw, sh, shape, r);
      ctx.fill();
    }
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    const i = PUNCH_INSET;
    shapePath(ctx, ms + i, ms + i, sw - 2 * i, sh - 2 * i, shape, Math.max(0, r - i));
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    this.ss = ss;
    this.ms = ms;
    this.sw = sw;
    this.sh = sh;
    this.SW = SW;
    this.SH = SH;
    return true;
  }

  /**
   * Draw a full (non-sliced) sprite for a shape whose on-screen rect is (x, y, w, h) — the sprite
   * scales with it. Expects an identity transform.
   */
  drawScaled(ctx: Ctx2D, x: number, y: number, w: number, h: number): void {
    if (!this.surface || !(this.sw > 0)) return;
    const fx = w / this.sw;
    const fy = h / this.sh;
    ctx.drawImage(this.surface, x - this.ms * fx, y - this.ms * fy, this.SW * fx, this.SH * fy);
  }

  /**
   * Draw a 9-slice sprite around a card whose on-screen rect is (X, Y, W, H) and whose scale is
   * `s` output px per layout px (the camera zoom). Slices are snapped to device pixels; slices
   * fully outside [0, outW] x [0, outH] are skipped. Expects an identity transform.
   */
  drawSliced(ctx: Ctx2D, X: number, Y: number, W: number, H: number, s: number, outW: number, outH: number): void {
    const src = this.surface;
    if (!src || !(W > 0 && H > 0)) return;
    const f = s / this.ss; // output px per sprite px
    const ms = this.ms;
    // Edges of the three columns / rows in output px.
    const x0 = Math.round(X - ms * f);
    const x1 = Math.round(X + (this.ax - ms) * f);
    const x2 = Math.round(X + W + (this.bx - ms - this.sw) * f);
    const x3 = Math.round(X + W + (this.SW - ms - this.sw) * f);
    const y0 = Math.round(Y - ms * f);
    const y1 = Math.round(Y + (this.ay - ms) * f);
    const y2 = Math.round(Y + H + (this.by - ms - this.sh) * f);
    const y3 = Math.round(Y + H + (this.SH - ms - this.sh) * f);
    if (x3 <= 0 || y3 <= 0 || x0 >= outW || y0 >= outH) return;

    const sx0 = 0;
    const sx1 = this.ax;
    const sx2 = this.bx;
    const sx3 = this.SW;
    const sy0 = 0;
    const sy1 = this.ay;
    const sy2 = this.by;
    const sy3 = this.SH;
    // Corners.
    this.piece(ctx, src, sx0, sy0, sx1, sy1, x0, y0, x1, y1, outW, outH);
    this.piece(ctx, src, sx2, sy0, sx3, sy1, x2, y0, x3, y1, outW, outH);
    this.piece(ctx, src, sx0, sy2, sx1, sy3, x0, y2, x1, y3, outW, outH);
    this.piece(ctx, src, sx2, sy2, sx3, sy3, x2, y2, x3, y3, outW, outH);
    // Stretched edges. Away from the corners everything deeper than the punch inset is fully
    // transparent, so only the band outside the card (+ the inset) is drawn: this halves the
    // pixels touched, which is what costs on software rasterizers. The centre is skipped too.
    const t = EDGE_KEEP;
    const ti = Math.round(t * f);
    this.piece(ctx, src, sx1, sy0, sx2, ms + t, x1, y0, x2, Math.round(Y) + ti, outW, outH);
    this.piece(ctx, src, sx1, this.ms + this.sh - t, sx2, sy3, x1, Math.round(Y + H) - ti, x2, y3, outW, outH);
    this.piece(ctx, src, sx0, sy1, ms + t, sy2, x0, y1, Math.round(X) + ti, y2, outW, outH);
    this.piece(ctx, src, this.ms + this.sw - t, sy1, sx3, sy2, Math.round(X + W) - ti, y1, x3, y2, outW, outH);
  }

  private piece(
    ctx: Ctx2D,
    src: Surface,
    sxa: number,
    sya: number,
    sxb: number,
    syb: number,
    dxa: number,
    dya: number,
    dxb: number,
    dyb: number,
    outW: number,
    outH: number,
  ): void {
    const dw = dxb - dxa;
    const dh = dyb - dya;
    const sw = sxb - sxa;
    const sh = syb - sya;
    if (dw <= 0 || dh <= 0 || sw <= 0 || sh <= 0) return;
    if (dxb <= 0 || dyb <= 0 || dxa >= outW || dya >= outH) return;
    ctx.drawImage(src, sxa, sya, sw, sh, dxa, dya, dw, dh);
  }

  dispose(): void {
    releaseCanvas(this.surface);
    this.surface = null;
    this.sig.length = 0;
  }
}

/** Sprite resolution: shadows are blurry, so ~6 sprite px per σ of the key layer is plenty. */
export function spriteScaleFor(layers: ShadowLayer[], quality: 'preview' | 'export'): number {
  const key = layers.length > 1 ? layers[1].sigma : layers[0]?.sigma ?? 8;
  const s = (quality === 'export' ? 6 : 4.5) / Math.max(1e-3, key);
  return Math.max(0.2, Math.min(1, s));
}
