/**
 * "Made with Glint" badge: dark glass pill + gradient sparkle glyph, ~70 % opacity, bottom-right
 * (or the first free corner when the webcam bubble sits there). Rendered once per size to a sprite.
 */
import type { Rect, Size } from '../types';
import { createCanvas, ensureSize, get2d, releaseCanvas, type Ctx2D, type Surface } from './canvas';
import { roundRectPath, sparklePath } from './shapes';
import { fontEpoch, fontString } from './text';

/** Badge height as a fraction of the output's shorter side. */
const HEIGHT = 0.036;
/** Distance from the canvas edges (× short side). */
const MARGIN = 0.026;
const OPACITY = 0.72;
const PREFIX = 'Made with ';
const BRAND = 'Glint';

interface BadgeGeom {
  w: number;
  h: number;
  /** Extra room for the soft shadow inside the sprite. */
  pad: number;
}

function measureBadge(ctx: Ctx2D, h: number): { w: number; prefixW: number } {
  const fs = 0.4 * h;
  ctx.font = fontString(500, fs);
  const prefixW = ctx.measureText(PREFIX).width;
  ctx.font = fontString(700, fs);
  const brandW = ctx.measureText(BRAND).width;
  const glyph = 0.62 * h;
  const w = 0.36 * h + glyph + 0.22 * h + prefixW + brandW + 0.42 * h;
  return { w: Math.ceil(w), prefixW };
}

function paintBadge(ctx: Ctx2D, x: number, y: number, h: number, w: number, prefixW: number): void {
  // Glass pill
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 0.3 * h;
  ctx.shadowOffsetY = 0.06 * h;
  ctx.beginPath();
  roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(16,16,22,0.52)';
  ctx.fill();
  ctx.shadowColor = 'rgba(0,0,0,0)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = Math.max(1, h * 0.03);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  roundRectPath(ctx, x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth, h / 2);
  ctx.stroke();

  // Sparkle glyph with the brand gradient (peach → coral → violet)
  const gx = x + 0.36 * h + 0.31 * h;
  const gy = y + h / 2;
  const R = 0.31 * h;
  const grad = ctx.createLinearGradient(gx - R, gy - R, gx + R, gy + R);
  grad.addColorStop(0, '#ffc48a');
  grad.addColorStop(0.5, '#ff6f91');
  grad.addColorStop(1, '#a77bff');
  ctx.fillStyle = grad;
  ctx.beginPath();
  sparklePath(ctx, gx, gy, R, 0.14);
  sparklePath(ctx, gx + R * 0.95, gy - R * 0.78, R * 0.34, 0.16);
  ctx.fill();

  // Text
  const fs = 0.4 * h;
  const tx = x + 0.36 * h + 0.62 * h + 0.22 * h;
  const baseline = y + h / 2 + fs * 0.36;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = fontString(500, fs);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText(PREFIX, tx, baseline);
  ctx.font = fontString(700, fs);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(BRAND, tx + prefixW, baseline);
}

const intersects = (a: Rect, b: Rect, pad: number): boolean =>
  a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

export class WatermarkRenderer {
  private surface: Surface | null = null;
  private h = 0;
  private epoch = -1;
  private geom: BadgeGeom = { w: 0, h: 0, pad: 0 };
  private prefixW = 0;
  private readonly box: Rect = { x: 0, y: 0, w: 0, h: 0 };

  /** Draw the badge; `avoid` is the webcam bubble rect (if any). Identity transform expected. */
  draw(ctx: Ctx2D, out: Size, avoid: Rect | null): void {
    const S = Math.min(out.w, out.h);
    const h = Math.max(12, Math.round(HEIGHT * S));
    this.ensure(h, ctx);
    const { w, pad } = this.geom;
    const m = Math.round(MARGIN * S);
    if (w + 2 * m > out.w || h + 2 * m > out.h) return;

    // Preferred corners: bottom-right, bottom-left, top-right, top-left.
    const box = this.box;
    box.w = w;
    box.h = h;
    for (let i = 0; i < 4; i++) {
      box.x = i % 2 === 0 ? out.w - m - w : m;
      box.y = i < 2 ? out.h - m - h : m;
      if (!avoid || !intersects(box, avoid, m * 0.5)) break;
    }
    ctx.globalAlpha = OPACITY;
    if (this.surface) ctx.drawImage(this.surface, box.x - pad, box.y - pad);
    else paintBadge(ctx, box.x, box.y, h, w, this.prefixW);
    ctx.globalAlpha = 1;
  }

  private ensure(h: number, fallbackCtx: Ctx2D): void {
    const ep = fontEpoch();
    if (h === this.h && ep === this.epoch && (this.surface || this.geom.w > 0)) return;
    this.h = h;
    this.epoch = ep;
    const pad = Math.ceil(h * 0.5);
    if (!this.surface) this.surface = createCanvas(4, 4);
    const sctx = get2d(this.surface);
    const mctx = sctx ?? fallbackCtx;
    const { w, prefixW } = measureBadge(mctx, h);
    this.geom = { w, h, pad };
    this.prefixW = prefixW;
    if (this.surface && sctx) {
      ensureSize(this.surface, w + 2 * pad, h + 2 * pad);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, this.surface.width, this.surface.height);
      paintBadge(sctx, pad, pad, h, w, prefixW);
    } else {
      this.surface = null;
    }
  }

  dispose(): void {
    releaseCanvas(this.surface);
    this.surface = null;
    this.h = 0;
    this.geom = { w: 0, h: 0, pad: 0 };
  }
}
