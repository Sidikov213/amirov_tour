import { describe, expect, it } from 'vitest';
import type { Clip, TextOverlay, ZoomSegment, ActiveOverlay } from '../../src/core/types';
import {
  DEFAULT_ZOOM_LENGTH,
  DEFAULT_ZOOM_SCALE,
  LAST_FRAME_GUARD,
  MAX_SPEED,
  MIN_CLIP_DURATION,
  MIN_SPEED,
  MIN_ZOOM_DURATION,
  OVERLAY_FADE,
  activeOverlays,
  activeOverlaysInto,
  clipIndexAtOutput,
  clipOutputDuration,
  clipOutputStarts,
  createOverlayAt,
  createZoomAt,
  isZoomVisible,
  keptRangeAt,
  keptSourceRanges,
  formatTime,
  getOutputDuration,
  normalizeClips,
  normalizeOverlays,
  normalizeZooms,
  outputToSource,
  outputToSourceTime,
  removeClip,
  removeOutputRange,
  setClipMuted,
  setClipSpeed,
  sourceRangeToOutputRanges,
  sourceToOutput,
  splitAt,
  trimClip,
  updateZoom,
  zoomAt,
} from '../../src/core/timeline';

const clip = (id: string, sourceStart: number, sourceEnd: number, speed = 1): Clip => ({ id, sourceStart, sourceEnd, speed });
const zoom = (id: string, start: number, end: number, extra: Partial<ZoomSegment> = {}): ZoomSegment => ({
  id,
  start,
  end,
  scale: 2,
  focus: { x: 0.5, y: 0.5 },
  mode: 'fixed',
  ...extra,
});
const overlay = (id: string, start: number, end: number): TextOverlay => ({
  id,
  start,
  end,
  text: id,
  style: 'pill',
  position: { x: 0.5, y: 0.8 },
  size: 0.05,
  color: '#fff',
  background: '#000',
});

/** Invariants every clip list must satisfy after any operation. */
function expectValidClips(clips: Clip[], sourceDuration = Infinity): void {
  expect(clips.length).toBeGreaterThan(0);
  const ids = new Set<string>();
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    expect(c.sourceEnd).toBeGreaterThan(c.sourceStart);
    expect(c.sourceStart).toBeGreaterThanOrEqual(0);
    expect(c.sourceEnd).toBeLessThanOrEqual(sourceDuration);
    expect(c.speed).toBeGreaterThanOrEqual(MIN_SPEED);
    expect(c.speed).toBeLessThanOrEqual(MAX_SPEED);
    if (i > 0) expect(c.sourceStart).toBeGreaterThanOrEqual(clips[i - 1].sourceEnd - 1e-9);
    expect(ids.has(c.id)).toBe(false);
    ids.add(c.id);
  }
}

// Output layout used by many tests:
//   a: src [0,4)  x1 → out [0,4)
//   b: src [6,10) x2 → out [4,6)
//   c: src [12,15) x0.5 → out [6,12)
const three = (): Clip[] => [clip('a', 0, 4), clip('b', 6, 10, 2), clip('c', 12, 15, 0.5)];

describe('durations', () => {
  it('computes clip and total output durations', () => {
    expect(clipOutputDuration(clip('x', 0, 10, 2))).toBe(5);
    expect(clipOutputDuration(clip('x', 0, 10, 0.5))).toBe(20);
    expect(getOutputDuration(three())).toBe(12);
    expect(getOutputDuration([])).toBe(0);
    expect(clipOutputStarts(three())).toEqual([0, 4, 6]);
    expect(clipOutputStarts([])).toEqual([]);
  });

  it('treats invalid speeds / lengths defensively', () => {
    expect(clipOutputDuration(clip('x', 0, 10, NaN))).toBe(10);
    expect(clipOutputDuration(clip('x', 0, 10, 0))).toBe(10);
    expect(clipOutputDuration(clip('x', 0, 10, 100))).toBe(10 / MAX_SPEED);
    expect(clipOutputDuration(clip('x', 5, 3))).toBe(0);
  });
});

describe('outputToSource', () => {
  it('returns null for no clips', () => {
    expect(outputToSource([], 1)).toBeNull();
    expect(Number.isNaN(outputToSourceTime([], 1))).toBe(true);
    expect(clipIndexAtOutput([], 1)).toBe(-1);
  });

  it('maps through cuts and speed changes', () => {
    const clips = three();
    expect(outputToSource(clips, 2)?.sourceTime).toBe(2);
    const b = outputToSource(clips, 5)!;
    expect(b.clipIndex).toBe(1);
    expect(b.clip.id).toBe('b');
    expect(b.clipOutputStart).toBe(4);
    expect(b.sourceTime).toBe(8); // 6 + (5-4)*2
    expect(outputToSource(clips, 8)?.sourceTime).toBe(13); // 12 + (8-6)*0.5
  });

  it('assigns exact boundaries to the later clip', () => {
    const clips = three();
    expect(outputToSource(clips, 4)?.clipIndex).toBe(1);
    expect(outputToSource(clips, 4)?.sourceTime).toBe(6);
    expect(outputToSource(clips, 6)?.clip.id).toBe('c');
    expect(clipIndexAtOutput(clips, 4)).toBe(1);
    expect(clipIndexAtOutput(clips, 3.999)).toBe(0);
  });

  it('clamps outside the timeline', () => {
    const clips = three();
    expect(outputToSource(clips, -5)).toMatchObject({ clipIndex: 0, sourceTime: 0, clipOutputStart: 0 });
    expect(outputToSource(clips, 12)).toMatchObject({ clipIndex: 2, sourceTime: 15 - LAST_FRAME_GUARD });
    expect(outputToSource(clips, 1e9)?.sourceTime).toBe(15 - LAST_FRAME_GUARD);
    expect(outputToSource(clips, Infinity)?.sourceTime).toBe(15 - LAST_FRAME_GUARD);
    expect(outputToSource(clips, NaN)?.sourceTime).toBe(0);
  });

  it('absorbs float drift at boundaries (0.1 + 0.2 style)', () => {
    // Boundary lands at 0.30000000000000004 in output time.
    const clips = [clip('a', 0, 0.1 + 0.2), clip('b', 5, 6)];
    const pos = outputToSource(clips, 0.3)!;
    expect(pos.clip.id).toBe('b');
    expect(pos.sourceTime).toBe(5);
  });

  it('is monotonic and agrees with outputToSourceTime everywhere', () => {
    const clips = three();
    let prev = -Infinity;
    for (let t = -0.5; t <= 12.5; t += 0.01) {
      const pos = outputToSource(clips, t)!;
      expect(outputToSourceTime(clips, t)).toBe(pos.sourceTime);
      expect(pos.sourceTime).toBeGreaterThanOrEqual(prev);
      expect(pos.sourceTime).toBeGreaterThanOrEqual(pos.clip.sourceStart);
      expect(pos.sourceTime).toBeLessThan(pos.clip.sourceEnd);
      prev = pos.sourceTime;
    }
  });
});

describe('sourceToOutput', () => {
  it('round-trips with outputToSource', () => {
    const clips = three();
    for (const t of [0, 1.5, 3.9, 4, 4.5, 5.99, 6, 9, 11.5]) {
      const src = outputToSource(clips, t)!.sourceTime;
      expect(sourceToOutput(clips, src)).toBeCloseTo(t, 9);
    }
  });

  it('returns null for cut-out source time and maps clip ends', () => {
    const clips = three();
    expect(sourceToOutput(clips, 5)).toBeNull();
    expect(sourceToOutput(clips, 11)).toBeNull();
    expect(sourceToOutput(clips, 20)).toBeNull();
    expect(sourceToOutput(clips, NaN)).toBeNull();
    expect(sourceToOutput(clips, 4)).toBe(4); // exclusive end still maps to the clip's output end
    expect(sourceToOutput(clips, 15)).toBe(12);
  });
});

describe('sourceRangeToOutputRanges', () => {
  it('merges pieces that touch in output time', () => {
    // a ends at out 4, b starts at out 4 → the zoom [2,8) becomes one output range [2,5)
    expect(sourceRangeToOutputRanges(three(), 2, 8)).toEqual([{ start: 2, end: 5 }]);
  });

  it('handles ranges fully cut out and reversed args', () => {
    expect(sourceRangeToOutputRanges(three(), 4.2, 5.8)).toEqual([]);
    expect(sourceRangeToOutputRanges(three(), 13, 12)).toEqual([{ start: 6, end: 8 }]);
  });

  it('stays one range across cuts (output is contiguous by construction)', () => {
    const clips = [clip('a', 0, 4), clip('c', 12, 15)];
    expect(sourceRangeToOutputRanges(clips, 2, 13)).toEqual([{ start: 2, end: 5 }]);
    const gapped = [clip('a', 0, 4), clip('b', 6, 8), clip('c', 12, 15)];
    expect(sourceRangeToOutputRanges(gapped, 3, 7)).toEqual([{ start: 3, end: 5 }]);
    expect(sourceRangeToOutputRanges(gapped, NaN, 7)).toEqual([]);
  });
});

describe('splitAt', () => {
  it('splits in the middle and preserves total duration', () => {
    const clips = three();
    const out = splitAt(clips, 2);
    expect(out).toHaveLength(4);
    expect(out[0]).toMatchObject({ id: 'a', sourceStart: 0, sourceEnd: 2 });
    expect(out[1]).toMatchObject({ sourceStart: 2, sourceEnd: 4, speed: 1 });
    expect(out[1].id).not.toBe('a');
    expect(getOutputDuration(out)).toBeCloseTo(12, 12);
    expectValidClips(out);
    expect(clips).toHaveLength(3); // immutable
  });

  it('accounts for speed when computing the source split point', () => {
    const out = splitAt(three(), 5); // clip b, x2: 6 + 1*2
    expect(out[1]).toMatchObject({ id: 'b', sourceStart: 6, sourceEnd: 8, speed: 2 });
    expect(out[2]).toMatchObject({ sourceStart: 8, sourceEnd: 10, speed: 2 });
  });

  it('keeps muted flag on both halves', () => {
    const clips = [{ ...clip('a', 0, 10), muted: true }];
    const out = splitAt(clips, 5);
    expect(out.every((c) => c.muted)).toBe(true);
  });

  it('is a no-op too close to boundaries or outside the timeline', () => {
    const clips = three();
    expect(splitAt(clips, 0)).toBe(clips);
    expect(splitAt(clips, 4)).toBe(clips); // exactly at a boundary
    expect(splitAt(clips, 4 - MIN_CLIP_DURATION / 2)).toBe(clips);
    expect(splitAt(clips, 4 + 0.01)).toBe(clips); // 0.02s of source into b
    expect(splitAt(clips, 12)).toBe(clips);
    expect(splitAt(clips, -1)).toBe(clips);
    expect(splitAt(clips, NaN)).toBe(clips);
    expect(splitAt([], 1)).toEqual([]);
  });

  it('allows a split exactly MIN_CLIP_DURATION from a boundary', () => {
    const out = splitAt([clip('a', 0, 1)], MIN_CLIP_DURATION);
    expect(out).toHaveLength(2);
    expect(out[0].sourceEnd).toBeCloseTo(MIN_CLIP_DURATION, 12);
  });
});

describe('removeClip', () => {
  it('removes first / last / middle clips', () => {
    expect(removeClip(three(), 'a').map((c) => c.id)).toEqual(['b', 'c']);
    expect(removeClip(three(), 'c').map((c) => c.id)).toEqual(['a', 'b']);
    expect(removeClip(three(), 'b').map((c) => c.id)).toEqual(['a', 'c']);
  });

  it('never removes the last remaining clip and ignores unknown ids', () => {
    const single = [clip('a', 0, 4)];
    expect(removeClip(single, 'a')).toBe(single);
    const clips = three();
    expect(removeClip(clips, 'nope')).toBe(clips);
  });
});

describe('removeOutputRange', () => {
  it('cuts from the middle of a clip by splitting it', () => {
    const out = removeOutputRange([clip('a', 0, 10)], 3, 5);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ id: 'a', sourceStart: 0, sourceEnd: 3 });
    expect(out[1]).toMatchObject({ sourceStart: 5, sourceEnd: 10 });
    expect(out[1].id).not.toBe('a');
    expect(getOutputDuration(out)).toBe(8);
  });

  it('trims the tail of one clip and the head of the next', () => {
    const out = removeOutputRange(three(), 3, 5); // a loses [3,4), b loses out [4,5) = src [6,8)
    expect(out.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(out[0].sourceEnd).toBe(3);
    expect(out[1].sourceStart).toBe(8);
    expect(out[1].sourceEnd).toBe(10);
    expect(getOutputDuration(out)).toBeCloseTo(10, 12);
    expectValidClips(out);
  });

  it('removes the first and last clips entirely', () => {
    expect(removeOutputRange(three(), 0, 4).map((c) => c.id)).toEqual(['b', 'c']);
    expect(removeOutputRange(three(), 6, 12).map((c) => c.id)).toEqual(['a', 'b']);
    expect(removeOutputRange(three(), 6, 99).map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('handles reversed args and speed (slow clip c, x0.5)', () => {
    const out = removeOutputRange(three(), 10, 8); // c: out [6,12) → remove [8,10) = src [13,14)
    expect(out).toHaveLength(4);
    expect(out[2]).toMatchObject({ id: 'c', sourceStart: 12, sourceEnd: 13 });
    expect(out[3]).toMatchObject({ sourceStart: 14, sourceEnd: 15, speed: 0.5 });
  });

  it('drops slivers shorter than MIN_CLIP_DURATION', () => {
    const out = removeOutputRange(three(), 0.05, 4); // leaves 0.05s of a
    expect(out.map((c) => c.id)).toEqual(['b', 'c']);
  });

  it('never leaves zero clips and returns the input for no-ops', () => {
    const clips = three();
    expect(removeOutputRange(clips, 0, 12)).toBe(clips);
    expect(removeOutputRange(clips, -5, 50)).toBe(clips);
    expect(removeOutputRange(clips, 3, 3)).toBe(clips);
    expect(removeOutputRange(clips, 20, 30)).toBe(clips);
    expect(removeOutputRange(clips, NaN, 3)).toBe(clips);
  });
});

describe('setClipSpeed / setClipMuted', () => {
  it('clamps speed into range and ignores invalid values', () => {
    const clips = three();
    expect(setClipSpeed(clips, 'a', 0.1)[0].speed).toBe(MIN_SPEED);
    expect(setClipSpeed(clips, 'a', 100)[0].speed).toBe(MAX_SPEED);
    expect(setClipSpeed(clips, 'a', 4)[0].speed).toBe(4);
    expect(getOutputDuration(setClipSpeed(clips, 'a', 4))).toBe(9);
    expect(setClipSpeed(clips, 'a', NaN)).toBe(clips);
    expect(setClipSpeed(clips, 'a', 1)).toBe(clips);
    expect(setClipSpeed(clips, 'zzz', 2)).toBe(clips);
    expect(clips[0].speed).toBe(1);
  });

  it('sets mute immutably', () => {
    const clips = three();
    const muted = setClipMuted(clips, 'b', true);
    expect(muted[1].muted).toBe(true);
    expect(clips[1].muted).toBeUndefined();
    expect(setClipMuted(muted, 'b', true)).toBe(muted);
    expect(setClipMuted(muted, 'b', false)[1].muted).toBe(false);
  });
});

describe('trimClip', () => {
  it('moves edges within bounds', () => {
    const out = trimClip(three(), 'b', 'start', 7, 20);
    expect(out[1].sourceStart).toBe(7);
    expect(trimClip(three(), 'b', 'end', 9, 20)[1].sourceEnd).toBe(9);
  });

  it('clamps into neighbours instead of overlapping them', () => {
    expect(trimClip(three(), 'b', 'start', 1, 20)[1].sourceStart).toBe(4); // a ends at 4
    expect(trimClip(three(), 'b', 'end', 14, 20)[1].sourceEnd).toBe(12); // c starts at 12
  });

  it('clamps to [0, sourceDuration] and keeps the minimum duration', () => {
    expect(trimClip(three(), 'a', 'start', -3, 20)[0].sourceStart).toBe(0);
    expect(trimClip(three(), 'c', 'end', 99, 16)[2].sourceEnd).toBe(16);
    expect(trimClip(three(), 'c', 'end', 99, NaN)[2].sourceEnd).toBe(99); // unknown duration
    expect(trimClip(three(), 'a', 'start', 3.99, 20)[0].sourceStart).toBeCloseTo(4 - MIN_CLIP_DURATION, 12);
    expect(trimClip(three(), 'a', 'end', 0, 20)[0].sourceEnd).toBeCloseTo(MIN_CLIP_DURATION, 12);
  });

  it('returns the input for no-ops', () => {
    const clips = three();
    expect(trimClip(clips, 'a', 'start', 0, 20)).toBe(clips);
    expect(trimClip(clips, 'a', 'start', NaN, 20)).toBe(clips);
    expect(trimClip(clips, 'missing', 'start', 1, 20)).toBe(clips);
  });
});

describe('normalizeClips', () => {
  it('keeps valid input as-is (same reference)', () => {
    const clips = three();
    expect(normalizeClips(clips, 20)).toBe(clips);
  });

  it('sorts, clamps, de-overlaps and fixes speeds/ids', () => {
    const messy = [
      clip('b', 6, 10, 99),
      clip('a', -2, 7, NaN), // overlaps b, starts < 0
      clip('a', 9, 30), // duplicate id, overlaps b, beyond duration
      clip('tiny', 25, 25.05),
    ];
    const out = normalizeClips(messy, 20);
    expectValidClips(out, 20);
    expect(out[0]).toMatchObject({ id: 'a', sourceStart: 0, sourceEnd: 7, speed: 1 });
    expect(out[1]).toMatchObject({ id: 'b', sourceStart: 7, sourceEnd: 10, speed: MAX_SPEED });
    expect(out[2]).toMatchObject({ sourceStart: 10, sourceEnd: 20 });
    expect(out[2].id).not.toBe('a');
    expect(out).toHaveLength(3);
  });

  it('swaps reversed clips and drops malformed entries', () => {
    const out = normalizeClips([clip('r', 5, 2), null as unknown as Clip, { id: 'n' } as Clip], 10);
    expect(out).toEqual([{ id: 'r', sourceStart: 2, sourceEnd: 5, speed: 1 }]);
  });

  it('falls back to one full clip when nothing usable remains', () => {
    const out = normalizeClips([], 8);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ sourceStart: 0, sourceEnd: 8, speed: 1 });
    expect(normalizeClips([], 0)).toEqual([]); // unknown duration: nothing to invent
    expect(normalizeClips(undefined as unknown as Clip[], 3)[0].sourceEnd).toBe(3);
  });

  it('accepts a whole-source clip shorter than MIN_CLIP_DURATION', () => {
    const out = normalizeClips([clip('a', 0, 0.05)], 0.05);
    expect(out).toHaveLength(1);
    expect(out[0].sourceEnd).toBe(0.05);
  });
});

describe('random edit sequences keep clips valid', () => {
  it('survives 500 random operations', () => {
    let seed = 12345;
    const rnd = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const D = 60;
    let clips: Clip[] = [clip('root', 0, D)];
    for (let i = 0; i < 500; i++) {
      const dur = getOutputDuration(clips);
      const pick = clips[Math.floor(rnd() * clips.length)];
      switch (Math.floor(rnd() * 6)) {
        case 0: clips = splitAt(clips, rnd() * dur); break;
        case 1: clips = removeClip(clips, pick.id); break;
        case 2: { const a = rnd() * dur; clips = removeOutputRange(clips, a, a + rnd() * 5); break; }
        case 3: clips = setClipSpeed(clips, pick.id, 0.1 + rnd() * 20); break;
        case 4: clips = trimClip(clips, pick.id, rnd() < 0.5 ? 'start' : 'end', rnd() * D, D); break;
        default: clips = trimClip(clips, pick.id, 'end', pick.sourceEnd + (rnd() - 0.5) * 2, D);
      }
      expectValidClips(clips, D);
      expect(normalizeClips(clips, D)).toBe(clips); // already normalized
      // The mapping covers the whole output range.
      const total = getOutputDuration(clips);
      expect(outputToSource(clips, total * rnd())).not.toBeNull();
    }
  });
});

describe('zooms', () => {
  it('normalizeZooms sorts, clamps, and trims the later overlapping segment', () => {
    const out = normalizeZooms([zoom('b', 3, 6), zoom('a', 1, 4), zoom('c', -1, 0.2 + 1)], 10);
    // c [0,1.2] first, a [1.2,4], b [4,6]
    expect(out.map((z) => z.id)).toEqual(['c', 'a', 'b']);
    expect(out[0]).toMatchObject({ start: 0, end: 1.2 });
    expect(out[1]).toMatchObject({ start: 1.2, end: 4 });
    expect(out[2]).toMatchObject({ start: 4, end: 6 });
  });

  it('drops a segment that becomes shorter than MIN_ZOOM_DURATION after trimming', () => {
    const out = normalizeZooms([zoom('a', 1, 4), zoom('b', 2, 4.2)], 10);
    expect(out.map((z) => z.id)).toEqual(['a']);
  });

  it('extends intrinsically short segments and clamps to the source', () => {
    const out = normalizeZooms([zoom('s', 2, 2.1), zoom('e', 9.9, 12)], 10);
    expect(out[0]).toMatchObject({ id: 's', start: 2 });
    expect(out[0].end).toBeCloseTo(2 + MIN_ZOOM_DURATION, 12);
    expect(out[1].end).toBe(10);
    expect(out[1].start).toBeCloseTo(10 - MIN_ZOOM_DURATION, 12);
  });

  it('sanitizes fields and keeps valid input by reference', () => {
    const valid = [zoom('a', 1, 3), zoom('b', 3, 5)];
    expect(normalizeZooms(valid, 10)).toBe(valid);
    const out = normalizeZooms([zoom('a', 4, 1, { scale: 9, focus: { x: 2, y: NaN }, mode: 'weird' as never })], 10);
    expect(out[0]).toMatchObject({ start: 1, end: 4, scale: 5, focus: { x: 1, y: 0.5 }, mode: 'fixed' });
    expect(normalizeZooms([], 10)).toEqual([]);
  });

  it('createZoomAt uses defaults and fits into free space', () => {
    const z = createZoomAt([], 1, 10)!;
    expect(z).toMatchObject({ start: 1, end: 1 + DEFAULT_ZOOM_LENGTH, scale: DEFAULT_ZOOM_SCALE, focus: { x: 0.5, y: 0.5 }, mode: 'fixed' });
    expect(z.id).toMatch(/^z_/);
    // shortened before the next zoom
    expect(createZoomAt([zoom('n', 2, 4)], 1, 10)).toMatchObject({ start: 1, end: 2 });
    // inside an existing zoom → no room
    expect(createZoomAt([zoom('n', 2, 4)], 3, 10)).toBeNull();
    // gap too small everywhere
    expect(createZoomAt([zoom('a', 0, 2), zoom('b', 2.2, 5)], 2.05, 10)).toBeNull();
  });

  it('createZoomAt shifts left when the room after t is too small', () => {
    expect(createZoomAt([], 9.9, 10)).toMatchObject({ start: 10 - MIN_ZOOM_DURATION, end: 10 });
    const z = createZoomAt([zoom('a', 0, 1), zoom('b', 2, 4)], 1.9, 10)!;
    expect(z.end).toBe(2);
    expect(z.start).toBeCloseTo(2 - MIN_ZOOM_DURATION, 12);
    // a zoom ending exactly at t does not block it
    expect(createZoomAt([zoom('a', 0, 1)], 1, 10)).toMatchObject({ start: 1 });
  });

  it('createZoomAt honours init overrides', () => {
    const z = createZoomAt([], 0, 10, { scale: 3, focus: { x: 0.2, y: 0.3 }, mode: 'follow', auto: true, start: 0, end: 1 })!;
    expect(z).toMatchObject({ start: 0, end: 1, scale: 3, focus: { x: 0.2, y: 0.3 }, mode: 'follow', auto: true });
  });

  it('updateZoom moves within the free gap without eating neighbours', () => {
    const zooms = normalizeZooms([zoom('a', 0, 2), zoom('b', 3, 5), zoom('c', 7, 9)], 10);
    const moved = updateZoom(zooms, 'b', { start: 5, end: 7 }, 10); // would touch c exactly
    expect(moved.find((z) => z.id === 'b')).toMatchObject({ start: 5, end: 7 });
    const pushed = updateZoom(zooms, 'b', { start: 6, end: 8 }, 10); // would overlap c → stops at c
    expect(pushed.find((z) => z.id === 'b')).toMatchObject({ start: 5, end: 7 });
    expect(pushed).toHaveLength(3);
    const left = updateZoom(zooms, 'b', { start: 0, end: 2 }, 10); // would overlap a → stops at a
    expect(left.find((z) => z.id === 'b')).toMatchObject({ start: 2, end: 4 });
  });

  it('updateZoom resizes edges with clamping', () => {
    const zooms = normalizeZooms([zoom('a', 0, 2), zoom('b', 3, 5)], 10);
    expect(updateZoom(zooms, 'b', { start: 1 }, 10)[1]).toMatchObject({ start: 2, end: 5 });
    expect(updateZoom(zooms, 'b', { end: 3.1 }, 10)[1].end).toBeCloseTo(3 + MIN_ZOOM_DURATION, 12);
    expect(updateZoom(zooms, 'b', { end: 50 }, 10)[1].end).toBe(10);
    expect(updateZoom(zooms, 'a', { start: 1.9 }, 10)[0].start).toBeCloseTo(2 - MIN_ZOOM_DURATION, 12);
  });

  it('updateZoom treats a re-sent unchanged edge as a single-edge resize', () => {
    const zooms = normalizeZooms([zoom('a', 0, 2), zoom('b', 3, 5), zoom('c', 7, 9)], 10);
    // start dragged past end - MIN: end must NOT be pushed out
    expect(updateZoom(zooms, 'b', { start: 4.9, end: 5 }, 10)[1]).toMatchObject({ start: 5 - MIN_ZOOM_DURATION, end: 5 });
    expect(updateZoom(zooms, 'b', { start: 3, end: 8 }, 10)[1]).toMatchObject({ start: 3, end: 7 });
    expect(updateZoom(zooms, 'b', { start: 3, end: 5 }, 10)).toBe(zooms);
    expect(updateZoom(zooms, 'b', { scale: 2, focus: { x: 0.5, y: 0.5 } }, 10)).toBe(zooms);
    expect(updateZoom(zooms, 'b', { scale: 2.5 }, 10)).not.toBe(zooms);
  });

  it('updateZoom patches other fields and ignores unknown ids', () => {
    const zooms = [zoom('a', 0, 2)];
    const out = updateZoom(zooms, 'a', { scale: 3.5, focus: { x: 0.1, y: 0.9 } }, 10);
    expect(out[0]).toMatchObject({ id: 'a', start: 0, end: 2, scale: 3.5, focus: { x: 0.1, y: 0.9 } });
    expect(updateZoom(zooms, 'nope', { scale: 2 }, 10)).toBe(zooms);
    expect(updateZoom(zooms, 'a', { scale: 99 }, 10)[0].scale).toBe(5);
    expect(updateZoom(zooms, 'a', { id: 'hijack' }, 10)[0].id).toBe('a');
  });

  it('zoomAt finds the active segment with inclusive start / exclusive end', () => {
    const zooms = [zoom('a', 1, 2), zoom('b', 2, 3)];
    expect(zoomAt(zooms, 0.5)).toBeNull();
    expect(zoomAt(zooms, 1)?.id).toBe('a');
    expect(zoomAt(zooms, 2)?.id).toBe('b');
    expect(zoomAt(zooms, 1.9999999999999998)?.id).toBe('b'); // drift below a start
    expect(zoomAt(zooms, 3)).toBeNull();
    expect(zoomAt(zooms, NaN)).toBeNull();
    expect(zoomAt([], 1)).toBeNull();
  });
});

describe('cuts and zooms', () => {
  // Kept source [0,3.5) and [6,10): [3.5,6) was cut out.
  const cut = (): Clip[] => [clip('a', 0, 3.5), clip('b', 6, 10)];

  it('keptSourceRanges merges source-contiguous clips (a speed split is not a cut)', () => {
    expect(keptSourceRanges([clip('a', 0, 2), clip('b', 2, 5, 2), clip('c', 7, 9)])).toEqual([
      { start: 0, end: 5 },
      { start: 7, end: 9 },
    ]);
    expect(keptSourceRanges([])).toEqual([]);
    expect(keptRangeAt(keptSourceRanges(cut()), 3.49)).toEqual({ start: 0, end: 3.5 });
    expect(keptRangeAt(keptSourceRanges(cut()), 4)).toBeNull();
    expect(keptRangeAt(keptSourceRanges(cut()), 6)).toEqual({ start: 6, end: 10 });
  });

  it('isZoomVisible is false only for zooms that were cut out entirely', () => {
    expect(isZoomVisible(cut(), zoom('h', 3.8, 5.5))).toBe(false);
    expect(isZoomVisible(cut(), zoom('h', 3.5, 6))).toBe(false); // touching both cuts' edges
    expect(isZoomVisible(cut(), zoom('p', 5, 6.5))).toBe(true);
    expect(isZoomVisible(cut(), zoom('v', 1, 3))).toBe(true);
    expect(isZoomVisible([], zoom('img', 3.8, 5.5))).toBe(true); // no clips → no cut information
  });

  it('createZoomAt stays inside the clip before a cut (shifting left) and ignores cut-out zooms', () => {
    const clips = [clip('a', 0, 3), clip('b', 5.5, 10)];
    expect(createZoomAt([], 2.7, 10)).toMatchObject({ start: 2.7, end: 5.2 }); // without clips: runs into the cut
    const z = createZoomAt([], 2.7, 10, undefined, clips)!;
    expect(z.end).toBe(3);
    expect(z.start).toBeCloseTo(3 - MIN_ZOOM_DURATION, 12);
    expect(createZoomAt([], 1, 10, undefined, clips)).toMatchObject({ start: 1, end: 3 });
    expect(createZoomAt([], 6, 10, undefined, clips)).toMatchObject({ start: 6, end: 6 + DEFAULT_ZOOM_LENGTH });
    // A split for a speed change is not a cut: the zoom may span it.
    expect(createZoomAt([], 1, 10, undefined, [clip('a', 0, 2), clip('b', 2, 10, 2)])).toMatchObject({ start: 1, end: 3.5 });
    // A cut-out zoom right after the playhead does not shorten the new one.
    expect(createZoomAt([zoom('h', 3.2, 5)], 0.5, 10, undefined, clips)).toMatchObject({ start: 0.5, end: 3 });
  });

  it('updateZoom drags a zoom past a cut-out zoom instead of stopping at it', () => {
    const zooms = [zoom('a', 1, 3.4), zoom('h', 3.8, 5.5)];
    // Without clips the hidden zoom is a wall.
    const walled = updateZoom(zooms, 'a', { start: 7.5, end: 9.9 }, 10)[0];
    expect(walled.start).toBeCloseTo(1.4, 9);
    expect(walled.end).toBe(3.8);
    const moved = updateZoom(zooms, 'a', { start: 7.5, end: 9.9 }, 10, cut());
    expect(moved.find((z) => z.id === 'a')).toMatchObject({ start: 7.5, end: 9.9 });
    expect(moved.find((z) => z.id === 'h')).toMatchObject({ start: 3.8, end: 5.5 }); // kept (e.g. if the cut is undone)
    // Landing on top of a cut-out zoom: the visible one claims its source range.
    const over = updateZoom(zooms, 'a', { start: 3, end: 6.5 }, 10, cut());
    expect(over.map((z) => z.id)).toEqual(['a']);
    expect(over[0]).toMatchObject({ start: 3, end: 6.5 });
    // Visible neighbours still block.
    const vis = [zoom('a', 1, 3), zoom('b', 7, 9)];
    expect(updateZoom(vis, 'a', { start: 6, end: 8 }, 10, cut())[0]).toMatchObject({ start: 5, end: 7 });
  });
});

describe('overlays', () => {
  it('ramps appear in and out over OVERLAY_FADE', () => {
    const o = overlay('t', 1, 4);
    const at = (t: number): number | undefined => activeOverlays([o], t)[0]?.appear;
    expect(at(0.9)).toBeUndefined();
    expect(at(1)).toBe(0);
    expect(at(1 + OVERLAY_FADE / 2)).toBeCloseTo(0.5, 9);
    expect(at(1 + OVERLAY_FADE)).toBeCloseTo(1, 9);
    expect(at(2.5)).toBe(1);
    expect(at(4 - OVERLAY_FADE / 2)).toBeCloseTo(0.5, 9);
    expect(at(4)).toBeUndefined();
  });

  it('meets in the middle for overlays shorter than two fades', () => {
    const o = overlay('s', 0, 0.3);
    expect(activeOverlays([o], 0.15)[0].appear).toBeCloseTo(1, 9);
    expect(activeOverlays([o], 0.075)[0].appear).toBeCloseTo(0.5, 9);
  });

  it('returns overlapping overlays in draw order', () => {
    const list = [overlay('a', 0, 5), overlay('b', 2, 3), overlay('c', 6, 7)];
    expect(activeOverlays(list, 2.5).map((a) => a.overlay.id)).toEqual(['a', 'b']);
    expect(activeOverlays(list, NaN)).toEqual([]);
  });

  it('activeOverlaysInto reuses the output array and its objects', () => {
    const list = [overlay('a', 0, 5), overlay('b', 2, 3)];
    const buf: ActiveOverlay[] = [];
    activeOverlaysInto(list, 2.5, buf);
    const first = buf[0];
    expect(buf.map((a) => a.overlay.id)).toEqual(['a', 'b']);
    activeOverlaysInto(list, 4, buf);
    expect(buf).toHaveLength(1);
    expect(buf[0]).toBe(first);
    expect(buf[0].appear).toBeCloseTo(activeOverlays(list, 4)[0].appear, 12);
    activeOverlaysInto(list, 9, buf);
    expect(buf).toHaveLength(0);
  });

  it('normalizeOverlays clamps to the output duration and drops empty ones', () => {
    const list = [overlay('a', 8, 12), overlay('b', 9.9, 11), overlay('c', -1, 1), overlay('d', 3, 3.1)];
    const out = normalizeOverlays(list, 10);
    expect(out.map((o) => o.id)).toEqual(['a', 'c']);
    expect(out[0]).toMatchObject({ start: 8, end: 10 });
    expect(out[1]).toMatchObject({ start: 0, end: 1 });
    const valid = [overlay('x', 0, 2)];
    expect(normalizeOverlays(valid, 10)).toBe(valid);
    expect(normalizeOverlays(valid, 0)).toBe(valid); // unknown duration: no clamp
  });

  it('normalizeOverlays repairs fields', () => {
    const bad = { ...overlay('a', 2, 1), style: 'neon', size: NaN, position: { x: 5, y: -1 }, text: 42 } as unknown as TextOverlay;
    const [o] = normalizeOverlays([bad], 10);
    expect(o).toMatchObject({ start: 1, end: 2, style: 'caption', position: { x: 1, y: 0 }, text: '42' });
    expect(o.size).toBeGreaterThan(0);
  });

  it('createOverlayAt creates a 3s caption that is fully visible at t', () => {
    const o = createOverlayAt(2, 10, 'Hello');
    expect(o).toMatchObject({ start: 1.75, end: 4.75, text: 'Hello', style: 'caption' });
    expect(activeOverlays([o], 2)[0]?.appear).toBeCloseTo(1, 6);
    expect(o.position.x).toBe(0.5);
    expect(o.position.y).toBeGreaterThan(0.6);
    expect(o.id).toMatch(/^o_/);
    expect(createOverlayAt(9, 10, 'x')).toMatchObject({ start: 7, end: 10 });
    expect(createOverlayAt(1, 2, 'x')).toMatchObject({ start: 0, end: 2 });
    expect(createOverlayAt(5, 0, 'x')).toMatchObject({ start: 4.75, end: 7.75 });
    expect(createOverlayAt(-3, 10, 'x').start).toBe(0);
  });
});

describe('formatTime', () => {
  it('formats with tenths by default', () => {
    expect(formatTime(5.3)).toBe('0:05.3');
    expect(formatTime(75)).toBe('1:15.0');
    expect(formatTime(75.3)).toBe('1:15.3');
    expect(formatTime(3723.4)).toBe('1:02:03.4');
    expect(formatTime(0)).toBe('0:00.0');
  });

  it('formats without tenths', () => {
    expect(formatTime(75.3, false)).toBe('1:15');
    expect(formatTime(75.99, false)).toBe('1:15');
    expect(formatTime(3600, false)).toBe('1:00:00');
    expect(formatTime(59.99, false)).toBe('0:59');
  });

  it('clamps negative / invalid values to zero and absorbs drift', () => {
    expect(formatTime(-4, false)).toBe('0:00');
    expect(formatTime(-4)).toBe('0:00.0');
    expect(formatTime(NaN, false)).toBe('0:00');
    expect(formatTime(Infinity, false)).toBe('0:00');
    expect(formatTime(4.9999999999)).toBe('0:05.0');
    expect(formatTime(59.96)).toBe('0:59.9');
    expect(formatTime(0.1 + 0.2)).toBe('0:00.3');
  });
});
