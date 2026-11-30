/**
 * OWNER: agent "compositor" (Phase 1).
 * Canvas2D compositor shared by the live preview, image export and video export.
 * Must be deterministic and work with both CanvasRenderingContext2D and OffscreenCanvasRenderingContext2D
 * (export runs on OffscreenCanvas, possibly in a worker — never touch `document` here).
 *
 * Frame = background (cached) → card shadow (9-slice sprite) → card [content + chrome bar, clipped
 * to a continuous-corner rect, all under the camera transform] → border / window outline →
 * webcam bubble → text overlays (sprites) → watermark (sprite).
 *
 * Every expensive layer is cached and validated with allocation-free checks, so a steady-state
 * frame is a handful of drawImage calls plus one clip path (see dev/compositor for timings).
 * Layout math lives in layout.ts (pure, unit-tested) and is re-exported from here.
 */
import type { Background, CameraState, FrameImage, Layout, ProjectSettings, Rect, RenderSources, RenderState } from '../types';
import { BackgroundLayer, shadowTint } from './bgPaint';
import { createCanvas, ensureSize, get2d, releaseCanvas, supportsCanvasFilter, type Surface } from './canvas';
import { chromeOutlineColor, drawChromeBar } from './chrome';
import type { RGBA } from './color';
import { cameraTransform, transformRect, webcamBaseSize, webcamRectInto, type CameraTransform } from './layout';
import { OverlayRenderer } from './overlays';
import { cardShadowLayers, ShadowSprite, spriteScaleFor } from './shadow';
import { smoothRectPath } from './shapes';
import { WatermarkRenderer } from './watermark';
import { WebcamRenderer } from './webcam';

export {
  cameraContentRect,
  computeLayout,
  getOutputSize,
  outputToContent,
  webcamRect,
  cameraTransform,
  chromeRatio,
  sourceCropRect,
  WEBCAM_SHRUNK_FACTOR,
  type CameraTransform,
} from './layout';

export { preloadRenderFonts } from './text';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface CompositorOptions {
  /** 'preview' may use cheaper shadows/blur; 'export' must be full quality. */
  quality?: 'preview' | 'export';
}

const IDENTITY_CAMERA: CameraState = { scale: 1, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 0 };

/** Camera velocity below which motion blur is not applied. */
const MOTION_BLUR_MIN_VELOCITY = 0.04;
/** Max motion blur radius (× output short side) at velocity 1. */
const MOTION_BLUR_MAX = 0.0028;
/** Motion blur radii are quantized to this step (px) so their filter strings can be reused. */
const MOTION_BLUR_STEP = 0.25;

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const finiteOr = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export class Compositor {
  private readonly quality: 'preview' | 'export';
  private readonly background = new BackgroundLayer();
  private readonly cardShadow = new ShadowSprite();
  private readonly webcam = new WebcamRenderer();
  private readonly overlays = new OverlayRenderer();
  private readonly watermark = new WatermarkRenderer();

  // Placeholder (no screen frame yet) sprite, at layout content size.
  private placeholder: Surface | null = null;
  private placeholderW = 0;
  private placeholderH = 0;

  // Static layer = background + card shadow, composited once and reused while the camera is at
  // rest (most frames): a single 1:1 blit instead of a background blit plus 8 shadow slices.
  private staticLayer: Surface | null = null;
  private readonly staticSig: number[] = new Array<number>(9).fill(NaN);

  // Shadow tint follows the background.
  private tintFor: Background | null = null;
  private tint: RGBA = { r: 6, g: 6, b: 12, a: 1 };

  // The watermark picks its light/dark plate from the backdrop under it (one probe, no per-frame allocation).
  private lumBg: Background | null = null;
  private readonly lumProbe = (r: Rect): number => (this.lumBg ? this.background.luminanceAt(this.lumBg, r) : 0);

  // Scratch objects reused every frame (no per-frame allocation).
  private readonly xf: CameraTransform = { s: 1, tx: 0, ty: 0 };
  private readonly cardDev: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly contentDev: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly wcRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly shadowSig: number[] = new Array<number>(9).fill(0);
  private readonly blurFilters: string[] = [];
  /** Radius (px) of the last motion blur filter returned. */
  private blurRadius = 0;

  constructor(opts?: CompositorOptions) {
    this.quality = opts?.quality === 'export' ? 'export' : 'preview';
  }

  /**
   * Draw one frame: background → shadow → card (chrome bar + rounded clipped content with camera transform)
   * → border → webcam bubble → text overlays → watermark.
   * Caches expensive layers (background, shadow sprite) keyed by settings + size.
   */
  render(ctx: Ctx2D, settings: ProjectSettings, sources: RenderSources, state: RenderState, layout: Layout): void {
    const W = layout?.output?.w;
    const H = layout?.output?.h;
    if (!(W > 0 && H > 0) || !settings) return;
    const S = Math.min(W, H);
    const camera = state?.camera ?? IDENTITY_CAMERA;

    ctx.save();
    try {
      this.resetState(ctx);
      const xf = cameraTransform(layout, camera, this.xf);
      const card = transformRect(layout.card, xf, this.cardDev);
      transformRect(layout.content, xf, this.contentDev);
      const hasCard = card.w > 0 && card.h > 0;

      // Background + card shadow: one cached blit at rest, layer by layer while zooming.
      if (!(xf.s === 1 && this.drawStaticLayer(ctx, settings, sources, layout, S, W, H))) {
        this.background.draw(ctx, settings.background, W, H, sources?.backgroundImage, sources?.backgroundImageSize);
        if (hasCard && this.prepareCardShadow(settings, layout, S)) {
          this.cardShadow.drawSliced(ctx, card.x, card.y, card.w, card.h, xf.s, W, H);
        }
      }
      if (hasCard && card.x < W && card.y < H && card.x + card.w > 0 && card.y + card.h > 0) {
        this.drawCard(ctx, settings, sources, layout, camera, S, W, H);
      }

      const hasWebcam = !!sources?.webcam;
      const wc = webcamRectInto(settings, layout.output, camera, hasWebcam, this.wcRect);
      if (wc) {
        this.webcam.draw(ctx, settings.webcam, wc, webcamBaseSize(settings, layout.output), S, sources.webcam, sources.webcamSize, this.quality);
      }

      this.overlays.draw(ctx, state?.overlays, layout.output);

      if (settings.watermark) this.watermark.draw(ctx, layout.output, wc, this.backdropLuminance(settings.background));
    } finally {
      ctx.restore();
    }
  }

  /** Drop caches. */
  dispose(): void {
    this.background.dispose();
    this.cardShadow.dispose();
    this.webcam.dispose();
    this.overlays.dispose();
    this.watermark.dispose();
    releaseCanvas(this.placeholder);
    this.placeholder = null;
    releaseCanvas(this.staticLayer);
    this.staticLayer = null;
    this.staticSig.fill(NaN);
    this.placeholderW = 0;
    this.placeholderH = 0;
    this.tintFor = null;
  }

  // -------------------------------------------------------------------------

  private resetState(ctx: Ctx2D): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (typeof (ctx as { filter?: unknown }).filter === 'string') ctx.filter = 'none';
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = this.quality === 'export' ? 'high' : 'medium';
  }

  /** Luminance probe of the painted background (memoised per background version and rect). */
  private backdropLuminance(bg: Background): (r: Rect) => number {
    this.lumBg = bg;
    return this.lumProbe;
  }

  private shadowTint(bg: Background): RGBA {
    if (bg !== this.tintFor) {
      this.tint = shadowTint(bg);
      this.tintFor = bg;
    }
    return this.tint;
  }

  /** Make sure the card shadow sprite is current; false when there is no shadow to draw. */
  private prepareCardShadow(settings: ProjectSettings, layout: Layout, S: number): boolean {
    const k = clamp01(finiteOr(settings.frame?.shadow, 0));
    if (k <= 0.001 || !(layout.card.w > 0 && layout.card.h > 0)) return false;
    const tint = this.shadowTint(settings.background);
    const sig = this.shadowSig;
    sig[0] = layout.card.w;
    sig[1] = layout.card.h;
    sig[2] = layout.radius;
    sig[3] = S;
    sig[4] = k;
    sig[5] = tint.r;
    sig[6] = tint.g;
    sig[7] = tint.b;
    sig[8] = this.quality === 'export' ? 1 : 0;
    if (this.cardShadow.isCurrent(sig, 9)) return true;
    const layers = cardShadowLayers(S, k);
    return this.cardShadow.rebuild(
      sig,
      9,
      { w: layout.card.w, h: layout.card.h, radius: layout.radius, circle: false },
      layers,
      tint,
      true,
      spriteScaleFor(layers, this.quality),
    );
  }

  /**
   * Camera at rest: blit the cached background + shadow composite. Returns false when no
   * off-screen surface is available (caller then draws the layers directly).
   */
  private drawStaticLayer(ctx: Ctx2D, settings: ProjectSettings, sources: RenderSources, layout: Layout, S: number, W: number, H: number): boolean {
    const bg = settings.background;
    const bgVersion = this.background.prepare(bg, W, H, sources?.backgroundImage, sources?.backgroundImageSize);
    const shadow = this.prepareCardShadow(settings, layout, S);
    const c = layout.card;
    const sig = this.staticSig;
    const fresh =
      this.staticLayer !== null &&
      sig[0] === bgVersion &&
      sig[1] === (shadow ? this.cardShadow.version : -1) &&
      sig[2] === W &&
      sig[3] === H &&
      sig[4] === c.x &&
      sig[5] === c.y &&
      sig[6] === c.w &&
      sig[7] === c.h;
    if (!fresh) {
      if (!this.staticLayer) this.staticLayer = createCanvas(W, H);
      const sctx = get2d(this.staticLayer);
      if (!this.staticLayer || !sctx) {
        this.staticLayer = null;
        return false;
      }
      ensureSize(this.staticLayer, W, H);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.globalAlpha = 1;
      sctx.globalCompositeOperation = 'source-over';
      sctx.imageSmoothingEnabled = true;
      sctx.clearRect(0, 0, W, H);
      this.background.draw(sctx, bg, W, H, sources?.backgroundImage, sources?.backgroundImageSize);
      if (shadow) this.cardShadow.drawSliced(sctx, c.x, c.y, c.w, c.h, 1, W, H);
      sig[0] = bgVersion;
      sig[1] = shadow ? this.cardShadow.version : -1;
      sig[2] = W;
      sig[3] = H;
      sig[4] = c.x;
      sig[5] = c.y;
      sig[6] = c.w;
      sig[7] = c.h;
    }
    if (!BackgroundLayer.isOpaque(bg)) ctx.clearRect(0, 0, W, H);
    ctx.drawImage(this.staticLayer!, 0, 0);
    return true;
  }

  private drawCard(
    ctx: Ctx2D,
    settings: ProjectSettings,
    sources: RenderSources,
    layout: Layout,
    camera: CameraState,
    S: number,
    W: number,
    H: number,
  ): void {
    const xf = this.xf;
    const c = this.cardDev;
    const r = layout.radius * xf.s;
    const frame = settings.frame;
    const chrome = frame?.chrome ?? 'none';

    ctx.save();
    ctx.beginPath();
    smoothRectPath(ctx, c.x, c.y, c.w, c.h, r);
    ctx.clip();
    const screen = sources?.screen;
    const drawn = screen && frameReady(screen) ? this.drawScreen(ctx, screen, layout, settings, camera, S, W, H) : false;
    if (!drawn) this.drawPlaceholder(ctx, layout);
    if (layout.chromeHeight > 0 && chrome !== 'none') {
      const barBottom = c.y + layout.chromeHeight * xf.s;
      if (barBottom > 0 && c.y < H) {
        ctx.setTransform(xf.s, 0, 0, xf.s, xf.tx, xf.ty);
        drawChromeBar(ctx, chrome, frame.chromeTitle, layout.card, layout.chromeHeight, layout.radius, 1 / xf.s);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
    }
    ctx.restore();

    // Border: an inner stroke, so it never changes the layout.
    const bw = Math.min(finiteOr(frame?.borderWidth, 0) * S * xf.s, Math.min(c.w, c.h) / 4);
    if (bw > 0.2) {
      ctx.beginPath();
      smoothRectPath(ctx, c.x + bw / 2, c.y + bw / 2, c.w - bw, c.h - bw, Math.max(0, r - bw / 2));
      ctx.lineWidth = bw;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.strokeStyle = frame.borderColor;
      ctx.stroke();
    }
    // macOS-style hairline around windows with chrome (crisp definition against any background).
    const outline = chromeOutlineColor(chrome);
    if (outline && bw <= 0.2) {
      const hair = Math.max(1, (S / 1080) * Math.min(xf.s, 2));
      ctx.beginPath();
      smoothRectPath(ctx, c.x + hair / 2, c.y + hair / 2, c.w - hair, c.h - hair, Math.max(0, r - hair / 2));
      ctx.lineWidth = hair;
      ctx.strokeStyle = outline;
      ctx.stroke();
    }
  }

  /**
   * Draw the (cropped) screen frame into the transformed content rect. Only the part of the source
   * that is actually visible on the canvas is sampled (matters at high zoom). Returns false when
   * the frame could not be drawn (closed VideoFrame, detached bitmap…).
   */
  private drawScreen(ctx: Ctx2D, screen: FrameImage, layout: Layout, settings: ProjectSettings, camera: CameraState, S: number, W: number, H: number): boolean {
    const d = this.contentDev;
    const crop = layout.sourceCrop;
    if (!(d.w > 0 && d.h > 0 && crop.w > 0 && crop.h > 0)) return true;
    const blur = this.motionBlurFilter(settings, camera, S);
    // With a blur filter the sampled region must overscan the canvas by the blur reach (3σ),
    // otherwise its edges fade to transparent and the background bleeds in at the borders.
    const pad = blur ? Math.ceil(3 * this.blurRadius) : 0;
    const x0 = Math.max(d.x, -pad);
    const y0 = Math.max(d.y, -pad);
    const x1 = Math.min(d.x + d.w, W + pad);
    const y1 = Math.min(d.y + d.h, H + pad);
    if (x1 <= x0 || y1 <= y0) return true; // content entirely off-canvas: nothing to do
    const fx = crop.w / d.w;
    const fy = crop.h / d.h;
    const sx = crop.x + (x0 - d.x) * fx;
    const sy = crop.y + (y0 - d.y) * fy;
    const sw = (x1 - x0) * fx;
    const sh = (y1 - y0) * fy;

    try {
      ctx.drawImage(screen, sx, sy, sw, sh, x0, y0, x1 - x0, y1 - y0);
      if (blur) {
        // Blurred copy over the sharp one: where the blur fades at the content's own edges (e.g.
        // under the chrome bar) the sharp pixels show instead of the background.
        ctx.filter = blur;
        ctx.drawImage(screen, sx, sy, sw, sh, x0, y0, x1 - x0, y1 - y0);
      }
      return true;
    } catch {
      return false;
    } finally {
      if (blur) ctx.filter = 'none';
    }
  }

  /** ctx.filter string for the current camera speed, or null (disabled / slow / unsupported). */
  private motionBlurFilter(settings: ProjectSettings, camera: CameraState, S: number): string | null {
    if (!settings.camera?.motionBlur) return null;
    const v = clamp01(finiteOr(camera.velocity, 0));
    if (v < MOTION_BLUR_MIN_VELOCITY || !supportsCanvasFilter()) return null;
    const px = v * MOTION_BLUR_MAX * S;
    const idx = Math.round(px / MOTION_BLUR_STEP);
    if (idx <= 0) return null;
    this.blurRadius = idx * MOTION_BLUR_STEP;
    let f = this.blurFilters[idx];
    if (f === undefined) f = this.blurFilters[idx] = `blur(${(idx * MOTION_BLUR_STEP).toFixed(2)}px)`;
    return f;
  }

  /** Neutral dark card with a faint dot grid + sparkle, shown until the first screen frame arrives. */
  private drawPlaceholder(ctx: Ctx2D, layout: Layout): void {
    const d = this.contentDev;
    if (!(d.w > 0 && d.h > 0)) return;
    const w = Math.max(1, Math.round(layout.content.w));
    const h = Math.max(1, Math.round(layout.content.h));
    if (!this.placeholder || this.placeholderW !== w || this.placeholderH !== h) {
      if (!this.placeholder) this.placeholder = createCanvas(w, h);
      const pctx = get2d(this.placeholder);
      if (this.placeholder && pctx) {
        ensureSize(this.placeholder, w, h);
        pctx.setTransform(1, 0, 0, 1, 0, 0);
        paintPlaceholder(pctx, w, h);
        this.placeholderW = w;
        this.placeholderH = h;
      } else {
        this.placeholder = null;
      }
    }
    if (this.placeholder) {
      // Only the visible part (matters when zoomed: the content rect can be 5× the canvas).
      const x0 = Math.max(d.x, 0);
      const y0 = Math.max(d.y, 0);
      const x1 = Math.min(d.x + d.w, layout.output.w);
      const y1 = Math.min(d.y + d.h, layout.output.h);
      if (x1 <= x0 || y1 <= y0) return;
      const fx = this.placeholderW / d.w;
      const fy = this.placeholderH / d.h;
      ctx.drawImage(this.placeholder, (x0 - d.x) * fx, (y0 - d.y) * fy, (x1 - x0) * fx, (y1 - y0) * fy, x0, y0, x1 - x0, y1 - y0);
    } else {
      ctx.fillStyle = '#17181d';
      ctx.fillRect(d.x, d.y, d.w, d.h);
    }
  }
}

/**
 * Whether a frame source has pixels to draw. drawImage silently draws nothing for a <video> that has
 * no current frame yet or an <img> still loading, which would leave a hole in the card; those get
 * the placeholder instead. (Closed VideoFrames / ImageBitmaps throw and are handled by the caller.)
 * Element classes are looked up via globalThis so this stays safe in workers.
 */
function frameReady(src: FrameImage): boolean {
  const g = globalThis as { HTMLVideoElement?: typeof HTMLVideoElement; HTMLImageElement?: typeof HTMLImageElement };
  if (g.HTMLVideoElement && src instanceof g.HTMLVideoElement) return src.readyState >= 2 && src.videoWidth > 0;
  if (g.HTMLImageElement && src instanceof g.HTMLImageElement) return src.complete && src.naturalWidth > 0;
  return true;
}

/**
 * Card stand-in while no screen frame is available: flat graphite with the Glint viewfinder mark
 * (four corner brackets) drawn faintly in the middle — an empty monitor, not a decoration.
 */
function paintPlaceholder(ctx: Ctx2D, w: number, h: number): void {
  ctx.fillStyle = '#1c1c1f';
  ctx.fillRect(0, 0, w, h);
  const s = Math.min(w, h) * 0.14;
  const x = (w - s) / 2;
  const y = (h - s) / 2;
  const lw = Math.max(1, s * 0.035);
  const arm = s * 0.28;
  const i = lw / 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = lw;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(x + i, y + arm);
  ctx.lineTo(x + i, y + i);
  ctx.lineTo(x + arm, y + i);
  ctx.moveTo(x + s - arm, y + i);
  ctx.lineTo(x + s - i, y + i);
  ctx.lineTo(x + s - i, y + arm);
  ctx.moveTo(x + s - i, y + s - arm);
  ctx.lineTo(x + s - i, y + s - i);
  ctx.lineTo(x + s - arm, y + s - i);
  ctx.moveTo(x + arm, y + s - i);
  ctx.lineTo(x + i, y + s - i);
  ctx.lineTo(x + i, y + s - arm);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, s * 0.06, 0, Math.PI * 2);
  ctx.fill();
}
