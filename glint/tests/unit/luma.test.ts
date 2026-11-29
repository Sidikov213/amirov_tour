import { describe, expect, it } from 'vitest';
import { alignedCropRect, downscaleLuma, lumaPlaneOf, subsamplingOf, type PlaneSource } from '../../src/core/analysis/luma';

function plane8(w: number, h: number, fill: (x: number, y: number) => number, stride = w, offset = 0, fullRange = true): PlaneSource {
  const data = new Uint8Array(offset + stride * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[offset + y * stride + x] = fill(x, y);
  return { kind: 'y8', data, offset, stride, width: w, height: h, fullRange };
}

describe('downscaleLuma', () => {
  it('averages exact blocks (1920×1080 → 160×90)', () => {
    // Left half white, right half black: every output column is a pure block.
    const src = plane8(1920, 1080, (x) => (x < 960 ? 255 : 0));
    const out = new Uint8Array(160 * 90);
    expect(downscaleLuma(src, out, 160, 90)).toBe(true);
    expect(out[0]).toBe(255);
    expect(out[79]).toBe(255);
    expect(out[80]).toBe(0);
    expect(out[89 * 160 + 159]).toBe(0);
  });

  it('keeps sub-pixel features as a partial value instead of skipping them', () => {
    // A 2 px wide vertical bright line inside a 12×12 block → 2/12 of its contrast.
    const src = plane8(120, 60, (x) => (x === 30 || x === 31 ? 252 : 0));
    const out = new Uint8Array(10 * 5);
    downscaleLuma(src, out, 10, 5);
    expect(out[2]).toBe(42); // 252 · 2/12
    expect(out[1]).toBe(0);
    expect(out[3]).toBe(0);
  });

  it('handles sizes that are not multiples of the output (uniform stays uniform)', () => {
    const src = plane8(101, 53, () => 200);
    const out = new Uint8Array(30 * 17);
    expect(downscaleLuma(src, out, 30, 17)).toBe(true);
    expect(out.every((v) => v === 200)).toBe(true);
  });

  it('respects offset and stride (padding bytes are ignored)', () => {
    const src = plane8(16, 8, () => 100, 24, 7);
    // Poison the padding.
    for (let y = 0; y < 8; y++) for (let x = 16; x < 24; x++) src.data[7 + y * 24 + x] = 255;
    const out = new Uint8Array(4 * 2);
    downscaleLuma(src, out, 4, 2);
    expect([...out]).toEqual(new Array(8).fill(100));
  });

  it('stretches limited-range luma to full range', () => {
    const out = new Uint8Array(1);
    downscaleLuma(plane8(4, 4, () => 16, 4, 0, false), out, 1, 1);
    expect(out[0]).toBe(0);
    downscaleLuma(plane8(4, 4, () => 235, 4, 0, false), out, 1, 1);
    expect(out[0]).toBe(255);
    downscaleLuma(plane8(4, 4, () => 126, 4, 0, false), out, 1, 1);
    expect(out[0]).toBe(128); // (126 − 16) · 255/219 ≈ 128.1
    downscaleLuma(plane8(4, 4, () => 255, 4, 0, false), out, 1, 1);
    expect(out[0]).toBe(255); // super-white clamps
  });

  it('reads 10-bit little-endian samples', () => {
    const w = 8;
    const h = 4;
    const words = new Uint16Array(w * h).fill(940); // limited-range 10-bit white
    const src: PlaneSource = { kind: 'y16', data: new Uint8Array(words.buffer), offset: 0, stride: w * 2, width: w, height: h, bitDepth: 10, fullRange: false };
    const out = new Uint8Array(2 * 2);
    expect(downscaleLuma(src, out, 2, 2)).toBe(true);
    expect([...out]).toEqual([255, 255, 255, 255]);
    words.fill(64);
    downscaleLuma(src, out, 2, 2);
    expect([...out]).toEqual([0, 0, 0, 0]);
    words.fill(1023);
    downscaleLuma({ ...src, fullRange: true }, out, 2, 2);
    expect(out[0]).toBe(255);
  });

  it('computes Rec.601 luma for RGBA and BGRA', () => {
    const px = (bytes: number[]): Uint8Array => {
      const d = new Uint8Array(4 * 4 * 4);
      for (let i = 0; i < 16; i++) d.set(bytes, i * 4);
      return d;
    };
    const out = new Uint8Array(1);
    downscaleLuma({ kind: 'rgba', data: px([255, 0, 0, 255]), offset: 0, stride: 16, width: 4, height: 4 }, out, 1, 1);
    expect(out[0]).toBe(77);
    downscaleLuma({ kind: 'bgra', data: px([0, 0, 255, 255]), offset: 0, stride: 16, width: 4, height: 4 }, out, 1, 1);
    expect(out[0]).toBe(77);
    downscaleLuma({ kind: 'rgba', data: px([255, 255, 255, 255]), offset: 0, stride: 16, width: 4, height: 4 }, out, 1, 1);
    expect(out[0]).toBe(255);
  });

  it('rejects inconsistent inputs without writing', () => {
    const out = new Uint8Array(4).fill(7);
    const src = plane8(4, 4, () => 1);
    expect(downscaleLuma(src, out, 8, 2)).toBe(false); // upscale
    expect(downscaleLuma(src, out, 0, 2)).toBe(false);
    expect(downscaleLuma(src, new Uint8Array(1), 2, 2)).toBe(false); // output too small
    expect(downscaleLuma({ ...src, stride: 2 }, out, 2, 2)).toBe(false);
    expect(downscaleLuma({ ...src, height: 10 }, out, 2, 2)).toBe(false); // reads past the buffer
    expect(downscaleLuma({ ...src, width: Number.NaN }, out, 2, 2)).toBe(false);
    expect([...out]).toEqual([7, 7, 7, 7]);
  });
});

describe('format helpers', () => {
  it('knows where luma lives', () => {
    expect(lumaPlaneOf('I420')).toEqual({ kind: 'y8', bitDepth: 8 });
    expect(lumaPlaneOf('NV12')).toEqual({ kind: 'y8', bitDepth: 8 });
    expect(lumaPlaneOf('I420P10')).toEqual({ kind: 'y16', bitDepth: 10 });
    expect(lumaPlaneOf('I444AP12')).toEqual({ kind: 'y16', bitDepth: 12 });
    expect(lumaPlaneOf('BGRX')).toEqual({ kind: 'bgra', bitDepth: 8 });
    expect(lumaPlaneOf(null)).toBeNull();
    expect(lumaPlaneOf('XYZ')).toBeNull();
  });

  it('reports chroma subsampling', () => {
    expect(subsamplingOf('I420')).toEqual([2, 2]);
    expect(subsamplingOf('NV12')).toEqual([2, 2]);
    expect(subsamplingOf('I422P10')).toEqual([2, 1]);
    expect(subsamplingOf('I444')).toEqual([1, 1]);
    expect(subsamplingOf('RGBA')).toEqual([1, 1]);
  });

  it('aligns crop rectangles outwards and never returns an empty one', () => {
    expect(alignedCropRect(null, 1920, 1080)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    expect(alignedCropRect({ x: 0.5, y: 0, w: 0.5, h: 1 }, 1920, 1080, 2, 2)).toEqual({ x: 960, y: 0, w: 960, h: 1080 });
    // 0.1 · 1001 = 100.1 → 100; 0.6 · 1001 = 600.6 → 601 → 602 (even)
    const r = alignedCropRect({ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, 1001, 1001, 2, 2);
    expect(r.x % 2).toBe(0);
    expect((r.x + r.w) % 2).toBe(0);
    expect(r.x).toBeLessThanOrEqual(100);
    expect(r.x + r.w).toBeGreaterThanOrEqual(601);
    expect(alignedCropRect({ x: 0.5, y: 0.5, w: 0, h: 0 }, 100, 100)).toEqual({ x: 0, y: 0, w: 100, h: 100 });
    expect(alignedCropRect({ x: Number.NaN, y: 0, w: 1, h: 1 }, 100, 100)).toEqual({ x: 0, y: 0, w: 100, h: 100 });
    // Clamped to the image.
    expect(alignedCropRect({ x: -1, y: -1, w: 5, h: 5 }, 64, 48)).toEqual({ x: 0, y: 0, w: 64, h: 48 });
  });
});
