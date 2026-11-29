import { describe, expect, it } from 'vitest';
import {
  boundaryLookahead,
  clampOutputTime,
  clipAudioMuted,
  clipSourceToOutput,
  clipStartsInto,
  elementVolume,
  fitSize,
  isContiguous,
  locateSource,
  nextDiscontinuity,
} from '../../src/core/playback/clock';
import { LatestOnlyRunner } from '../../src/core/playback/coalesce';
import { DRIFT_SEEK, MediaFollower, type SyncedMedia } from '../../src/core/playback/follower';
import type { AudioSettings, Clip } from '../../src/core/types';

const clip = (sourceStart: number, sourceEnd: number, speed = 1, extra: Partial<Clip> = {}): Clip => ({
  id: `${sourceStart}-${sourceEnd}`,
  sourceStart,
  sourceEnd,
  speed,
  ...extra,
});
const audio = (patch: Partial<AudioSettings> = {}): AudioSettings => ({ volume: 1, muted: false, muteSpedUp: false, ...patch });

describe('clock: clip tables and mapping', () => {
  const clips = [clip(0, 4), clip(5.5, 10, 2), clip(10, 12, 0.5)];

  it('computes output starts into a reused array', () => {
    const out: number[] = [99, 99, 99, 99, 99];
    expect(clipStartsInto(clips, out)).toBe(out);
    expect(out).toEqual([0, 4, 6.25]);
    expect(clipStartsInto([], out)).toEqual([]);
  });

  it('maps source to output inside a clip, clamped to the clip', () => {
    expect(clipSourceToOutput(clips[1], 4, 7.5)).toBeCloseTo(5);
    expect(clipSourceToOutput(clips[1], 4, 3)).toBe(4); // before start
    expect(clipSourceToOutput(clips[1], 4, 11)).toBeCloseTo(6.25); // overshoot past the end
    expect(clipSourceToOutput(clips[2], 6.25, 11)).toBeCloseTo(8.25); // 0.5x: 1 s source = 2 s output
    expect(clipSourceToOutput(clip(0, 1, NaN), 0, 0.5)).toBeCloseTo(0.5); // invalid speed → 1x
  });

  it('detects contiguous clips and the next discontinuity', () => {
    expect(isContiguous(clips, 0)).toBe(false);
    expect(isContiguous(clips, 1)).toBe(true);
    expect(isContiguous(clips, 2)).toBe(false); // no next clip
    expect(nextDiscontinuity(clips, 0)).toBe(1);
    expect(nextDiscontinuity(clips, 1)).toBe(-1);
    const split = [clip(0, 3), clip(3, 6, 2), clip(6, 8), clip(9, 10)];
    expect(nextDiscontinuity(split, 0)).toBe(3);
    expect(nextDiscontinuity([], 0)).toBe(-1);
  });

  it('locates a source time in clips or cuts', () => {
    const out = { index: -2, inside: true };
    expect(locateSource(clips, 2, out)).toEqual({ index: 0, inside: true });
    expect(locateSource(clips, 4.5, out)).toEqual({ index: 1, inside: false }); // inside the cut
    expect(locateSource(clips, 5.5 - 1e-12, out)).toEqual({ index: 1, inside: true }); // float drift
    expect(locateSource(clips, 10, out)).toEqual({ index: 2, inside: true });
    expect(locateSource(clips, 12, out)).toEqual({ index: -1, inside: false });
    expect(locateSource(clips, NaN, out)).toEqual({ index: -1, inside: false });
  });

  it('looks ahead one display frame scaled by speed', () => {
    expect(boundaryLookahead(1)).toBeCloseTo(1 / 60);
    expect(boundaryLookahead(2)).toBeCloseTo(2 / 60);
    expect(boundaryLookahead(NaN)).toBeCloseTo(1 / 60);
  });

  it('clamps output times', () => {
    expect(clampOutputTime(-1, 5)).toBe(0);
    expect(clampOutputTime(NaN, 5)).toBe(0);
    expect(clampOutputTime(7, 5)).toBe(5);
    expect(clampOutputTime(Infinity, 5)).toBe(5);
    expect(clampOutputTime(3, 0)).toBe(0);
    expect(clampOutputTime(2.5, 5)).toBe(2.5);
  });
});

describe('clock: audio rules', () => {
  it('mutes per clip, globally and for sped-up clips when asked', () => {
    expect(clipAudioMuted(clip(0, 1), audio())).toBe(false);
    expect(clipAudioMuted(clip(0, 1, 1, { muted: true }), audio())).toBe(true);
    expect(clipAudioMuted(clip(0, 1), audio({ muted: true }))).toBe(true);
    expect(clipAudioMuted(clip(0, 1, 2), audio())).toBe(false);
    expect(clipAudioMuted(clip(0, 1, 2), audio({ muteSpedUp: true }))).toBe(true);
    expect(clipAudioMuted(clip(0, 1, 0.5), audio({ muteSpedUp: true }))).toBe(true);
    expect(clipAudioMuted(clip(0, 1, 1), audio({ muteSpedUp: true }))).toBe(false);
    expect(clipAudioMuted(undefined, audio())).toBe(false);
  });

  it('computes element volume clamped to 0..1', () => {
    expect(elementVolume(audio({ volume: 0.5 }), 1)).toBe(0.5);
    expect(elementVolume(audio({ volume: 0.5 }), 0.5)).toBe(0.25);
    expect(elementVolume(audio({ volume: 2 }), 1)).toBe(1); // >1 gain is export-only
    expect(elementVolume(audio({ volume: NaN }), 0.3)).toBeCloseTo(0.3);
    expect(elementVolume(undefined, -1)).toBe(0);
  });
});

describe('clock: fitSize', () => {
  it('fits the aspect into the viewport (letterbox / pillarbox)', () => {
    expect(fitSize({ w: 1000, h: 1000 }, { w: 1920, h: 1080 }, 4000)).toEqual({ w: 1000, h: 563 });
    expect(fitSize({ w: 1920, h: 500 }, { w: 1920, h: 1080 }, 4000)).toEqual({ w: 889, h: 500 });
    expect(fitSize({ w: 800, h: 1000 }, { w: 1080, h: 1920 }, 4000)).toEqual({ w: 563, h: 1000 });
  });

  it('caps the short side and never returns less than 2×2', () => {
    expect(fitSize({ w: 7680, h: 4320 }, { w: 1920, h: 1080 }, 2160)).toEqual({ w: 3840, h: 2160 });
    expect(fitSize({ w: 0, h: 0 }, { w: 1920, h: 1080 }, 2160)).toEqual({ w: 2, h: 2 });
    expect(fitSize({ w: NaN, h: 300 }, { w: 0, h: 0 }, 2160)).toEqual({ w: 2, h: 2 });
    const s = fitSize({ w: 1001, h: 777 }, { w: 1, h: 1 }, NaN);
    expect(s).toEqual({ w: 777, h: 777 });
  });
});

describe('LatestOnlyRunner', () => {
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
  };

  it('runs one task at a time and only the latest queued value', async () => {
    const ran: number[] = [];
    const gates: Array<ReturnType<typeof deferred>> = [];
    const latestFlags: boolean[] = [];
    const runner = new LatestOnlyRunner<number>(async (v, isLatest) => {
      ran.push(v);
      const g = deferred();
      gates.push(g);
      await g.promise;
      latestFlags.push(isLatest());
    });
    const done: number[] = [];
    const p1 = runner.request(1).then(() => done.push(1));
    const p2 = runner.request(2).then(() => done.push(2));
    const p3 = runner.request(3).then(() => done.push(3));
    expect(runner.busy).toBe(true);
    await Promise.resolve();
    expect(ran).toEqual([1]);
    gates[0].resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(ran).toEqual([1, 3]); // 2 was superseded by 3
    expect(done).toEqual([]); // nobody resolves before the latest finished
    gates[1].resolve();
    await Promise.all([p1, p2, p3]);
    expect(done.sort()).toEqual([1, 2, 3]);
    expect(latestFlags).toEqual([false, true]);
    expect(runner.busy).toBe(false);
  });

  it('keeps going after a failing task and reports it', async () => {
    const errors: unknown[] = [];
    const ran: number[] = [];
    const runner = new LatestOnlyRunner<number>(
      async (v) => {
        ran.push(v);
        if (v === 1) throw new Error('boom');
      },
      (e) => errors.push(e),
    );
    await runner.request(1);
    await runner.request(2);
    expect(ran).toEqual([1, 2]);
    expect(errors).toHaveLength(1);
  });

  it('cancel/dispose resolve waiters and ignore further requests', async () => {
    const g = deferred();
    const runner = new LatestOnlyRunner<number>(() => g.promise);
    const a = runner.request(1);
    const b = runner.request(2);
    runner.dispose();
    await Promise.all([a, b]); // must not hang
    await runner.request(3); // disposed: resolves immediately
    g.resolve();
  });
});

class FakeMedia implements SyncedMedia {
  currentTime = 0;
  playbackRate = 1;
  duration = 10;
  paused = true;
  seeking = false;
  ended = false;
  seeks: number[] = [];
  plays = 0;
  pauses = 0;
  constructor() {
    const self = this;
    let t = 0;
    Object.defineProperty(this, 'currentTime', {
      get: () => t,
      set: (v: number) => {
        t = v;
        self.seeks.push(v);
      },
    });
  }
  play(): Promise<void> {
    this.plays++;
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.pauses++;
    this.paused = true;
  }
}

describe('MediaFollower', () => {
  it('seeks ahead by the seek latency on large drift, with a cooldown', () => {
    let now = 1000;
    const m = new FakeMedia();
    let captured = 0;
    const f = new MediaFollower(m, () => now, () => captured++);
    m.paused = false;
    f.follow(3, 1, true); // 3 s off
    expect(m.seeks).toHaveLength(1);
    expect(m.seeks[0]).toBeGreaterThan(3); // lands ahead to compensate for the seek time
    expect(m.seeks[0]).toBeLessThan(3.6);
    expect(captured).toBe(1);
    // Within the cooldown no second seek even if still off.
    now += 50;
    f.follow(5, 1, true);
    expect(m.seeks).toHaveLength(1);
    now += 500;
    f.follow(5, 1, true);
    expect(m.seeks).toHaveLength(2);
  });

  it('nudges playbackRate for small drift and restores it when in sync', () => {
    const m = new FakeMedia();
    const f = new MediaFollower(m, () => 0);
    m.paused = false;
    (m as { currentTime: number }).currentTime = 2.05; // 50 ms ahead
    m.seeks.length = 0;
    f.follow(2, 2, true);
    expect(m.seeks).toHaveLength(0);
    expect(m.playbackRate).toBeLessThan(2);
    expect(m.playbackRate).toBeGreaterThan(2 * 0.93);
    f.follow(2.05, 2, true);
    expect(m.playbackRate).toBe(2);
    expect(DRIFT_SEEK).toBeGreaterThan(0.05);
  });

  it('starts a paused element while following and pauses outside its range', () => {
    const m = new FakeMedia();
    const f = new MediaFollower(m, () => 0);
    f.follow(0, 1, true);
    expect(m.plays).toBe(1);
    f.follow(12, 1, true); // past the webcam recording: hold the last frame, paused
    expect(m.paused).toBe(true);
    expect(m.seeks[m.seeks.length - 1]).toBeCloseTo(10 - 1e-3);
    f.follow(-2, 1, true); // before it starts: first frame
    expect(m.seeks[m.seeks.length - 1]).toBe(0);
  });

  it('paused: seeks once per new target, never in a loop', () => {
    const m = new FakeMedia();
    const f = new MediaFollower(m, () => 0);
    f.follow(4, 1, false);
    expect(m.seeks).toEqual([4]);
    // A browser that snaps currentTime to a frame boundary must not trigger re-seeks.
    Object.defineProperty(m, 'currentTime', { value: 3.98, writable: true });
    f.follow(4, 1, false);
    f.follow(4.001, 1, false);
    expect(m.seeks).toEqual([4]);
    f.markHeld(6);
    f.follow(6, 1, false);
    expect(m.seeks).toEqual([4]);
  });

  it('measures seek latency from notifySeeked', () => {
    let now = 0;
    const m = new FakeMedia();
    const f = new MediaFollower(m, () => now);
    m.paused = false;
    f.follow(5, 1, true);
    now += 400;
    f.notifySeeked();
    expect(f.latency).toBeGreaterThan(0.1);
    f.notifySeeked(); // no seek in flight: ignored
    expect(f.latency).toBeLessThan(0.4);
  });

  it('clamps invalid rates', () => {
    const m = new FakeMedia();
    const f = new MediaFollower(m, () => 0);
    m.paused = false;
    f.follow(0, NaN, true);
    expect(m.playbackRate).toBe(1);
    f.follow(0, 100, true);
    expect(m.playbackRate).toBe(16);
  });
});
