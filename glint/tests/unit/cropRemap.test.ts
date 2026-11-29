import { describe, expect, it } from 'vitest';
import { remapPointForCrop, remapZoomsForCrop, sameCrop } from '../../src/core/cropRemap';
import type { ZoomSegment } from '../../src/core/types';

const z = (focus: { x: number; y: number }): ZoomSegment => ({ id: 'z', start: 0, end: 1, scale: 2, focus, mode: 'fixed' });

describe('cropRemap', () => {
  it('keeps the same source pixel', () => {
    const crop = { x: 0.25, y: 0.2, w: 0.75, h: 0.8 };
    const p = remapPointForCrop({ x: 0.805, y: 0.314 }, null, crop);
    expect(0.25 + p.x * 0.75).toBeCloseTo(0.805, 9);
    expect(0.2 + p.y * 0.8).toBeCloseTo(0.314, 9);
    const back = remapPointForCrop(p, crop, null);
    expect(back.x).toBeCloseTo(0.805, 9);
    expect(back.y).toBeCloseTo(0.314, 9);
  });

  it('clamps points outside the new crop to its edge', () => {
    expect(remapPointForCrop({ x: 0.1, y: 0.95 }, null, { x: 0.5, y: 0, w: 0.5, h: 0.5 })).toEqual({ x: 0, y: 1 });
  });

  it('returns the same objects when nothing changes', () => {
    const zooms = [z({ x: 0.3, y: 0.3 })];
    expect(remapZoomsForCrop(zooms, null, null)).toBe(zooms);
    expect(remapZoomsForCrop(zooms, null, { x: 0, y: 0, w: 1, h: 1 })).toBe(zooms);
    expect(sameCrop(null, { x: 0, y: 0, w: 1, h: 1 })).toBe(true);
    const list: ZoomSegment[] = [];
    expect(remapZoomsForCrop(list, null, { x: 0.1, y: 0.1, w: 0.5, h: 0.5 })).toBe(list);
  });

  it('remaps focus and track keys, keeping other fields', () => {
    const src: ZoomSegment = { ...z({ x: 0.5, y: 0.5 }), mode: 'follow', track: [{ t: 0.2, x: 0.5, y: 0.5 }], auto: true };
    const [out] = remapZoomsForCrop([src], { x: 0, y: 0, w: 0.5, h: 0.5 }, null);
    expect(out).toMatchObject({ id: 'z', mode: 'follow', auto: true, focus: { x: 0.25, y: 0.25 } });
    expect(out.track).toEqual([{ t: 0.2, x: 0.25, y: 0.25 }]);
  });
});
