import { describe, expect, it } from 'vitest';
import { workerCountFor } from '../../src/core/analysis/autozoom';
import type { SamplingPlan } from '../../src/core/analysis/sampler';

const plan = (span: number, keyframeLag: number): SamplingPlan => ({ t0: 0, step: 1 / 6, count: Math.ceil(span * 6), end: span, keyframeLag });

describe('workerCountFor (parallel auto-zoom analysis)', () => {
  it('keeps short videos and unknown key frames on one worker', () => {
    expect(workerCountFor(plan(45, 1), 4, 8)).toBe(1);
    expect(workerCountFor(plan(300, Infinity), 4, 8)).toBe(1);
    expect(workerCountFor(plan(300, NaN), 4, 8)).toBe(1);
    expect(workerCountFor(plan(300, 2), 1, 8)).toBe(1);
  });

  it('uses one worker per spare core for long videos with dense key frames', () => {
    expect(workerCountFor(plan(300, 2), 4, 4)).toBe(3);
    expect(workerCountFor(plan(300, 2), 4, 16)).toBe(4);
    expect(workerCountFor(plan(90, 2), 4, 8)).toBe(3);
    expect(workerCountFor(plan(300, 2), 4, 2)).toBe(1);
  });

  it('has no cliff at a 10 s GOP: a lag just over 10 s stays parallel', () => {
    // OBS/x264 defaults (250 frames at 25 fps) measure ~10.0008 s.
    expect(workerCountFor(plan(300, 10.0008), 4, 4)).toBe(3);
    expect(workerCountFor(plan(300, 10), 4, 4)).toBe(workerCountFor(plan(300, 10.0008), 4, 4));
    expect(workerCountFor(plan(300, 15), 4, 4)).toBe(3);
  });

  it('grows chunks with the key-frame lag and falls back to one worker when they would not fit', () => {
    // 60 s lag → chunks of at least 180 s.
    expect(workerCountFor(plan(300, 60), 4, 8)).toBe(1);
    expect(workerCountFor(plan(400, 60), 4, 8)).toBe(2);
    // A single key frame at the start (lag ≈ most of the video) → one worker.
    expect(workerCountFor(plan(600, 570), 4, 8)).toBe(1);
  });
});
