/**
 * "Made with Glint" label: a small, quiet tag in the bottom-right corner (or the first free corner
 * when the webcam bubble sits there) — the Glint mark (viewfinder brackets around a REC dot) and
 * the words in the mono data face, on a flat, slightly translucent plate with a hairline edge.
 * No gradient, no glow, no drop shadow.
 *
 * The plate follows the backdrop: light (paper) on light backgrounds, graphite on dark ones, so it
 * reads as part of the frame rather than a sticker. The plate keeps the words legible when a zoom
 * slides the recording under the label. Rendered once per (size, tone, font epoch) to a sprite.
 */
import type { Rect, Size } from '../types';
import { createCanvas, ensureSize, get2d, releaseCanvas, supportsLetterSpacing, type Ctx2D, type Surface } from './canvas';
import { roundRectPath } from './shapes';
import { fontEpoch, monoFontString } from './text';

/** Label height as a fraction of the output's shorter side. */
const HEIGHT = 0.034;
/** Distance from the canvas edges (× short side). */
const MARGIN = 0.024;
const PREFIX = 'Made with ';
const BRAND = 'Glint';
/** Backdrop luminance (WCAG, 0..1) above which the label switches to its light plate. */
export const WATERMARK_LIGHT_THRESHOLD = 0.3;

export type WatermarkTone = 'light' | 'dark';

interface Palette {
  plate: string;
  edge: string;
  prefix: string;
  brand: string;
  mark: string;
}

const PALETTES: Record<WatermarkTone, Palette> = {
  // On light backdrops: paper plate, ink text (the landing's light scope).
  light: {
    plate: 'rgba(250,250,248,0.72)',
    edge: 'rgba(17,17,17,0.10)',
    prefix: 'rgba(17,17,17,0.58)',
    brand: 'rgba(17,17,17,0.9)',
    mark: 'rgba(17,17,17,0.82)',
  },
  // On dark backdrops: graphite plate, light text (the app's dark scope).
  dark: {
    plate: 'rgba(20,20,22,0.58)',
    edge: 'rgba(255,255,255,0.09)',
    prefix: 'rgba(236,236,238,0.62)',
    brand: 'rgba(236,236,238,0.94)',
    mark: 'rgba(236,236,238,0.86)',
  },
};

/** The REC red of the brand mark. */
const REC = '#e5322d';

/** Tone for a backdrop luminance. */
export function watermarkTone(lum: number): WatermarkTone {
  return Number.isFinite(lum) && lum > WATERMARK_LIGHT_THRESHOLD ? 'light' : 'dark';
}

interface Metrics {
  w: number;
  fs: number;
  padX: number;
  markSize: number;
  gap: number;
  prefixW: number;
  tracking: number;
}

function setTracking(ctx: Ctx2D, px: number): void {
  if (supportsLetterSpacing(ctx)) (ctx as { letterSpacing: string }).letterSpacing = `${px.toFixed(2)}px`;
}

function measureLabel(ctx: Ctx2D, h: number): Metrics {
  const fs = 0.38 * h;
  const padX = 0.34 * h;
  const markSize = 0.42 * h;
  const gap = 0.26 * h;
  const tracking = 0.01 * fs;
  ctx.font = monoFontString(500, fs);
  setTracking(ctx, tracking);
  const prefixW = ctx.measureText(PREFIX).width;
  const brandW = ctx.measureText(BRAND).width;
  setTracking(ctx, 0);
  const w = Math.ceil(padX + markSize + gap + prefixW + brandW + padX);
  return { w, fs, padX, markSize, gap, prefixW, tracking };
}

/** The Glint mark: four corner brackets framing a solid REC dot, in a square of side `s` at (x, y). */
function paintMark(ctx: Ctx2D, x: number, y: number, s: number, color: string): void {
  const lw = Math.max(1, s * 0.09);
  const arm = s * 0.3;
  const i = lw / 2;
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  // top-left
  ctx.moveTo(x + i, y + arm);
  ctx.lineTo(x + i, y + i);
  ctx.lineTo(x + arm, y + i);
  // top-right
  ctx.moveTo(x + s - arm, y + i);
  ctx.lineTo(x + s - i, y + i);
  ctx.lineTo(x + s - i, y + arm);
  // bottom-right
  ctx.moveTo(x + s - i, y + s - arm);
  ctx.lineTo(x + s - i, y + s - i);
  ctx.lineTo(x + s - arm, y + s - i);
  // bottom-left
  ctx.moveTo(x + arm, y + s - i);
  ctx.lineTo(x + i, y + s - i);
  ctx.lineTo(x + i, y + s - arm);
  ctx.stroke();
  ctx.fillStyle = REC;
  ctx.beginPath();
  ctx.arc(x + s / 2, y + s / 2, s * 0.17, 0, Math.PI * 2);
  ctx.fill();
}

function paintLabel(ctx: Ctx2D, x: number, y: number, h: number, m: Metrics, tone: WatermarkTone): void {
  const pal = PALETTES[tone];
  const r = 0.18 * h;
  ctx.beginPath();
  roundRectPath(ctx, x, y, m.w, h, r);
  ctx.fillStyle = pal.plate;
  ctx.fill();
  const hair = Math.max(1, Math.round(h * 0.03));
  ctx.lineWidth = hair;
  ctx.strokeStyle = pal.edge;
  ctx.beginPath();
  roundRectPath(ctx, x + hair / 2, y + hair / 2, m.w - hair, h - hair, Math.max(0, r - hair / 2));
  ctx.stroke();

  paintMark(ctx, x + m.padX, y + (h - m.markSize) / 2, m.markSize, pal.mark);

  const tx = x + m.padX + m.markSize + m.gap;
  // Optically centre the x-height/cap mix of the mono face.
  const baseline = y + h / 2 + m.fs * 0.35;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = monoFontString(500, m.fs);
  setTracking(ctx, m.tracking);
  ctx.fillStyle = pal.prefix;
  ctx.fillText(PREFIX, tx, baseline);
  ctx.fillStyle = pal.brand;
  ctx.fillText(BRAND, tx + m.prefixW, baseline);
  setTracking(ctx, 0);
}

const intersects = (a: Rect, b: Rect, pad: number): boolean =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

export class WatermarkRenderer {
  private surface: Surface | null = null;
  private h = 0;
  private epoch = -1;
  private tone: WatermarkTone = 'dark';
  private metrics: Metrics | null = null;
  /** Room around the plate inside the sprite (hairline anti-aliasing). */
  private pad = 2;
  private readonly box: Rect = { x: 0, y: 0, w: 0, h: 0 };

  /**
   * Draw the label; `avoid` is the webcam bubble rect (if any); `luminanceAt` reports the backdrop
   * luminance under a rect (picks the light or dark plate). Identity transform expected.
   */
  draw(ctx: Ctx2D, out: Size, avoid: Rect | null, luminanceAt?: (r: Rect) => number): void {
    const box = this.place(ctx, out, avoid);
    if (!box) return;
    const tone = watermarkTone(luminanceAt ? luminanceAt(box) : 0);
    this.ensure(box.h, tone, ctx);
    const m = this.metrics;
    if (!m) return;
    if (this.surface) ctx.drawImage(this.surface, box.x - this.pad, box.y - this.pad);
    else paintLabel(ctx, box.x, box.y, box.h, m, tone);
  }

  /** Where the label goes for this output (null when it does not fit). The rect is reused: copy it. */
  place(ctx: Ctx2D, out: Size, avoid: Rect | null): Rect | null {
    const S = Math.min(out.w, out.h);
    const h = Math.max(12, Math.round(HEIGHT * S));
    this.ensure(h, this.tone, ctx);
    const m = this.metrics;
    if (!m) return null;
    const w = m.w;
    const margin = Math.round(MARGIN * S);
    if (w + 2 * margin > out.w || h + 2 * margin > out.h) return null;
    // Preferred corners: bottom-right, bottom-left, top-right, top-left.
    const box = this.box;
    box.w = w;
    box.h = h;
    for (let i = 0; i < 4; i++) {
      box.x = i % 2 === 0 ? out.w - margin - w : margin;
      box.y = i < 2 ? out.h - margin - h : margin;
      if (!avoid || !intersects(box, avoid, margin * 0.5)) break;
    }
    return box;
  }

  private ensure(h: number, tone: WatermarkTone, fallbackCtx: Ctx2D): void {
    const ep = fontEpoch();
    if (h === this.h && ep === this.epoch && tone === this.tone && this.metrics) return;
    const sizeChanged = h !== this.h || ep !== this.epoch || !this.metrics;
    this.h = h;
    this.epoch = ep;
    this.tone = tone;
    if (!this.surface) this.surface = createCanvas(4, 4);
    const sctx = get2d(this.surface);
    if (sizeChanged) this.metrics = measureLabel(sctx ?? fallbackCtx, h);
    const m = this.metrics!;
    const pad = this.pad;
    if (this.surface && sctx) {
      ensureSize(this.surface, m.w + 2 * pad, h + 2 * pad);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, this.surface.width, this.surface.height);
      paintLabel(sctx, pad, pad, h, m, tone);
    } else {
      this.surface = null;
    }
  }

  dispose(): void {
    releaseCanvas(this.surface);
    this.surface = null;
    this.h = 0;
    this.metrics = null;
  }
}
