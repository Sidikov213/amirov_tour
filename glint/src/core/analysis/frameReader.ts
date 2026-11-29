/**
 * OWNER: agent "analysis".
 * Turns decoded mediabunny VideoSamples into small luminance frames for motion analysis.
 *
 * Fast path: VideoFrame.copyTo of just the analyzed region, then a box-filter of its luma plane
 * (luma.ts). Works for every YUV/RGB WebCodecs format, on the CPU, with no canvas involved.
 * Fallback (unknown pixel format, rotated/flipped video, copyTo refused): draw on a canvas with manual
 * mip-mapping (strong bilinear downscales alias: they skip pixels) and read the RGBA pixels back.
 *
 * One reader serves one job (fixed output size and crop) and reuses all of its buffers.
 */
import type { CropRectangle, VideoSample } from 'mediabunny';
import type { Rect, Size } from '../types';
import { alignedCropRect, downscaleLuma, lumaPlaneOf, subsamplingOf } from './luma';
import { toGrayInto } from './motion';

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type Any2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Display-pixel crop for drawing (undefined = whole frame). */
export function toCropRectangle(crop: Rect | null, dw: number, dh: number): CropRectangle | undefined {
  if (!crop) return undefined;
  const r = alignedCropRect(crop, dw, dh);
  if (r.x === 0 && r.y === 0 && r.w >= dw && r.h >= dh) return undefined;
  return { left: r.x, top: r.y, width: r.w, height: r.h };
}

/**
 * Analysis frame size: `width` px wide (never wider than the source region), height from the region's
 * display aspect ratio.
 */
export function analysisSize(width: number, displayW: number, displayH: number, crop: CropRectangle | undefined): Size {
  const sw = crop ? crop.width : displayW;
  const sh = crop ? crop.height : displayH;
  const w = Math.max(1, Math.min(Math.round(width), sw));
  return { w, h: Math.max(1, Math.min(sh, Math.round((sh * w) / sw))) };
}

export class FrameReader {
  readonly size: Size;
  private readonly crop: Rect | null;
  private readonly cropRect: CropRectangle | undefined;
  /** Bytes copied out of the decoder's frame (grown on demand, reused). */
  private copyBuffer = new Uint8Array(0);
  /** Set once copyTo failed: the rest of the video goes through the canvas. */
  private copyBroken = false;
  private canvas: AnyCanvas | null = null;
  private ctx: Any2D | null = null;
  /** How many frames used each path (diagnostics). */
  readonly stats = { copy: 0, canvas: 0 };

  /** `canvasOnly` skips the copy path (diagnostics and tests of the fallback). */
  constructor(size: Size, crop: Rect | null, cropRect: CropRectangle | undefined, canvasOnly = false) {
    this.size = size;
    this.crop = crop;
    this.cropRect = cropRect;
    this.copyBroken = canvasOnly;
  }

  /** Write the sample's luminance (size.w × size.h, full range) into `out`. False when it can't be read. */
  async read(sample: VideoSample, out: Uint8Array): Promise<boolean> {
    if (!this.copyBroken && sample.rotation === 0 && !sample.flip) {
      try {
        if (await this.readByCopy(sample, out)) {
          this.stats.copy++;
          return true;
        }
      } catch (e) {
        // E.g. a GPU-backed frame the browser can't copy: fall back for the rest of this video.
        this.copyBroken = true;
        console.info('[glint] auto-zoom: VideoFrame.copyTo unavailable, using canvas readback.', e);
      }
    }
    if (this.readByCanvas(sample, out)) {
      this.stats.canvas++;
      return true;
    }
    return false;
  }

  private async readByCopy(sample: VideoSample, out: Uint8Array): Promise<boolean> {
    const format = sample.format;
    const plane = lumaPlaneOf(format);
    if (!plane || !format) return false;
    const vis = sample.visibleRect;
    // The crop is normalized in display space; without rotation that is the visible rect scaled.
    const [ax, ay] = subsamplingOf(format);
    const r = alignedCropRect(this.crop, vis.width, vis.height, ax, ay);
    const { w, h } = this.size;
    if (r.w < w || r.h < h) return false;
    const rect = { x: vis.left + r.x, y: vis.top + r.y, width: r.w, height: r.h };
    const bytes = sample.allocationSize({ rect });
    if (this.copyBuffer.length < bytes) this.copyBuffer = new Uint8Array(bytes);
    const layout = await sample.copyTo(this.copyBuffer, { rect });
    const p0 = layout[0];
    if (!p0) return false;
    return downscaleLuma(
      {
        kind: plane.kind,
        data: this.copyBuffer,
        offset: p0.offset,
        stride: p0.stride,
        width: r.w,
        height: r.h,
        bitDepth: plane.bitDepth,
        fullRange: sample.colorSpace.fullRange === true,
      },
      out,
      w,
      h,
    );
  }

  private context(w: number, h: number): Any2D | null {
    if (this.canvas && this.canvas.width === w && this.canvas.height === h) return this.ctx;
    if (!this.canvas) {
      if (typeof OffscreenCanvas !== 'undefined') this.canvas = new OffscreenCanvas(w, h);
      else if (typeof document !== 'undefined') this.canvas = document.createElement('canvas');
      else return null;
      this.ctx = (this.canvas as OffscreenCanvas).getContext('2d') as Any2D | null;
    }
    this.canvas.width = w;
    this.canvas.height = h;
    return this.ctx;
  }

  private readByCanvas(sample: VideoSample, out: Uint8Array): boolean {
    const { w, h } = this.size;
    // Source region size in display (square-pixel, rotated) space.
    const rotated = sample.rotation % 180 !== 0;
    const sw = this.cropRect ? this.cropRect.width : rotated ? sample.squarePixelHeight : sample.squarePixelWidth;
    const sh = this.cropRect ? this.cropRect.height : rotated ? sample.squarePixelWidth : sample.squarePixelHeight;
    // Draw at w·2^k first and halve k times, so every step is a ≤2× bilinear downscale (no skipped pixels).
    const levels = 2 * w < sw && 2 * h < sh ? Math.floor(Math.log2(Math.min(sw / w, sh / h))) : 0;
    const ctx = this.context(w << levels, h << levels);
    if (!ctx) return false;
    ctx.globalCompositeOperation = 'copy';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    sample.drawWithFit(ctx, { fit: 'fill', crop: this.cropRect });
    for (let i = levels; i > 0; i--) {
      ctx.drawImage(ctx.canvas, 0, 0, w << i, h << i, 0, 0, w << (i - 1), h << (i - 1));
    }
    ctx.globalCompositeOperation = 'source-over';
    const pixels = ctx.getImageData(0, 0, w, h).data;
    toGrayInto(pixels, w, h, 0, null, out);
    return true;
  }
}
