import { describe, expect, it } from 'vitest';
import { classifyActivity, computeActivity, detectZooms, diffFrames, toGray, type GrayFrame } from '../../src/core/analysis/motion';
import type { ActivitySample, ZoomSegment } from '../../src/core/types';

// ---------------------------------------------------------------------------
// Synthetic "screen recordings" at the analysis resolution (160×90, 6 samples/s)
// ---------------------------------------------------------------------------

const W = 160;
const H = 90;
const FPS = 6;

type Painter = (img: Uint8Array, t: number) => void;

function fillRect(img: Uint8Array, x: number, y: number, w: number, h: number, v: number): void {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(W, Math.round(x + w));
  const y1 = Math.min(H, Math.round(y + h));
  for (let yy = y0; yy < y1; yy++) img.fill(v, yy * W + x0, yy * W + x1);
}

/** A static, app-like layout: toolbar, sidebar, two white panels. */
const ui: Painter = (img) => {
  img.fill(244);
  fillRect(img, 0, 0, W, 6, 228);
  fillRect(img, 0, 6, 27, H - 6, 236);
  fillRect(img, 103, 12, 50, 32, 255);
  fillRect(img, 32, 53, 58, 30, 255);
};

/** Deterministic PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function render(duration: number, painters: Painter[], noise = 0, seed = 1): GrayFrame[] {
  const rand = rng(seed);
  const frames: GrayFrame[] = [];
  const n = Math.round(duration * FPS);
  for (let k = 0; k <= n; k++) {
    const t = k / FPS;
    const img = new Uint8Array(W * H);
    for (const p of painters) p(img, t);
    if (noise > 0) {
      for (let i = 0; i < img.length; i++) img[i] = Math.max(0, Math.min(255, img[i] + Math.round((rand() * 2 - 1) * noise)));
    }
    frames.push({ t, w: W, h: H, data: img });
  }
  return frames;
}

/** A 10×7 px box sweeping inside a region while t ∈ [t0, t1] (mirrors tests/fixtures/make-fixtures.sh). */
function movingBox(t0: number, t1: number, x0: number, y0: number, spanX: number, spanY: number, v = 100): Painter {
  return (img, t) => {
    const on = t >= t0 && t <= t1;
    const x = x0 + (on ? (t * 20) % spanX : 0);
    const y = y0 + (on ? (t * 7.5) % spanY : 0);
    fillRect(img, x, y, 10, 7, v);
  };
}

/** Full-screen dark overlay while t ∈ [t0, t1] (a page switch). */
const flash = (t0: number, t1: number): Painter => (img, t) => {
  if (t >= t0 && t <= t1) img.fill(42);
};

const analyze = (frames: GrayFrame[]): ActivitySample[] => computeActivity(frames);
const zoomsOf = (frames: GrayFrame[], duration = 10, opts = {}): ZoomSegment[] => detectZooms(analyze(frames), duration, opts);

function expectWellFormed(zooms: ZoomSegment[], duration: number): void {
  for (let i = 0; i < zooms.length; i++) {
    const z = zooms[i];
    expect(z.id).toMatch(/^z_/);
    expect(z.auto).toBe(true);
    expect(z.start).toBeGreaterThanOrEqual(0);
    expect(z.end).toBeLessThanOrEqual(duration + 1e-9);
    expect(z.end).toBeGreaterThan(z.start);
    expect(z.scale).toBeGreaterThanOrEqual(1.4);
    expect(z.scale).toBeLessThanOrEqual(2.6);
    expect(z.focus.x).toBeGreaterThanOrEqual(0);
    expect(z.focus.x).toBeLessThanOrEqual(1);
    expect(z.focus.y).toBeGreaterThanOrEqual(0);
    expect(z.focus.y).toBeLessThanOrEqual(1);
    if (i > 0) expect(z.start).toBeGreaterThanOrEqual(zooms[i - 1].end - 1e-9);
    if (z.mode === 'follow') expect(z.track && z.track.length).toBeGreaterThanOrEqual(2);
  }
}

// ---------------------------------------------------------------------------
// toGray
// ---------------------------------------------------------------------------

describe('toGray', () => {
  it('converts RGBA to Rec.601 luminance', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255]);
    const g = toGray(rgba, 4, 1, 1.5);
    expect(g.t).toBe(1.5);
    expect(g.w).toBe(4);
    expect(g.h).toBe(1);
    expect(Array.from(g.data)).toEqual([255, 0, 77, 149]);
  });

  it('applies a normalized crop', () => {
    const w = 10;
    const h = 10;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.fill(x * 10 + y, (y * w + x) * 4, (y * w + x) * 4 + 3);
    const g = toGray(rgba, w, h, 0, { x: 0.5, y: 0.2, w: 0.3, h: 0.5 });
    expect(g.w).toBe(3);
    expect(g.h).toBe(5);
    expect(g.data[0]).toBe(52); // pixel (5, 2)
    expect(g.data[g.data.length - 1]).toBe(76); // pixel (7, 6)
  });

  it('falls back to the full frame for invalid crops and never reads past the buffer', () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4).fill(128);
    expect(toGray(rgba, 4, 4, 0, { x: 0.5, y: 0.5, w: 0, h: 0.2 }).data.length).toBe(16);
    expect(toGray(rgba, 4, 4, 0, { x: NaN, y: 0, w: 1, h: 1 }).data.length).toBe(16);
    expect(toGray(rgba, 4, 99, 0).h).toBe(4);
    expect(toGray(rgba, 0, 4, 0).data.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// diffFrames / computeActivity
// ---------------------------------------------------------------------------

describe('diffFrames', () => {
  const base = (): GrayFrame => render(0, [ui])[0];

  it('reports nothing for identical frames', () => {
    const a = base();
    const s = diffFrames(a, { ...a, t: 1, data: a.data.slice() });
    expect(s).toEqual({ t: 1, changed: 0, bbox: null, centroid: null });
  });

  it('measures bbox, centroid and changed fraction of a block change', () => {
    const a = base();
    const b = { ...base(), t: 0.5 };
    fillRect(b.data, 120, 20, 16, 10, 20);
    const s = diffFrames(a, b);
    expect(s.t).toBe(0.5);
    expect(s.changed).toBeCloseTo((16 * 10) / (W * H), 6);
    expect(s.bbox!.x).toBeCloseTo(120 / W, 2);
    expect(s.bbox!.y).toBeCloseTo(20 / H, 2);
    expect(s.bbox!.w).toBeCloseTo(16 / W, 2);
    expect(s.bbox!.h).toBeCloseTo(10 / H, 2);
    expect(s.centroid!.x).toBeCloseTo(128 / W, 3);
    expect(s.centroid!.y).toBeCloseTo(25 / H, 3);
  });

  it('drops isolated weak changes but keeps strong small ones (a cursor)', () => {
    const a = base();
    const weak = { ...base(), t: 1 };
    weak.data[40 * W + 80] = 244 - 18; // isolated, just above the base threshold
    expect(diffFrames(a, weak).changed).toBe(0);
    const strong = { ...base(), t: 1 };
    strong.data[40 * W + 80] = 30; // a 1×2 dark cursor
    strong.data[41 * W + 80] = 30;
    const s = diffFrames(a, strong);
    expect(s.changed).toBeCloseTo(2 / (W * H), 8);
    expect(s.centroid!.x).toBeCloseTo(80.5 / W, 6);
  });

  it('trims far outliers from the bounding box', () => {
    const a = base();
    const b = { ...base(), t: 1 };
    fillRect(b.data, 40, 40, 20, 12, 30); // main activity
    b.data[5 * W + 150] = 0; // a far, tiny change (blinking caret elsewhere)
    b.data[6 * W + 150] = 0;
    const s = diffFrames(a, b);
    expect(s.bbox!.x + s.bbox!.w).toBeLessThan(0.45);
    expect(s.bbox!.y).toBeGreaterThan(0.4);
  });

  it('ignores sensor-like noise (adaptive threshold) but still sees real changes', () => {
    const [a, b] = render(1 / FPS, [ui], 10, 7);
    expect(diffFrames(a, b).changed).toBeLessThan(2e-4);
    fillRect(b.data, 60, 30, 12, 8, 30);
    const s = diffFrames(a, b);
    expect(s.changed).toBeGreaterThan((12 * 8 * 0.8) / (W * H));
    expect(s.centroid!.x).toBeCloseTo(66 / W, 1);
  });

  it('treats a resolution change as a global change and survives empty frames', () => {
    const a = base();
    const b: GrayFrame = { t: 1, w: 80, h: 45, data: new Uint8Array(80 * 45) };
    expect(diffFrames(a, b).changed).toBe(1);
    const e: GrayFrame = { t: 2, w: 0, h: 0, data: new Uint8Array(0) };
    expect(diffFrames(e, e).changed).toBe(0);
  });

  it('computeActivity starts with an empty sample and keeps frame times', () => {
    const frames = render(1, [ui, movingBox(0, 1, 110, 15, 40, 20)]);
    const act = computeActivity(frames);
    expect(act).toHaveLength(frames.length);
    expect(act[0]).toEqual({ t: 0, changed: 0, bbox: null, centroid: null });
    expect(act.map((s) => s.t)).toEqual(frames.map((f) => f.t));
    expect(act.slice(1).every((s) => s.changed > 0)).toBe(true);
    expect(computeActivity([])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// detectZooms
// ---------------------------------------------------------------------------

describe('detectZooms', () => {
  it('finds one focused segment around a small moving box', () => {
    const zooms = zoomsOf(render(10, [ui, movingBox(1, 4, 105, 15, 36, 22)]));
    expectWellFormed(zooms, 10);
    expect(zooms).toHaveLength(1);
    const [z] = zooms;
    expect(z.start).toBeGreaterThan(0.4);
    expect(z.start).toBeLessThan(1);
    expect(z.end).toBeGreaterThan(4);
    expect(z.end).toBeLessThan(5.2);
    expect(z.focus.x).toBeGreaterThan(0.7);
    expect(z.focus.x).toBeLessThan(0.9);
    expect(z.focus.y).toBeGreaterThan(0.15);
    expect(z.focus.y).toBeLessThan(0.45);
    expect(z.mode).toBe('fixed');
  });

  it('never zooms on a full-frame flash (page switch)', () => {
    expect(zoomsOf(render(10, [ui, flash(4.9, 5.4)]))).toEqual([]);
  });

  it('finds nothing in an idle recording', () => {
    expect(zoomsOf(render(10, [ui]))).toEqual([]);
  });

  it('separates two regions (with a page flash in between) and focuses each correctly', () => {
    const frames = render(10, [ui, movingBox(1, 4, 105, 15, 36, 22), movingBox(6, 9, 34, 55, 45, 20), flash(4.9, 5.4)]);
    const zooms = zoomsOf(frames);
    expectWellFormed(zooms, 10);
    expect(zooms).toHaveLength(2);
    const [a, b] = zooms;
    expect(a.end).toBeLessThanOrEqual(4.9);
    expect(a.focus.x).toBeGreaterThan(0.7);
    expect(a.focus.y).toBeLessThan(0.45);
    expect(b.start).toBeGreaterThanOrEqual(5.4);
    expect(b.start).toBeLessThan(6);
    expect(b.end).toBeGreaterThan(9);
    expect(b.focus.x).toBeGreaterThan(0.25);
    expect(b.focus.x).toBeLessThan(0.55);
    expect(b.focus.y).toBeGreaterThan(0.6);
  });

  it('splits back-to-back activity that jumps to another region', () => {
    const frames = render(10, [ui, movingBox(1, 4, 105, 15, 36, 22), movingBox(4.2, 7.5, 34, 55, 45, 20)]);
    const zooms = zoomsOf(frames);
    expectWellFormed(zooms, 10);
    expect(zooms).toHaveLength(2);
    expect(zooms[0].focus.x).toBeGreaterThan(0.6);
    expect(zooms[1].focus.x).toBeLessThan(0.55);
  });

  it('merges nearby bursts at the same spot into one segment', () => {
    const frames = render(10, [ui, movingBox(1, 2.5, 105, 15, 36, 22), movingBox(3.6, 5.5, 105, 15, 36, 22)]);
    const zooms = zoomsOf(frames);
    expect(zooms).toHaveLength(1);
    expect(zooms[0].start).toBeLessThan(1);
    expect(zooms[0].end).toBeGreaterThan(5.5);
  });

  it('is robust to noise', () => {
    const noisy = render(10, [ui, movingBox(1, 4, 105, 15, 36, 22)], 10, 3);
    const zooms = zoomsOf(noisy);
    expect(zooms).toHaveLength(1);
    expect(zooms[0].focus.x).toBeGreaterThan(0.7);
    expect(zoomsOf(render(10, [ui], 10, 5))).toEqual([]);
  });

  it('ignores a blinking caret', () => {
    const caret: Painter = (img, t) => {
      if (Math.floor(t / 0.53) % 2 === 0) fillRect(img, 50, 60, 1, 2, 40);
    };
    expect(zoomsOf(render(10, [ui, caret]))).toEqual([]);
  });

  it('never zooms on scrolling', () => {
    const page: Painter = (img, t) => {
      const off = Math.round(t * 30);
      for (let y = 8; y < H; y++) if ((y + off) % 6 < 2) fillRect(img, 30, y, 125, 1, 90);
    };
    const kinds = classifyActivity(analyze(render(4, [ui, page])));
    expect(kinds.slice(1).every((k) => k === 'global')).toBe(true);
    expect(zoomsOf(render(10, [ui, page]))).toEqual([]);
  });

  it('follows activity that travels across the screen', () => {
    const sweep: Painter = (img, t) => {
      const x = t < 1 ? 10 : t > 7 ? 140 : 10 + ((t - 1) / 6) * 130;
      fillRect(img, x, 40, 14, 10, 20);
    };
    const zooms = zoomsOf(render(10, [ui, sweep]));
    expectWellFormed(zooms, 10);
    expect(zooms).toHaveLength(1);
    const [z] = zooms;
    expect(z.mode).toBe('follow');
    const track = z.track!;
    expect(track[0].x).toBeLessThan(0.35);
    expect(track[track.length - 1].x).toBeGreaterThan(0.65);
    for (let i = 1; i < track.length; i++) expect(track[i].t).toBeGreaterThan(track[i - 1].t);
  });

  it('honours maxPerMinute, minDuration, scale and sensitivity', () => {
    // A burst every 4 s in alternating corners for 60 s → 15 candidates.
    const painters: Painter[] = [ui];
    for (let k = 0; k < 15; k++) {
      const t0 = k * 4 + 0.5;
      painters.push(k % 2 ? movingBox(t0, t0 + 1.5, 110, 15, 30, 20) : movingBox(t0, t0 + 1.5, 34, 55, 30, 20));
    }
    const samples = analyze(render(60, painters));
    const all = detectZooms(samples, 60, { maxPerMinute: 100 });
    expect(all.length).toBeGreaterThanOrEqual(14);
    expectWellFormed(all, 60);
    expect(detectZooms(samples, 60, { maxPerMinute: 4 })).toHaveLength(4);
    expect(detectZooms(samples, 60, { maxPerMinute: 0 })).toEqual([]);
    expect(detectZooms(samples, 60, { maxPerMinute: 100, minDuration: 30 })).toEqual([]);
    for (const z of detectZooms(samples, 60, { maxPerMinute: 100, scale: 1.5 })) expect(z.scale).toBeLessThanOrEqual(1.5);
    const strict = detectZooms(samples, 60, { maxPerMinute: 100, sensitivity: 0 });
    const loose = detectZooms(samples, 60, { maxPerMinute: 100, sensitivity: 1 });
    expect(loose.length).toBeGreaterThanOrEqual(strict.length);
  });

  it('spreads rate-capped zooms over the whole timeline (no long gaps)', () => {
    // The same activity every 10 s for 90 s (the screen.webm fixture looped): top-right 1–4 s, a page
    // flash at 5 s, bottom-left 6–9 s → 18 equally strong candidates, capped at 6 per minute.
    const painters: Painter[] = [ui];
    for (let k = 0; k < 9; k++) {
      const o = k * 10;
      painters.push(movingBox(o + 1, o + 4, 110, 15, 30, 20), flash(o + 5, o + 5.3), movingBox(o + 6, o + 9, 34, 55, 30, 20));
    }
    const samples = analyze(render(90, painters));
    expect(detectZooms(samples, 90, { maxPerMinute: 100 }).length).toBeGreaterThanOrEqual(16);
    const perMinute = 6;
    const zooms = detectZooms(samples, 90, { maxPerMinute: perMinute });
    expectWellFormed(zooms, 90);
    const starts = zooms.map((z) => z.start);
    // Never more than perMinute starts in any 60 s window...
    for (const a of starts) expect(starts.filter((b) => b >= a && b < a + 60).length).toBeLessThanOrEqual(perMinute);
    // ...but spread: no stretch of activity longer than 2 × (60 / perMinute) without a zoom.
    const gaps = [starts[0], ...starts.slice(1).map((s, i) => s - starts[i]), 90 - starts[starts.length - 1]];
    expect(Math.max(...gaps)).toBeLessThanOrEqual((2 * 60) / perMinute);
    expect(zooms.length).toBeGreaterThanOrEqual(8);
  });

  it('keeps close-together zooms when the minute has room', () => {
    // Three bursts 4 s apart, then nothing for the rest of the minute: all three stay.
    const painters: Painter[] = [ui, movingBox(1, 2.6, 110, 15, 30, 20), movingBox(5, 6.6, 34, 55, 30, 20), movingBox(9, 10.6, 110, 15, 30, 20)];
    const zooms = detectZooms(analyze(render(60, painters)), 60, { maxPerMinute: 6 });
    expect(zooms).toHaveLength(3);
  });

  it('is deterministic and tolerates unsorted / degenerate input', () => {
    const samples = analyze(render(10, [ui, movingBox(1, 4, 105, 15, 36, 22)]));
    const strip = (zs: ZoomSegment[]) => zs.map(({ id: _id, ...rest }) => rest);
    const a = strip(detectZooms(samples, 10));
    expect(strip(detectZooms(samples.slice().reverse(), 10))).toEqual(a);
    expect(strip(detectZooms(samples, NaN))).toEqual(a);
    expect(detectZooms([], 10)).toEqual([]);
    expect(detectZooms([samples[0]], 10)).toEqual([]);
    const broken = samples.map((s, i) => (i % 7 === 3 ? { ...s, changed: NaN, centroid: { x: NaN, y: 0 } } : s));
    expectWellFormed(detectZooms(broken, 10), 10);
  });
});
