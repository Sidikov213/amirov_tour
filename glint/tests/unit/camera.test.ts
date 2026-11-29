import { describe, expect, it } from 'vitest';
import {
  IDENTITY_CAMERA,
  cameraAt,
  clampCenter,
  ease,
  focusAt,
  smoothTrack,
  viewportRect,
  zoomPhases,
} from '../../src/core/camera';
import type { CameraSettings, CameraState, Clip, FocusKey, ZoomEasing, ZoomSegment } from '../../src/core/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const EASINGS: ZoomEasing[] = ['smooth', 'snappy', 'cinematic', 'linear'];

const settings = (over: Partial<CameraSettings> = {}): CameraSettings => ({
  easing: 'smooth',
  transition: 0.8,
  motionBlur: false,
  ...over,
});

let nextId = 0;
function zoom(start: number, end: number, scale: number, x: number, y: number, extra: Partial<ZoomSegment> = {}): ZoomSegment {
  return { id: `z${nextId++}`, start, end, scale, focus: { x, y }, mode: 'fixed', ...extra };
}

/** Deterministic PRNG (mulberry32) for fuzz tests. */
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

function expectViewportInside(cam: CameraState): void {
  const r = viewportRect(cam);
  expect(r.x).toBeGreaterThanOrEqual(-1e-9);
  expect(r.y).toBeGreaterThanOrEqual(-1e-9);
  expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
  expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
}

/** Distance between two camera poses: log-scale difference + center difference. */
function poseDistance(a: CameraState, b: CameraState): number {
  return Math.abs(Math.log(a.scale) - Math.log(b.scale)) + Math.abs(a.center.x - b.center.x) + Math.abs(a.center.y - b.center.y);
}

/** Every time at which the camera switches between zones. */
function boundaries(zooms: ZoomSegment[], s: CameraSettings): number[] {
  const out: number[] = [];
  for (const p of zoomPhases(zooms, s)) out.push(p.start, p.holdStart, p.holdEnd, p.end);
  return out;
}

/**
 * Sweep [t0, t1] every 1 ms. Asserts that no step changes the pose by more than `maxStep` and that
 * no step is a spike compared to its neighbours (the signature of a jump), and that zoomAmount and
 * velocity stay in range.
 */
function sweepContinuity(zooms: ZoomSegment[], s: CameraSettings, t0: number, t1: number, maxStep = 0.01): void {
  const dt = 0.001;
  const steps: number[] = [];
  const problems: string[] = [];
  let prev = cameraAt(zooms, t0, s);
  for (let i = 1; t0 + i * dt <= t1; i++) {
    const t = t0 + i * dt;
    const cur = cameraAt(zooms, t, s);
    const step = poseDistance(prev, cur);
    steps.push(step);
    if (!(step < maxStep)) problems.push(`step ${step} at t=${t}`);
    if (!(cur.zoomAmount >= 0 && cur.zoomAmount <= 1)) problems.push(`zoomAmount ${cur.zoomAmount} at t=${t}`);
    if (!(cur.velocity >= 0 && cur.velocity <= 1)) problems.push(`velocity ${cur.velocity} at t=${t}`);
    if (!(Math.abs(cur.zoomAmount - prev.zoomAmount) < 2 * maxStep)) problems.push(`zoomAmount step at t=${t}`);
    prev = cur;
  }
  // A jump shows up as one step far larger than BOTH neighbours (a mere change of speed, e.g. at the
  // start of a linear ramp, is larger than one neighbour only).
  for (let i = 1; i + 1 < steps.length; i++) {
    if (steps[i] > 1e-4 && !(steps[i] < 3 * Math.max(steps[i - 1], steps[i + 1]) + 1e-4)) {
      problems.push(`spike ${steps[i]} at t=${t0 + (i + 1) * dt}`);
    }
  }
  expect(problems.slice(0, 5)).toEqual([]);
}

/** Pose immediately left and right of every zone boundary must agree. */
function expectContinuousAtBoundaries(zooms: ZoomSegment[], s: CameraSettings): void {
  for (const b of boundaries(zooms, s)) {
    const left = cameraAt(zooms, b - 1e-9, s);
    const right = cameraAt(zooms, b + 1e-9, s);
    expect(poseDistance(left, right), `jump at t=${b}`).toBeLessThan(1e-6);
    expect(Math.abs(left.zoomAmount - right.zoomAmount), `zoomAmount jump at t=${b}`).toBeLessThan(1e-6);
  }
}

// ---------------------------------------------------------------------------
// ease
// ---------------------------------------------------------------------------

describe('ease', () => {
  it('maps 0 → 0 and 1 → 1 exactly and clamps out-of-range / NaN input', () => {
    for (const e of EASINGS) {
      expect(ease(e, 0)).toBe(0);
      expect(ease(e, 1)).toBe(1);
      expect(ease(e, -3)).toBe(0);
      expect(ease(e, 7)).toBe(1);
      expect(ease(e, NaN)).toBe(0);
    }
  });

  it('is monotonic and bounded on [0,1]', () => {
    for (const e of EASINGS) {
      let prev = 0;
      const bad: number[] = [];
      for (let i = 1; i <= 20000; i++) {
        const v = ease(e, i / 20000);
        if (!(v >= prev && v <= 1)) bad.push(i / 20000);
        prev = v;
      }
      expect(bad, e).toEqual([]);
    }
  });

  it('starts and ends at rest for the non-linear curves', () => {
    const h = 1e-5;
    for (const e of ['smooth', 'snappy', 'cinematic'] as const) {
      expect(ease(e, h) / h, `${e} start slope`).toBeLessThan(0.01);
      expect((1 - ease(e, 1 - h)) / h, `${e} end slope`).toBeLessThan(0.05);
    }
  });

  it('has the intended characters', () => {
    // smooth / cinematic are symmetric ease-in-outs.
    for (const e of ['smooth', 'cinematic'] as const) {
      for (let t = 0; t <= 1; t += 0.05) expect(ease(e, t) + ease(e, 1 - t)).toBeCloseTo(1, 12);
    }
    // snappy front-loads the motion; cinematic lingers longer than smooth at the start.
    expect(ease('snappy', 0.25)).toBeGreaterThan(0.5);
    expect(ease('snappy', 0.5)).toBeGreaterThan(0.85);
    expect(ease('cinematic', 0.2)).toBeLessThan(ease('smooth', 0.2));
    expect(ease('linear', 0.37)).toBeCloseTo(0.37, 12);
  });

  it('falls back to smooth for unknown names', () => {
    expect(ease('bogus' as ZoomEasing, 0.3)).toBe(ease('smooth', 0.3));
  });
});

// ---------------------------------------------------------------------------
// clampCenter / viewportRect
// ---------------------------------------------------------------------------

describe('clampCenter', () => {
  it('keeps the viewport inside the content on each axis', () => {
    expect(clampCenter({ x: 0.1, y: 0.95 }, 2)).toEqual({ x: 0.25, y: 0.75 });
    expect(clampCenter({ x: 0.4, y: 0.6 }, 2)).toEqual({ x: 0.4, y: 0.6 });
    expect(clampCenter({ x: 0, y: 1 }, 4)).toEqual({ x: 0.125, y: 0.875 });
  });

  it('centers everything at 1x or with invalid scales', () => {
    expect(clampCenter({ x: 0.9, y: 0.1 }, 1)).toEqual({ x: 0.5, y: 0.5 });
    expect(clampCenter({ x: 0.9, y: 0.1 }, 0.5)).toEqual({ x: 0.5, y: 0.5 });
    expect(clampCenter({ x: 0.9, y: 0.1 }, NaN)).toEqual({ x: 0.5, y: 0.5 });
  });

  it('handles NaN centers and does not mutate its input', () => {
    const c = { x: NaN, y: 0.9 };
    expect(clampCenter(c, 2)).toEqual({ x: 0.5, y: 0.75 });
    expect(c.y).toBe(0.9);
  });
});

describe('viewportRect', () => {
  it('returns the visible content rectangle', () => {
    expect(viewportRect(IDENTITY_CAMERA)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(viewportRect({ scale: 2, center: { x: 0.75, y: 0.25 }, velocity: 0, zoomAmount: 1 })).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
    const r = viewportRect({ scale: 4, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 1 });
    expect(r).toEqual({ x: 0.375, y: 0.375, w: 0.25, h: 0.25 });
  });
});

// ---------------------------------------------------------------------------
// focusAt
// ---------------------------------------------------------------------------

describe('focusAt', () => {
  const track: FocusKey[] = [
    { t: 1, x: 0.2, y: 0.3 },
    { t: 2, x: 0.4, y: 0.35 },
    { t: 3, x: 0.7, y: 0.6 },
    { t: 4, x: 0.8, y: 0.2 },
  ];

  it('returns the focus for fixed zooms (even with a track) as a fresh object', () => {
    const z = zoom(0, 5, 2, 0.3, 0.7, { track });
    const f = focusAt(z, 2.5);
    expect(f).toEqual({ x: 0.3, y: 0.7 });
    expect(f).not.toBe(z.focus);
  });

  it('falls back to focus for follow zooms without a usable track', () => {
    expect(focusAt(zoom(0, 5, 2, 0.3, 0.7, { mode: 'follow' }), 1)).toEqual({ x: 0.3, y: 0.7 });
    expect(focusAt(zoom(0, 5, 2, 0.3, 0.7, { mode: 'follow', track: [] }), 1)).toEqual({ x: 0.3, y: 0.7 });
    const bad = [{ t: NaN, x: 0.1, y: 0.1 }] as FocusKey[];
    expect(focusAt(zoom(0, 5, 2, 0.3, 0.7, { mode: 'follow', track: bad }), 1)).toEqual({ x: 0.3, y: 0.7 });
  });

  it('sanitizes a broken focus', () => {
    const z = { ...zoom(0, 5, 2, 0, 0), focus: { x: NaN, y: 3 } };
    expect(focusAt(z, 1)).toEqual({ x: 0.5, y: 1 });
  });

  it('passes through every key and extrapolates constantly', () => {
    const z = zoom(0, 5, 2, 0.5, 0.5, { mode: 'follow', track });
    for (const k of track) {
      const f = focusAt(z, k.t);
      expect(f.x).toBeCloseTo(k.x, 12);
      expect(f.y).toBeCloseTo(k.y, 12);
    }
    expect(focusAt(z, -10)).toEqual({ x: 0.2, y: 0.3 });
    expect(focusAt(z, 100)).toEqual({ x: 0.8, y: 0.2 });
    expect(focusAt({ ...z, track: [{ t: 2, x: 0.9, y: 0.1 }] }, 0)).toEqual({ x: 0.9, y: 0.1 });
  });

  it('never overshoots the keys (monotone between neighbours) and stays in [0,1]', () => {
    const wild: FocusKey[] = [
      { t: 0, x: 0, y: 1 },
      { t: 0.25, x: 1, y: 0 },
      { t: 0.5, x: 1, y: 0 },
      { t: 0.6, x: 0, y: 1 },
      { t: 2, x: 0.02, y: 0.98 },
      { t: 2.1, x: 1.4, y: -0.3 }, // out of range keys are clamped
    ];
    const z = zoom(0, 3, 2, 0.5, 0.5, { mode: 'follow', track: wild });
    const clampedX = wild.map((k) => Math.min(1, Math.max(0, k.x)));
    for (let i = 0; i + 1 < wild.length; i++) {
      const lo = Math.min(clampedX[i], clampedX[i + 1]);
      const hi = Math.max(clampedX[i], clampedX[i + 1]);
      for (let u = 0; u <= 1; u += 0.01) {
        const f = focusAt(z, wild[i].t + (wild[i + 1].t - wild[i].t) * u);
        expect(f.x).toBeGreaterThanOrEqual(lo - 1e-12);
        expect(f.x).toBeLessThanOrEqual(hi + 1e-12);
        expect(f.y).toBeGreaterThanOrEqual(0);
        expect(f.y).toBeLessThanOrEqual(1);
      }
    }
  });

  it('is smooth (C1: no kinks) along the track', () => {
    const z = zoom(0, 5, 2, 0.5, 0.5, { mode: 'follow', track });
    const h = 1e-4;
    const slope = (t: number) => (focusAt(z, t + h).x - focusAt(z, t - h).x) / (2 * h);
    for (const k of track) {
      // left and right derivative at each key agree
      const left = (focusAt(z, k.t).x - focusAt(z, k.t - h).x) / h;
      const right = (focusAt(z, k.t + h).x - focusAt(z, k.t).x) / h;
      expect(Math.abs(left - right)).toBeLessThan(0.01);
    }
    // eases into the constant extrapolation
    expect(Math.abs(slope(1 + 2 * h))).toBeLessThan(0.01);
    expect(Math.abs(slope(4 - 2 * h))).toBeLessThan(0.01);
  });

  it('handles unsorted keys, duplicate times and invalid keys', () => {
    const shuffled = [track[2], track[0], { t: NaN, x: 0.5, y: 0.5 }, track[3], track[1]] as FocusKey[];
    const a = zoom(0, 5, 2, 0.5, 0.5, { mode: 'follow', track });
    const b = zoom(0, 5, 2, 0.5, 0.5, { mode: 'follow', track: shuffled });
    for (let t = 0; t < 5; t += 0.05) expect(focusAt(b, t)).toEqual(focusAt(a, t));
    const dup = zoom(0, 5, 2, 0.5, 0.5, { mode: 'follow', track: [{ t: 1, x: 0.1, y: 0.1 }, { t: 1, x: 0.3, y: 0.3 }, { t: 2, x: 0.3, y: 0.3 }] });
    expect(focusAt(dup, 1.5)).toEqual({ x: 0.3, y: 0.3 });
  });

  it('uses binary search on long tracks with identical results', () => {
    const long: FocusKey[] = [];
    for (let i = 0; i < 40; i++) long.push({ t: i * 0.25, x: 0.5 + 0.4 * Math.sin(i * 0.7), y: 0.5 + 0.4 * Math.cos(i * 0.3) });
    const z = zoom(0, 10, 2, 0.5, 0.5, { mode: 'follow', track: long });
    for (const k of long) {
      expect(focusAt(z, k.t).x).toBeCloseTo(k.x, 12);
      expect(focusAt(z, k.t).y).toBeCloseTo(k.y, 12);
    }
    // a window of keys around t gives the same value as the full track (the spline is local)
    for (let i = 3; i < 36; i++) {
      const t = long[i].t + 0.1;
      const local = zoom(0, 10, 2, 0.5, 0.5, { mode: 'follow', track: long.slice(i - 2, i + 4) });
      expect(focusAt(local, t).x).toBeCloseTo(focusAt(z, t).x, 12);
    }
  });

  it('notices in-place mutation of a track (no stale cache)', () => {
    const keys: FocusKey[] = [{ t: 0, x: 0.2, y: 0.2 }, { t: 1, x: 0.4, y: 0.4 }];
    const z = zoom(0, 2, 2, 0.5, 0.5, { mode: 'follow', track: keys });
    expect(focusAt(z, 5)).toEqual({ x: 0.4, y: 0.4 });
    keys[1].x = 0.9;
    expect(focusAt(z, 5)).toEqual({ x: 0.9, y: 0.4 });
    keys.push({ t: 3, x: 0.1, y: 0.1 });
    expect(focusAt(z, 5)).toEqual({ x: 0.1, y: 0.1 });
  });
});

// ---------------------------------------------------------------------------
// cameraAt — basics
// ---------------------------------------------------------------------------

describe('cameraAt basics', () => {
  it('is the identity without zooms, before, after and between segments', () => {
    const s = settings();
    expect(cameraAt([], 3, s)).toEqual(IDENTITY_CAMERA);
    expect(cameraAt([], 3, s)).not.toBe(IDENTITY_CAMERA);
    const zs = [zoom(2, 4, 2, 0.8, 0.2), zoom(10, 12, 3, 0.3, 0.3)];
    for (const t of [-5, 0, 1.99, 4.01, 4.5, 7, 9.99, 12.01, 50]) expect(cameraAt(zs, t, s), `t=${t}`).toEqual(IDENTITY_CAMERA);
    expect(cameraAt(zs, NaN, s)).toEqual(IDENTITY_CAMERA);
    expect(cameraAt(zs, Infinity, s)).toEqual(IDENTITY_CAMERA);
  });

  it('holds the segment scale and clamped focus between the transitions', () => {
    const s = settings();
    const zs = [zoom(1, 5, 2, 0.95, 0.4)];
    for (const t of [1.8, 2.5, 4.2]) {
      const c = cameraAt(zs, t, s);
      expect(c.scale).toBe(2);
      expect(c.center).toEqual({ x: 0.75, y: 0.4 });
      expect(c.zoomAmount).toBe(1);
      if (t > 1.85 && t < 4.15) expect(c.velocity).toBe(0);
    }
  });

  it('zooms in over [start, start+T] and out over [end-T, end] in log space', () => {
    const s = settings({ easing: 'linear', transition: 1 });
    const zs = [zoom(1, 5, 4, 0.5, 0.5)];
    expect(cameraAt(zs, 1, s).scale).toBeCloseTo(1, 12);
    expect(cameraAt(zs, 1.5, s).scale).toBeCloseTo(2, 12); // sqrt(4): halfway in log space
    expect(cameraAt(zs, 2, s).scale).toBeCloseTo(4, 12);
    expect(cameraAt(zs, 4, s).scale).toBeCloseTo(4, 12);
    expect(cameraAt(zs, 4.5, s).scale).toBeCloseTo(2, 12);
    expect(cameraAt(zs, 5 - 1e-9, s).scale).toBeCloseTo(1, 6);
    let prev = 1;
    for (let t = 1.01; t < 2; t += 0.01) {
      const v = cameraAt(zs, t, s).scale;
      expect(v).toBeGreaterThan(prev);
      prev = v;
    }
  });

  it('shortens the transition to half the segment for short segments', () => {
    const s = settings({ transition: 2 });
    const zs = [zoom(1, 1.6, 3, 0.5, 0.5)];
    expect(cameraAt(zs, 1.3, s).scale).toBeCloseTo(3, 12);
    expect(cameraAt(zs, 1.15, s).scale).toBeGreaterThan(1);
    expect(cameraAt(zs, 1.15, s).scale).toBeLessThan(3);
    const [phase] = zoomPhases(zs, s);
    expect(phase.transition).toBeCloseTo(0.3, 12);
    expect(phase.holdStart).toBeCloseTo(1.3, 12);
    expect(phase.holdEnd).toBeCloseTo(1.3, 12);
  });

  it('zooms about a fixed screen point: the region stays pinned while zooming in from 1x', () => {
    // Focus near the top-right corner at 2x → the target viewport is [0.5,1]x[0,0.5]; the homothety
    // mapping the full frame onto it fixes the top-right corner, so every intermediate viewport
    // keeps touching the right and top edges.
    for (const easing of EASINGS) {
      const s = settings({ easing });
      const zs = [zoom(1, 5, 2, 0.9, 0.1)];
      for (let t = 1; t <= 1.8; t += 0.02) {
        const r = viewportRect(cameraAt(zs, t, s));
        expect(r.x + r.w).toBeCloseTo(1, 9);
        expect(r.y).toBeCloseTo(0, 9);
      }
    }
    // Off-center target: the focus point keeps (nearly) its screen position early in the move and
    // reaches the screen center at full zoom.
    const s = settings();
    const zs = [zoom(1, 5, 2.5, 0.7, 0.4)];
    const screenPos = (t: number) => {
      const c = cameraAt(zs, t, s);
      return (0.7 - c.center.x) * c.scale + 0.5;
    };
    expect(screenPos(1)).toBeCloseTo(0.7, 12);
    expect(Math.abs(screenPos(1.15) - 0.7)).toBeLessThan(0.01);
    expect(screenPos(1.8)).toBeCloseTo(0.5, 9);
    let prev = screenPos(1);
    for (let t = 1.01; t <= 1.8; t += 0.01) {
      const p = screenPos(t);
      expect(p).toBeLessThanOrEqual(prev + 1e-12); // moves monotonically toward the center
      prev = p;
    }
  });

  it('keeps the viewport inside the content for random configurations', () => {
    const r = rng(42);
    for (let trial = 0; trial < 60; trial++) {
      const zs: ZoomSegment[] = [];
      let t = r() * 2;
      const count = 1 + Math.floor(r() * 12);
      for (let i = 0; i < count; i++) {
        const dur = 0.2 + r() * 4;
        const follow = r() < 0.3;
        const track: FocusKey[] = [];
        if (follow) for (let k = 0; k < 6; k++) track.push({ t: t + (k * dur) / 5, x: r(), y: r() });
        zs.push(zoom(t, t + dur, 1 + r() * 4, r(), r(), follow ? { mode: 'follow', track } : {}));
        t += dur + (r() < 0.5 ? r() * 0.8 : r() * 4);
      }
      const s = settings({ easing: EASINGS[trial % 4], transition: 0.15 + r() * 1.85 });
      const bad: number[] = [];
      for (let q = 0; q < t + 1; q += 0.037) {
        const c = cameraAt(zs, q, s);
        const r2 = viewportRect(c);
        const inside = r2.x >= -1e-9 && r2.y >= -1e-9 && r2.x + r2.w <= 1 + 1e-9 && r2.y + r2.h <= 1 + 1e-9;
        if (!(c.scale >= 1 && c.scale <= 5 && inside)) bad.push(q);
      }
      expect(bad, `trial ${trial}`).toEqual([]);
    }
  });

  it('reports velocity: 0 when static, high mid-transition, always within [0,1]', () => {
    const s = settings();
    const zs = [zoom(1, 5, 2, 0.75, 0.25)];
    expect(cameraAt(zs, 0.5, s).velocity).toBe(0);
    expect(cameraAt(zs, 3, s).velocity).toBe(0);
    let peak = 0;
    for (let t = 1; t <= 1.8; t += 0.005) peak = Math.max(peak, cameraAt(zs, t, s).velocity);
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThanOrEqual(1);
    // a gentle zoom moves less than a strong one
    const gentle = [zoom(1, 5, 1.2, 0.5, 0.5)];
    expect(cameraAt(gentle, 1.4, s).velocity).toBeLessThan(cameraAt(zs, 1.4, s).velocity);
    expect(cameraAt(gentle, 1.4, s).velocity).toBeGreaterThan(0);
  });

  it('reports zoomAmount = log(scale)/log(segment scale) during transitions', () => {
    for (const easing of EASINGS) {
      const s = settings({ easing });
      const zs = [zoom(1, 5, 3, 0.4, 0.6)];
      for (let t = 1; t <= 1.8; t += 0.05) {
        const c = cameraAt(zs, t, s);
        expect(c.zoomAmount).toBeCloseTo(Math.log(c.scale) / Math.log(3), 9);
      }
      expect(cameraAt(zs, 3, s).zoomAmount).toBe(1);
      expect(cameraAt(zs, 6, s).zoomAmount).toBe(0);
    }
    // a 1x segment never counts as zoomed
    expect(cameraAt([zoom(0, 4, 1, 0.9, 0.9)], 2, settings()).zoomAmount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// cameraAt — continuity
// ---------------------------------------------------------------------------

describe('cameraAt continuity', () => {
  const scenarios: Record<string, ZoomSegment[]> = {
    single: [zoom(1, 4, 2, 0.8, 0.3)],
    'unlinked pair': [zoom(1, 3, 2, 0.8, 0.2), zoom(6, 8, 2.5, 0.2, 0.8)],
    'linked pair (gap < 2T)': [zoom(1, 3, 2, 0.8, 0.2), zoom(3.6, 6, 2.5, 0.2, 0.8)],
    'back to back': [zoom(1, 3, 2, 0.8, 0.2), zoom(3, 5, 3, 0.25, 0.75), zoom(5, 7, 1.5, 0.5, 0.5)],
    'overlapping': [zoom(1, 4, 2, 0.8, 0.2), zoom(3, 6, 2.5, 0.2, 0.8)],
    'short segments': [zoom(1, 1.3, 2, 0.9, 0.1), zoom(1.3, 1.5, 3, 0.1, 0.9), zoom(2.4, 2.9, 2, 0.5, 0.5)],
    'gap exactly 2T': [zoom(1, 3, 2, 0.8, 0.2), zoom(4.6, 6, 2, 0.2, 0.8)],
    'follow + fixed chain': [
      zoom(1, 4, 2, 0.5, 0.5, {
        mode: 'follow',
        track: [{ t: 1, x: 0.2, y: 0.2 }, { t: 2, x: 0.6, y: 0.3 }, { t: 3, x: 0.7, y: 0.8 }, { t: 4, x: 0.9, y: 0.9 }],
      }),
      zoom(4.4, 7, 2.2, 0.1, 0.1),
      zoom(7.2, 9, 2, 0.5, 0.5, { mode: 'follow', track: [{ t: 6, x: 0.9, y: 0.1 }, { t: 9.5, x: 0.1, y: 0.9 }] }),
    ],
  };

  for (const [name, zs] of Object.entries(scenarios)) {
    for (const easing of EASINGS) {
      it(`${name} / ${easing}: no jumps (1 ms sweep + boundary check)`, () => {
        const s = settings({ easing, transition: 0.6 });
        // Legit per-ms motion is bounded by the steepest easing over the shortest transition.
        const fast = name === 'short segments' ? 8 : 1; // sub-0.2 s travels
        sweepContinuity(zs, s, 0, 10, (easing === 'cinematic' ? 0.02 : 0.012) * fast);
        expectContinuousAtBoundaries(zs, s);
      });
    }
  }

  it('is continuous for the shortest allowed transition and long transitions', () => {
    const zs = scenarios['back to back'];
    for (const transition of [0.15, 2]) {
      expectContinuousAtBoundaries(zs, settings({ transition }));
      expectContinuousAtBoundaries(zs, settings({ transition, easing: 'snappy' }));
    }
  });

  it('cuts instantly when the transition is 0 (by request) without crashing', () => {
    const s = settings({ transition: 0 });
    const zs = [zoom(1, 3, 2, 0.5, 0.5)];
    expect(cameraAt(zs, 0.999, s).scale).toBe(1);
    expect(cameraAt(zs, 1, s).scale).toBe(2);
    expect(cameraAt(zs, 2.999, s).scale).toBe(2);
    expect(cameraAt(zs, 3.001, s).scale).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// cameraAt — adjacent travel
// ---------------------------------------------------------------------------

describe('cameraAt adjacent travel', () => {
  it('travels directly between segments closer than 2T (never back to 1x)', () => {
    const s = settings({ transition: 0.8 });
    const zs = [zoom(1, 3, 2, 0.75, 0.3), zoom(4, 6, 2, 0.6, 0.6)]; // gap 1.0 < 1.6
    const phases = zoomPhases(zs, s);
    expect(phases[0].linkedNext).toBe(true);
    expect(phases[1].linkedPrev).toBe(true);
    // travel window: [3 - 0.4, 4 + 0.4]
    expect(phases[0].holdEnd).toBeCloseTo(2.6, 12);
    expect(phases[1].holdStart).toBeCloseTo(4.4, 12);
    let minScale = Infinity;
    for (let t = 2.6; t <= 4.4; t += 0.005) {
      const c = cameraAt(zs, t, s);
      minScale = Math.min(minScale, c.scale);
      expect(c.zoomAmount).toBe(1);
    }
    expect(minScale).toBeGreaterThan(1.5);
    expect(cameraAt(zs, 2.6, s)).toMatchObject({ scale: 2, center: { x: 0.75, y: 0.3 } });
    const end = cameraAt(zs, 4.4, s);
    expect(end.scale).toBeCloseTo(2, 12);
    expect(end.center.x).toBeCloseTo(0.6, 12);
    expect(end.center.y).toBeCloseTo(0.6, 12);
  });

  it('returns to 1x between segments at least 2T apart', () => {
    const s = settings({ transition: 0.8 });
    const zs = [zoom(1, 3, 2, 0.75, 0.3), zoom(4.6, 6, 2, 0.6, 0.6)]; // gap 1.6 == 2T
    expect(zoomPhases(zs, s)[0].linkedNext).toBe(false);
    expect(cameraAt(zs, 3.8, s)).toEqual(IDENTITY_CAMERA);
  });

  it('stays perfectly still between two identical neighbouring zooms', () => {
    const s = settings();
    const zs = [zoom(1, 3, 2.5, 0.3, 0.3), zoom(3.2, 6, 2.5, 0.3, 0.3)];
    for (let t = 1.81; t <= 5; t += 0.01) {
      const c = cameraAt(zs, t, s);
      expect(c.scale).toBeCloseTo(2.5, 12);
      expect(c.center.x).toBeCloseTo(0.3, 12);
      expect(c.velocity).toBeLessThan(1e-9);
    }
  });

  it('dips out a little when panning far, never below 1x', () => {
    const s = settings();
    const zs = [zoom(1, 3, 2, 0.95, 0.05), zoom(3, 5, 2, 0.05, 0.95)];
    let minScale = Infinity;
    for (let t = 2.6; t <= 3.4; t += 0.002) minScale = Math.min(minScale, cameraAt(zs, t, s).scale);
    expect(minScale).toBeLessThan(1.6);
    expect(minScale).toBeGreaterThan(1.1);
    // the pan + dip remains continuous and inside the content
    sweepContinuity(zs, s, 2.4, 3.6, 0.012);
    for (let t = 2.6; t <= 3.4; t += 0.01) expectViewportInside(cameraAt(zs, t, s));
  });

  it('does not undershoot a shallower destination that already gives enough context', () => {
    // 3x → 1.6x, 0.34 apart: the 1.6x view is wide enough, so the scale must fall monotonically
    // (no zoom-out-then-back-in bounce).
    for (const easing of EASINGS) {
      const s = settings({ easing });
      const zs = [zoom(0.5, 3, 3, 0.3, 0.3), zoom(3, 5.5, 1.6, 0.45, 0.6)];
      let prev = Infinity;
      for (let t = 2.6; t <= 3.4; t += 0.002) {
        const sc = cameraAt(zs, t, s).scale;
        expect(sc).toBeLessThanOrEqual(prev + 1e-12);
        expect(sc).toBeGreaterThanOrEqual(1.6 - 1e-9);
        prev = sc;
      }
    }
  });

  it('zooms out exactly to the context scale mid-way between equal far-apart zooms', () => {
    // 2x on opposite corners: centers (0.75,0.25) → (0.25,0.75), d = 0.707, sGeo = 2.
    const s = settings({ easing: 'linear' });
    const zs = [zoom(1, 3, 2, 0.9, 0.1), zoom(3, 5, 2, 0.1, 0.9)];
    const expected = 2 / (1 + 0.4 * Math.SQRT1_2 * 2);
    let minScale = Infinity;
    for (let t = 2.6; t <= 3.4; t += 0.0005) minScale = Math.min(minScale, cameraAt(zs, t, s).scale);
    expect(minScale).toBeCloseTo(expected, 4);
    expect(cameraAt(zs, 3, s).scale).toBeCloseTo(expected, 9); // the dip is centred
  });

  it('keeps a 1x neighbour wide while panning and never goes below 1x', () => {
    const s = settings();
    const zs = [zoom(1, 3, 1, 0.5, 0.5), zoom(3.2, 6, 2.5, 0.9, 0.9)];
    for (let t = 2.5; t <= 4; t += 0.005) {
      const c = cameraAt(zs, t, s);
      expect(c.scale).toBeGreaterThanOrEqual(1);
      expectViewportInside(c);
    }
    sweepContinuity(zs, s, 2, 4.5, 0.012);
  });

  it('blends different zoom levels in log space while travelling', () => {
    const s = settings({ easing: 'linear' });
    const zs = [zoom(1, 3, 1.5, 0.5, 0.5), zoom(3, 5, 4.5, 0.5, 0.5)]; // same focus → no dip
    const mid = (2.6 + 3.4) / 2;
    expect(cameraAt(zs, mid, s).scale).toBeCloseTo(Math.sqrt(1.5 * 4.5), 9);
  });
});

// ---------------------------------------------------------------------------
// cameraAt — cuts
// ---------------------------------------------------------------------------

function expectCameraClose(a: CameraState, b: CameraState): void {
  expect(a.scale).toBeCloseTo(b.scale, 9);
  expect(a.center.x).toBeCloseTo(b.center.x, 9);
  expect(a.center.y).toBeCloseTo(b.center.y, 9);
  expect(a.zoomAmount).toBeCloseTo(b.zoomAmount, 9);
}

describe('cameraAt with cuts', () => {
  const clip = (id: string, sourceStart: number, sourceEnd: number): Clip => ({ id, sourceStart, sourceEnd, speed: 1 });
  // Kept source [0,3.5) and [6,10).
  const clips = [clip('a', 0, 3.5), clip('b', 6, 10)];
  const s = settings();

  it('ignores a zoom that was cut out entirely (no travel toward it before the cut)', () => {
    const a = zoom(1, 3.4, 2, 0.8, 0.2);
    const b = zoom(3.8, 5.5, 2.5, 0.1, 0.9); // inside the cut
    // Without cut information A and B are linked and the camera pans toward B's off-screen focus.
    expect(cameraAt([a, b], 3.4, s).scale).toBeGreaterThan(1.2);
    for (const t of [2.5, 3, 3.3, 3.4, 3.49, 6, 7]) {
      expectCameraClose(cameraAt([a, b], t, s, clips), cameraAt([a], t, s));
    }
    expect(cameraAt([a, b], 3.4, s, clips).scale).toBeCloseTo(1, 9);
    expect(zoomPhases([a, b], s, clips).map((p) => p.segment)).toEqual([a]);
  });

  it('does not link across a cut that ends the travel before it arrives', () => {
    // Auto-zoom result on the fixture, then source 5..9.5 cut out: the second zoom is ~97 % hidden.
    const cut = [clip('a', 0, 5), clip('b', 9.5, 10)];
    const z1 = zoom(0.62, 4.67, 2, 0.8, 0.2);
    const z2 = zoom(5.62, 9.67, 2, 0.2, 0.8);
    expect(zoomPhases([z1, z2], s)[0].linkedNext).toBe(true);
    expect(zoomPhases([z1, z2], s, cut)[0].linkedNext).toBe(false);
    // Before the cut the camera zooms out on z1's focus instead of heading for z2's.
    expectCameraClose(cameraAt([z1, z2], 4.4, s, cut), cameraAt([z1], 4.4, s));
    expect(cameraAt([z1, z2], 4.99, s, cut).scale).toBeCloseTo(1, 9);
    // After the cut: what is left of z2 (the tail of its zoom-out).
    expectCameraClose(cameraAt([z1, z2], 9.6, s, cut), cameraAt([z2], 9.6, s));
  });

  it('keeps the link when the travel only skips a short cut and resumes', () => {
    const a = zoom(1, 3.4, 2, 0.8, 0.2);
    const b = zoom(3.6, 7, 2, 0.2, 0.8);
    const skip = [clip('a', 0, 3.5), clip('b', 3.55, 10)];
    expect(zoomPhases([a, b], s, skip)[0].linkedNext).toBe(true);
    expectCameraClose(cameraAt([a, b], 3.45, s, skip), cameraAt([a, b], 3.45, s));
    // A travel that starts inside the cut is invisible until it resumes: linked too.
    const span = zoom(1, 6.2, 2, 0.8, 0.2);
    const next = zoom(6.4, 9, 2, 0.2, 0.8);
    expect(zoomPhases([span, next], s, clips)[0].linkedNext).toBe(true);
  });

  it('without clips (or with an empty list) every zoom counts, and the plan follows clip edits', () => {
    const a = zoom(1, 3.4, 2, 0.8, 0.2);
    const b = zoom(3.8, 5.5, 2.5, 0.1, 0.9);
    const zs = [a, b];
    expectCameraClose(cameraAt(zs, 3.4, s, []), cameraAt(zs, 3.4, s));
    expect(cameraAt(zs, 3.4, s, clips).scale).toBeCloseTo(1, 9);
    // Same arrays, clip edited in place (cut undone) → plan rebuilt.
    const live = [clip('a', 0, 3.5), clip('b', 6, 10)];
    expect(cameraAt(zs, 3.4, s, live).scale).toBeCloseTo(1, 9);
    live[0].sourceEnd = 10;
    live.pop();
    expectCameraClose(cameraAt(zs, 3.4, s, live), cameraAt(zs, 3.4, s));
  });
});

// ---------------------------------------------------------------------------
// cameraAt — defensive input handling
// ---------------------------------------------------------------------------

describe('cameraAt defensive', () => {
  const sample = (zs: ZoomSegment[], s: CameraSettings) => {
    const out: CameraState[] = [];
    for (let t = 0; t <= 12; t += 0.013) out.push(cameraAt(zs, t, s));
    return out;
  };

  it('accepts unsorted input', () => {
    const s = settings();
    const a = zoom(1, 3, 2, 0.8, 0.2);
    const b = zoom(3.5, 6, 3, 0.2, 0.7);
    const c = zoom(8, 10, 1.6, 0.5, 0.9);
    expect(sample([c, a, b], s)).toEqual(sample([a, b, c], s));
  });

  it('ignores zero-length, inverted, non-finite and missing segments', () => {
    const s = settings();
    const good = [zoom(1, 3, 2, 0.8, 0.2), zoom(5, 7, 2, 0.3, 0.3)];
    const junk = [
      zoom(4, 4, 2, 0.5, 0.5),
      zoom(4.5, 4.2, 2, 0.5, 0.5),
      zoom(NaN, 5, 2, 0.5, 0.5),
      zoom(4, Infinity, 2, 0.5, 0.5),
      zoom(4, 4.4, NaN, 0.5, 0.5),
      null as unknown as ZoomSegment,
      undefined as unknown as ZoomSegment,
    ];
    expect(sample([junk[0], good[0], ...junk.slice(1, 4), good[1], ...junk.slice(4)], s)).toEqual(sample(good, s));
    expect(cameraAt(junk, 4.2, s)).toEqual(IDENTITY_CAMERA);
  });

  it('trims overlaps: the later segment starts where the earlier ends', () => {
    const s = settings();
    const a = zoom(1, 4, 2, 0.8, 0.2);
    const b = zoom(3, 6, 2.5, 0.2, 0.8);
    const contained = zoom(1.5, 2.5, 4, 0.5, 0.5);
    const trimmed = { ...b, start: 4 };
    expect(sample([a, b, contained], s)).toEqual(sample([a, trimmed], s));
    expect(zoomPhases([a, b], s)[1].start).toBe(4);
  });

  it('clamps scales into [1,5] and handles broken focus / settings', () => {
    const s = settings();
    expect(cameraAt([zoom(0, 4, 9, 0.5, 0.5)], 2, s).scale).toBe(5);
    expect(cameraAt([zoom(0, 4, 0.3, 0.9, 0.9)], 2, s)).toEqual(IDENTITY_CAMERA);
    const broken = { ...zoom(0, 4, 2, 0, 0), focus: { x: NaN, y: NaN } };
    expect(cameraAt([broken], 2, s).center).toEqual({ x: 0.5, y: 0.5 });
    // unknown easing / NaN transition fall back to sane defaults
    const zs = [zoom(1, 5, 2, 0.5, 0.5)];
    const weird = cameraAt(zs, 1.3, { easing: 'wobbly' as ZoomEasing, transition: NaN, motionBlur: false });
    expect(weird).toEqual(cameraAt(zs, 1.3, settings({ easing: 'smooth', transition: 0.8 })));
    expect(cameraAt(zs, 1.0001, settings({ transition: -1 })).scale).toBe(2);
    expect(cameraAt(zs, 3, settings({ transition: 100 })).scale).toBe(2); // T = duration / 2
  });
});

// ---------------------------------------------------------------------------
// cameraAt — determinism, caching, performance
// ---------------------------------------------------------------------------

describe('cameraAt determinism', () => {
  const build = (): ZoomSegment[] => {
    const r = rng(7);
    const zs: ZoomSegment[] = [];
    let t = 0.5;
    for (let i = 0; i < 30; i++) {
      const dur = 0.5 + r() * 3;
      const follow = i % 4 === 1;
      const track = follow ? [0, 1, 2, 3].map((k) => ({ t: t + (k * dur) / 3, x: r(), y: r() })) : undefined;
      zs.push({ id: `d${i}`, start: t, end: t + dur, scale: 1.2 + r() * 3, focus: { x: r(), y: r() }, mode: follow ? 'follow' : 'fixed', track });
      t += dur + r() * 2.5;
    }
    return zs;
  };

  it('gives identical results regardless of call order or array identity', () => {
    const zs = build();
    const s = settings({ easing: 'snappy' });
    const times: number[] = [];
    for (let t = 0; t < 90; t += 0.0517) times.push(t);
    const forward = times.map((t) => cameraAt(zs, t, s));
    const backward = [...times].reverse().map((t) => cameraAt(zs, t, s)).reverse();
    expect(backward).toEqual(forward);
    const r = rng(99);
    for (let i = 0; i < 500; i++) {
      const k = Math.floor(r() * times.length);
      const copy = zs.map((z) => ({ ...z, focus: { ...z.focus }, track: z.track?.map((p) => ({ ...p })) }));
      expect(cameraAt(i % 2 ? copy : zs, times[k], s)).toEqual(forward[k]);
    }
  });

  it('binary search over many segments matches a local evaluation', () => {
    // The camera at t only depends on neighbouring segments, so a small window (linear scan path)
    // must agree with the full list (binary-search path).
    const zs = build();
    const s = settings();
    for (let i = 2; i < zs.length - 2; i++) {
      const window = zs.slice(i - 2, i + 3);
      for (let t = zs[i].start - 0.3; t < zs[i].end + 0.3; t += 0.07) {
        expect(cameraAt(zs, t, s)).toEqual(cameraAt(window, t, s));
      }
    }
  });

  it('picks up in-place mutation of segments (no stale cache)', () => {
    const s = settings();
    const zs = [zoom(1, 3, 2, 0.5, 0.5)];
    expect(cameraAt(zs, 4, s).scale).toBe(1);
    zs[0].end = 6;
    expect(cameraAt(zs, 4, s).scale).toBe(2);
    zs[0].scale = 3;
    expect(cameraAt(zs, 4, s).scale).toBe(3);
    zs.push(zoom(6, 9, 2, 0.5, 0.5));
    expect(cameraAt(zs, 6.2, s).scale).toBeGreaterThan(1.9);
    expect(cameraAt(zs, 4, settings({ transition: 0.2 })).scale).toBe(3);
  });

  it('is fast enough for per-frame use', () => {
    const zs = build();
    const s = settings();
    let acc = 0;
    const start = performance.now();
    for (let i = 0; i < 100_000; i++) acc += cameraAt(zs, (i * 0.0009) % 90, s).scale;
    const ms = performance.now() - start;
    expect(acc).toBeGreaterThan(0);
    expect(ms).toBeLessThan(1500); // ~15 µs/call budget; typically far below
  });
});

// ---------------------------------------------------------------------------
// smoothTrack
// ---------------------------------------------------------------------------

describe('smoothTrack', () => {
  const noisy = (seed: number, n: number, fps: number, f: (t: number) => { x: number; y: number }, amp: number) => {
    const r = rng(seed);
    const keys: FocusKey[] = [];
    for (let i = 0; i < n; i++) {
      const t = i / fps;
      const p = f(t);
      keys.push({ t, x: p.x + (r() * 2 - 1) * amp, y: p.y + (r() * 2 - 1) * amp });
    }
    return keys;
  };

  it('handles empty, invalid and single-key input', () => {
    expect(smoothTrack([])).toEqual([]);
    expect(smoothTrack([{ t: NaN, x: 0.5, y: 0.5 }])).toEqual([]);
    expect(smoothTrack([{ t: 2, x: 1.5, y: -1 }])).toEqual([{ t: 2, x: 1, y: 0 }]);
    const short = smoothTrack([{ t: 0, x: 0.2, y: 0.2 }, { t: 0.1, x: 0.4, y: 0.4 }]);
    expect(short).toHaveLength(1);
    expect(short[0].x).toBeGreaterThan(0.2);
    expect(short[0].x).toBeLessThan(0.4);
  });

  it('removes jitter inside the dead-zone', () => {
    const keys = noisy(1, 60, 6, () => ({ x: 0.4, y: 0.6 }), 0.012);
    const out = smoothTrack(keys);
    for (const k of out) {
      expect(Math.abs(k.x - keys[0].x)).toBeLessThan(0.006);
      expect(Math.abs(k.y - keys[0].y)).toBeLessThan(0.006);
    }
    // a perfectly still track collapses to its two endpoints
    expect(smoothTrack(noisy(2, 60, 6, () => ({ x: 0.4, y: 0.6 }), 0))).toHaveLength(2);
  });

  it('follows large movements without lag (zero-phase filter)', () => {
    const ramp = (t: number) => ({ x: 0.1 + 0.08 * t, y: 0.8 - 0.06 * t });
    const out = smoothTrack(noisy(3, 61, 6, ramp, 0.004));
    const z = zoom(0, 10, 2, 0.5, 0.5, { mode: 'follow', track: out });
    for (let t = 2; t <= 8; t += 0.5) {
      const f = focusAt(z, t);
      // the dead-zone leash trails by at most its radius (3%) plus filter / noise residue
      expect(Math.abs(f.x - ramp(t).x)).toBeLessThan(0.04);
      expect(Math.abs(f.y - ramp(t).y)).toBeLessThan(0.04);
    }
    const step = (t: number) => (t < 3 ? { x: 0.2, y: 0.2 } : { x: 0.8, y: 0.7 });
    const stepped = smoothTrack(noisy(4, 60, 6, step, 0.005));
    expect(stepped[0].x).toBeCloseTo(0.2, 1);
    expect(stepped[stepped.length - 1].x).toBeGreaterThan(0.75);
    expect(stepped[stepped.length - 1].y).toBeGreaterThan(0.65);
  });

  it('decimates to at most 4 keys per second and keeps the time range', () => {
    const keys = noisy(5, 300, 30, (t) => ({ x: 0.5 + 0.4 * Math.sin(t), y: 0.5 + 0.4 * Math.cos(t * 1.3) }), 0.01);
    const out = smoothTrack(keys);
    const duration = keys[keys.length - 1].t - keys[0].t;
    expect(out.length).toBeLessThanOrEqual(Math.floor(duration * 4) + 1);
    expect(out[0].t).toBe(keys[0].t);
    expect(out[out.length - 1].t).toBe(keys[keys.length - 1].t);
    for (let i = 1; i < out.length; i++) expect(out[i].t - out[i - 1].t).toBeGreaterThanOrEqual(0.25 - 1e-9);
    for (const k of out) {
      expect(k.x).toBeGreaterThanOrEqual(0);
      expect(k.x).toBeLessThanOrEqual(1);
      expect(k.y).toBeGreaterThanOrEqual(0);
      expect(k.y).toBeLessThanOrEqual(1);
    }
  });

  it('rejects single-sample outliers', () => {
    const keys = noisy(6, 40, 6, () => ({ x: 0.3, y: 0.3 }), 0.005);
    keys[20] = { t: keys[20].t, x: 0.95, y: 0.95 };
    for (const k of smoothTrack(keys)) {
      expect(Math.abs(k.x - 0.3)).toBeLessThan(0.02);
      expect(Math.abs(k.y - 0.3)).toBeLessThan(0.02);
    }
  });

  it('sorts its input, clamps positions and merges duplicate timestamps', () => {
    const keys = noisy(7, 48, 6, (t) => ({ x: 0.2 + 0.1 * t, y: 0.5 }), 0.002);
    const shuffled = [...keys].sort((a, b) => Math.sin(a.t * 1000) - Math.sin(b.t * 1000));
    expect(smoothTrack(shuffled)).toEqual(smoothTrack(keys));
    const out = smoothTrack([{ t: 0, x: -1, y: 2 }, { t: 0, x: -1, y: 2 }, { t: 3, x: 2, y: -1 }]);
    for (const k of out) {
      expect(k.x).toBeGreaterThanOrEqual(0);
      expect(k.x).toBeLessThanOrEqual(1);
    }
    for (let i = 1; i < out.length; i++) expect(out[i].t).toBeGreaterThan(out[i - 1].t);
  });

  it('measures the dead-zone relative to the frame when a content size is given', () => {
    // 16:9 frame: a ±4.5% vertical wobble (normalized) is only ±2.5% of the frame's width.
    const wobble = (t: number) => ({ x: 0.5, y: 0.5 + 0.045 * Math.sign(Math.sin(t * 2)) });
    const keys = noisy(8, 60, 6, wobble, 0);
    const spread = (track: { y: number }[]) => Math.max(...track.map((k) => k.y)) - Math.min(...track.map((k) => k.y));
    expect(spread(smoothTrack(keys, { w: 1920, h: 1080 }))).toBeLessThan(0.01);
    expect(spread(smoothTrack(keys))).toBeGreaterThan(0.02);
  });

  it('produces a track that drives a smooth follow camera', () => {
    const raw = noisy(9, 120, 12, (t) => ({ x: 0.3 + 0.05 * t, y: 0.3 + 0.04 * t }), 0.02);
    const track = smoothTrack(raw, { w: 1920, h: 1080 });
    const zs = [zoom(0, 10, 2, 0.5, 0.5, { mode: 'follow', track })];
    sweepContinuity(zs, settings(), 0, 10, 0.012);
  });
});
