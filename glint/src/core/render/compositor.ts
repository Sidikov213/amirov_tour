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
import { smoothRectPath, sparklePath } from './shapes';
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

  // Shadow tint follows the background.
  private tintFor: Background | null = null;
  private tint: RGBA = { r: 6, g: 6, b: 12, a: 1 };

  // Scratch objects reused every frame (no per-frame allocation).
  private readonly xf: CameraTransform = { s: 1, tx: 0, ty: 0 };
  private readonly cardDev: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly contentDev: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly wcRect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private readonly shadowSig: number[] = new Array<number>(9).fill(0);
  private readonly blurFilters: string[] = [];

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
      this.background.draw(ctx, settings.background, W, H, sources?.backgroundImage, sources?.backgroundImageSize);

      const xf = cameraTransform(layout, camera, this.xf);
      const card = transformRect(layout.card, xf, this.cardDev);
      transformRect(layout.content, xf, this.contentDev);
      if (card.w > 0 && card.h > 0 && card.x < W && card.y < H && card.x + card.w > 0 && card.y + card.h > 0) {
        this.drawCardShadow(ctx, settings, layout, S, W, H);
        this.drawCard(ctx, settings, sources, layout, camera, S, W, H);
      } else if (card.w > 0 && card.h > 0) {
        // Card fully off-screen (extreme zoom of a corner): only its shadow could still show.
        this.drawCardShadow(ctx, settings, layout, S, W, H);
      }

      const hasWebcam = !!sources?.webcam;
      const wc = webcamRectInto(settings, layout.output, camera, hasWebcam, this.wcRect);
      if (wc) {
        this.webcam.draw(ctx, settings.webcam, wc, webcamBaseSize(settings, layout.output), S, sources.webcam, sources.webcamSize, this.quality);
      }

      this.overlays.draw(ctx, state?.overlays, layout.output);

      if (settings.watermark) this.watermark.draw(ctx, layout.output, wc);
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

  private shadowTint(bg: Background): RGBA {
    if (bg !== this.tintFor) {
      this.tint = shadowTint(bg);
      this.tintFor = bg;
    }
    return this.tint;
  }

  private drawCardShadow(ctx: Ctx2D, settings: ProjectSettings, layout: Layout, S: number, W: number, H: number): void {
    const k = clamp01(finiteOr(settings.frame?.shadow, 0));
    if (k <= 0.001) return;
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
    if (!this.cardShadow.isCurrent(sig, 9)) {
      const layers = cardShadowLayers(S, k);
      this.cardShadow.rebuild(
        sig,
        9,
        { w: layout.card.w, h: layout.card.h, radius: layout.radius, circle: false },
        layers,
        tint,
        true,
        spriteScaleFor(layers, this.quality),
      );
    }
    const c = this.cardDev;
    this.cardShadow.drawSliced(ctx, c.x, c.y, c.w, c.h, this.xf.s, W, H);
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
    const drawn = sources?.screen ? this.drawScreen(ctx, sources.screen, layout, settings, camera, S, W, H) : false;
    if (!drawn) this.drawPlaceholder(ctx, layout);
    if (layout.chromeHeight > 0 && chrome !== 'none') {
      const barBottom = c.y + layout.chromeHeight * xf.s;
      if (barBottom > 0 && c.y < H) {
        ctx.setTransform(xf.s, 0, 0, xf.s, xf.tx, xf.ty);
        drawChromeBar(ctx, chrome, frame.chromeTitle, layout.card, layout.chromeHeight, layout.radius);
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
    const x0 = Math.max(d.x, 0);
    const y0 = Math.max(d.y, 0);
    const x1 = Math.min(d.x + d.w, W);
    const y1 = Math.min(d.y + d.h, H);
    if (x1 <= x0 || y1 <= y0) return true; // content entirely off-canvas: nothing to do
    const fx = crop.w / d.w;
    const fy = crop.h / d.h;
    const sx = crop.x + (x0 - d.x) * fx;
    const sy = crop.y + (y0 - d.y) * fy;
    const sw = (x1 - x0) * fx;
    const sh = (y1 - y0) * fy;

    const blur = this.motionBlurFilter(settings, camera, S);
    if (blur) ctx.filter = blur;
    try {
      ctx.drawImage(screen, sx, sy, sw, sh, x0, y0, x1 - x0, y1 - y0);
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
      ctx.drawImage(this.placeholder, d.x, d.y, d.w, d.h);
    } else {
      ctx.fillStyle = '#17181d';
      ctx.fillRect(d.x, d.y, d.w, d.h);
    }
  }
}

function paintPlaceholder(ctx: Ctx2D, w: number, h: number): void {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#1b1c22');
  grad.addColorStop(1, '#121317');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // Dot grid
  const step = Math.max(10, Math.min(w, h) / 22);
  const r = Math.max(0.7, step * 0.06);
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath();
  const ox = (w % step) / 2;
  const oy = (h % step) / 2;
  for (let y = oy; y <= h; y += step) {
    for (let x = ox; x <= w; x += step) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  ctx.fill();
  // Soft centre glow + sparkle
  const R = Math.min(w, h) * 0.5;
  const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, R);
  glow.addColorStop(0, 'rgba(255,255,255,0.05)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.beginPath();
  sparklePath(ctx, w / 2, h / 2, Math.min(w, h) * 0.06, 0.14);
  ctx.fill();
}
