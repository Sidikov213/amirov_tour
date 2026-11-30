/**
 * Webcam bubble: soft shadow (cached sprite) → cover-fit, optionally mirrored webcam frame clipped
 * to a circle / rounded square / square → inner border.
 */
import type { FrameImage, Rect, Size, WebcamShape, WebcamStyle } from '../types';
import type { Ctx2D } from './canvas';
import { bubbleShadowLayers, ShadowSprite, spriteScaleFor } from './shadow';
import { smoothRectPath } from './shapes';

const NEUTRAL_TINT = { r: 0, g: 0, b: 0, a: 1 };

/** Corner radius of the bubble for a shape, relative to its side D. */
export function bubbleRadius(shape: WebcamShape, D: number): number {
  return shape === 'rounded' ? 0.24 * D : shape === 'square' ? 0.045 * D : D / 2;
}

function bubblePath(ctx: Ctx2D, shape: WebcamShape, x: number, y: number, w: number, h: number): void {
  if (shape === 'circle' || (shape !== 'rounded' && shape !== 'square')) {
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(0, w / 2), Math.max(0, h / 2), 0, 0, Math.PI * 2);
  } else {
    smoothRectPath(ctx, x, y, w, h, bubbleRadius(shape, Math.min(w, h)));
  }
}

const SHAPE_CODE: Record<WebcamShape, number> = { circle: 0, rounded: 1, square: 2 };

export class WebcamRenderer {
  private readonly shadow = new ShadowSprite();
  private readonly sig: number[] = [0, 0, 0, 0];

  /**
   * Draw the bubble at `rect` (output px, identity transform). `baseSize` is the unshrunk side, used
   * so the shadow sprite is not rebuilt while the bubble animates its shrink. `S` = output short side.
   */
  draw(
    ctx: Ctx2D,
    style: WebcamStyle,
    rect: Rect,
    baseSize: number,
    S: number,
    src: FrameImage | null | undefined,
    srcSize: Size | undefined,
    quality: 'preview' | 'export',
  ): void {
    const { x, y, w, h } = rect;
    if (!(w > 0 && h > 0)) return;
    const shape: WebcamShape = style.shape in SHAPE_CODE ? style.shape : 'circle';
    const q = baseSize > 0 ? w / baseSize : 1;

    // 1. Shadow
    const k = Number.isFinite(style.shadow) ? Math.max(0, Math.min(1, style.shadow)) : 0;
    if (k > 0.001 && baseSize > 0) {
      const sig = this.sig;
      sig[0] = baseSize;
      sig[1] = SHAPE_CODE[shape];
      sig[2] = k;
      sig[3] = quality === 'export' ? 1 : 0;
      if (!this.shadow.isCurrent(sig, 4)) {
        const layers = bubbleShadowLayers(baseSize, k);
        this.shadow.rebuild(
          sig,
          4,
          { w: baseSize, h: baseSize, radius: bubbleRadius(shape, baseSize), circle: shape === 'circle' },
          layers,
          NEUTRAL_TINT,
          false,
          spriteScaleFor(layers, quality),
        );
      }
      this.shadow.drawScaled(ctx, x, y, w, h);
    }

    // 2. Frame (clipped)
    ctx.save();
    ctx.beginPath();
    bubblePath(ctx, shape, x, y, w, h);
    ctx.clip();
    if (!drawCover(ctx, src, srcSize, x, y, w, h, style.mirror)) drawEmptyBubble(ctx, x, y, w, h);
    ctx.restore();

    // 3. Border, inside the edge so it never grows the bubble.
    const bw = (Number.isFinite(style.borderWidth) ? Math.max(0, style.borderWidth) : 0) * S * q;
    if (bw > 0.25) {
      const b = Math.min(bw, w / 4);
      ctx.beginPath();
      bubblePath(ctx, shape, x + b / 2, y + b / 2, w - b, h - b);
      ctx.lineWidth = b;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeStyle = style.borderColor;
      ctx.stroke();
    }
  }

  dispose(): void {
    this.shadow.dispose();
  }
}

/**
 * Cover-fit the webcam frame into the square: keep the full height of a landscape frame (faces are
 * usually centred), crop portrait frames slightly above centre (faces sit in the upper half).
 * Returns false when there is nothing drawable.
 */
function drawCover(
  ctx: Ctx2D,
  src: FrameImage | null | undefined,
  size: Size | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  mirror: boolean,
): boolean {
  if (!src || !size || !(size.w > 0 && size.h > 0)) return false;
  const destAspect = w / h;
  let sw = size.w;
  let sh = size.h;
  if (sw / sh > destAspect) sw = sh * destAspect;
  else sh = sw / destAspect;
  const sx = (size.w - sw) / 2;
  const sy = (size.h - sh) * 0.42;
  try {
    if (mirror) {
      ctx.setTransform(-1, 0, 0, 1, 2 * x + w, 0);
      ctx.drawImage(src, sx, sy, sw, sh, x, y, w, h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      ctx.drawImage(src, sx, sy, sw, sh, x, y, w, h);
    }
    return true;
  } catch {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return false; // closed VideoFrame / detached bitmap
  }
}

/** Neutral bubble shown while the webcam frame is not available yet: flat graphite, a faint lens ring. */
function drawEmptyBubble(ctx: Ctx2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = '#202023';
  ctx.fillRect(x, y, w, h);
  const r = Math.min(w, h) * 0.1;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = Math.max(1, r * 0.18);
  ctx.beginPath();
  ctx.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2);
  ctx.stroke();
}
