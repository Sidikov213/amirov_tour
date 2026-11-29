import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../src/core/defaults';
import { getOutputSize } from '../../src/core/render/layout';
import { mixPlanes, planSoundtrack, SegmentResampler, type AudioSegmentPlan } from '../../src/core/export/audio';
import { GifWriter, PaletteMapper } from '../../src/core/export/gif';
import { fileNameFor, slugify, transliterate } from '../../src/core/export/naming';
import { ProgressReporter } from '../../src/core/export/progress';
import {
  cameraMotionFraction,
  estimateGifBytes,
  estimateVideoBytes,
  frameCount,
  gifExportSize,
  gifFrameDelayMs,
  imageExportSize,
  maxVideoResolution,
  nativeShortSide,
  sanitizeGifFps,
  sanitizeGifWidth,
  videoExportSize,
} from '../../src/core/export/sizing';
import type { AudioSettings, Clip, ExportProgress, Project } from '../../src/core/types';

const FHD = { w: 1920, h: 1080 };
const audio = (p: Partial<AudioSettings> = {}): AudioSettings => ({ volume: 1, muted: false, muteSpedUp: true, ...p });
const clip = (sourceStart: number, sourceEnd: number, speed = 1, muted?: boolean): Clip => ({ id: `c${sourceStart}`, sourceStart, sourceEnd, speed, muted });

describe('naming', () => {
  it('transliterates Cyrillic and folds accents', () => {
    expect(transliterate('Привет, Мир')).toBe('privet, mir');
    expect(transliterate('Щука ёж')).toBe('shchuka yozh');
    expect(transliterate('Café Straße')).toBe('cafe strasse');
  });

  it('slugifies to safe ASCII', () => {
    expect(slugify('  Демо: новый релиз!  ')).toBe('demo-novyy-reliz');
    expect(slugify('My  Demo / v2.0')).toBe('my-demo-v2-0');
    expect(slugify('日本語')).toBe('');
    const long = slugify('word '.repeat(40));
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith('-')).toBe(false);
  });

  it('builds dated file names with a fallback', () => {
    const d = new Date(2026, 10, 29);
    expect(fileNameFor('My demo', 'mp4', d)).toBe('my-demo-2026-11-29.mp4');
    expect(fileNameFor('Запись экрана', '.webm', d)).toBe('zapis-ekrana-2026-11-29.webm');
    expect(fileNameFor('', 'gif', d)).toBe('glint-export-2026-11-29.gif');
    expect(fileNameFor('🙂🙂', 'png', d)).toBe('glint-export-2026-11-29.png');
  });
});

describe('sizing', () => {
  const s = defaultSettings('video'); // padding 0.08, aspect auto

  it('computes the 1:1 short side from the layout', () => {
    // Content height 1080 needs output short = 1080 / (1 - 2·0.08).
    expect(nativeShortSide(s, FHD)).toBeCloseTo(1080 / 0.84, 0);
  });

  it('caps video resolution to avoid upscaling and keeps even dims', () => {
    expect(maxVideoResolution(s, FHD)).toBe('1440p');
    const at720 = videoExportSize(s, FHD, '720p');
    expect(Math.min(at720.w, at720.h)).toBe(720);
    const at4k = videoExportSize(s, FHD, '2160p');
    expect(Math.min(at4k.w, at4k.h)).toBe(1440);
    for (const sz of [at720, at4k]) {
      expect(sz.w % 2).toBe(0);
      expect(sz.h % 2).toBe(0);
    }
    // A 4K source can go to 2160p.
    const uhd = videoExportSize(s, { w: 3840, h: 2160 }, '2160p');
    expect(Math.min(uhd.w, uhd.h)).toBe(2160);
    // Tiny sources still export at 720p minimum.
    expect(Math.min(...Object.values(videoExportSize(s, { w: 640, h: 360 }, '1080p')))).toBe(720);
  });

  it('limits the long side for ultra-wide layouts', () => {
    const wide = videoExportSize(s, { w: 7680, h: 2160 }, '2160p');
    expect(Math.max(wide.w, wide.h)).toBeLessThanOrEqual(4096);
    expect(wide.w % 2 + wide.h % 2).toBe(0);
  });

  it('honours fixed aspects', () => {
    const sq = videoExportSize({ ...s, aspect: '1:1' }, FHD, '1080p');
    expect(sq).toEqual({ w: 1080, h: 1080 });
    const portrait = videoExportSize({ ...s, aspect: '9:16' }, FHD, '1080p');
    expect(portrait.w).toBe(1080);
    expect(portrait.h).toBe(1920);
  });

  it('sizes GIFs by width', () => {
    expect(sanitizeGifWidth(undefined)).toBe(720);
    expect(sanitizeGifWidth(721)).toBe(722);
    expect(sanitizeGifWidth(5)).toBe(120);
    const g = gifExportSize(s, FHD, 720);
    expect(g.w).toBe(720);
    expect(g.h % 2).toBe(0);
    const ref = getOutputSize(s, FHD, 1080);
    expect(g.w / g.h).toBeCloseTo(ref.w / ref.h, 1);
    expect(sanitizeGifFps(undefined)).toBe(15);
    expect(sanitizeGifFps(100)).toBe(30);
  });

  it('sizes stills from the source and scale', () => {
    const img = defaultSettings('image');
    const base = imageExportSize(img, FHD, 1);
    const x2 = imageExportSize(img, FHD, 2);
    expect(Math.min(base.w, base.h)).toBe(1350); // 1080 / (1 - 2·0.1)
    expect(Math.min(x2.w, x2.h)).toBe(2700);
    expect(Math.max(imageExportSize(img, { w: 3840, h: 2160 }, 3).w, 0)).toBeLessThanOrEqual(8192);
    expect(Math.min(...Object.values(imageExportSize(img, { w: 200, h: 100 }, 1)))).toBe(480);
  });

  it('counts frames and diffuses GIF delays', () => {
    expect(frameCount(10, 30)).toBe(300);
    expect(frameCount(0, 30)).toBe(0);
    expect(frameCount(NaN, 30)).toBe(0);
    expect(frameCount(0.001, 30)).toBe(1);
    let total = 0;
    for (let i = 0; i < 150; i++) total += gifFrameDelayMs(i, 15);
    expect(total).toBe(10000);
    expect(gifFrameDelayMs(0, 15)).toBeGreaterThanOrEqual(60);
  });

  it('estimates sizes monotonically', () => {
    const base = { size: { w: 1280, h: 720 }, duration: 10, fps: 30, quality: 'high' as const, videoCodec: 'avc', audioCodec: null, motionFraction: 0.2 };
    const hi = estimateVideoBytes(base);
    expect(hi).toBeGreaterThan(100_000);
    expect(estimateVideoBytes({ ...base, quality: 'low' })).toBeLessThan(hi);
    expect(estimateVideoBytes({ ...base, audioCodec: 'aac' })).toBeGreaterThan(hi);
    expect(estimateVideoBytes({ ...base, duration: 0 })).toBe(0);
    expect(estimateGifBytes({ w: 720, h: 404 }, 150, 0.2)).toBeGreaterThan(estimateGifBytes({ w: 720, h: 404 }, 150, 0));
  });

  it('measures camera motion', () => {
    const p = {
      clips: [clip(0, 10)],
      zooms: [{ id: 'z', start: 1, end: 4, scale: 2, focus: { x: 0.5, y: 0.5 }, mode: 'fixed' }],
      settings: s,
    } as unknown as Project;
    expect(cameraMotionFraction(p)).toBeCloseTo(0.16, 5);
    expect(cameraMotionFraction({ ...p, clips: [] })).toBe(0);
  });
});

describe('soundtrack plan', () => {
  it('rounds frames from cumulative time (no drift) and sets gains', () => {
    const clips = [clip(0, 1.00001), clip(2, 3, 2), clip(3, 4, 1, true), clip(4, 5)];
    const plan = planSoundtrack(clips, audio(), 48000);
    expect(plan.segments.map((s) => s.gain)).toEqual([1, 0, 0, 1]);
    const sum = plan.segments.reduce((a, s) => a + s.frames, 0);
    expect(sum).toBe(plan.totalFrames);
    expect(plan.totalFrames).toBe(Math.round((1.00001 + 0.5 + 1 + 1) * 48000));
    expect(plan.audible).toBe(true);
  });

  it('keeps sped-up audio when muteSpedUp is off and clamps volume', () => {
    const plan = planSoundtrack([clip(0, 2, 2)], audio({ muteSpedUp: false, volume: 5 }), 48000);
    expect(plan.segments[0].gain).toBe(2);
    expect(plan.segments[0].frames).toBe(48000);
  });

  it('is inaudible when muted', () => {
    expect(planSoundtrack([clip(0, 2)], audio({ muted: true }), 48000).audible).toBe(false);
  });

  it('joins contiguous clips without fades, fades at cuts', () => {
    const plan = planSoundtrack([clip(0, 1), clip(1, 2), clip(3, 4)], audio(), 48000);
    expect(plan.segments[0].fadeOut).toBe(false);
    expect(plan.segments[1].fadeIn).toBe(false);
    expect(plan.segments[1].fadeOut).toBe(true);
    expect(plan.segments[2].fadeIn).toBe(true);
  });
});

const seg = (p: Partial<AudioSegmentPlan>): AudioSegmentPlan => ({
  sourceStart: 0,
  sourceEnd: 1,
  speed: 1,
  gain: 1,
  frames: 100,
  fadeIn: false,
  fadeOut: false,
  ...p,
});

/** Run a resampler over `src` pushed in chunks of `chunk` frames, collecting all output. */
function runResampler(r: SegmentResampler, src: Float32Array, chunk: number, startPos = 0, frames = 0): Float32Array {
  const out = new Float32Array(frames);
  let pos = 0;
  for (let i = 0; i < src.length; i += chunk) {
    const part = src.subarray(i, Math.min(src.length, i + chunk));
    r.push([part], startPos + i, part.length);
    pos += r.pull([out], pos, out.length - pos);
  }
  r.end();
  pos += r.pull([out], pos, out.length - pos);
  expect(pos).toBe(frames);
  return out;
}

describe('SegmentResampler', () => {
  const ramp = (n: number): Float32Array => Float32Array.from({ length: n }, (_, i) => i / 1000);

  it('copies exactly at speed 1 / equal rates, across chunk boundaries', () => {
    const src = ramp(500);
    const out = runResampler(new SegmentResampler(seg({ frames: 300 }), 1, 48000, 48000), src, 37, 0, 300);
    for (let i = 0; i < 300; i++) expect(out[i]).toBeCloseTo(i / 1000, 6);
  });

  it('aligns a first chunk that starts before the segment', () => {
    const src = ramp(500);
    // The source chunk starts 100 frames before sourceStart: output[0] must be src[100].
    const out = runResampler(new SegmentResampler(seg({ frames: 200 }), 1, 48000, 48000), src, 64, -100, 200);
    expect(out[0]).toBeCloseTo(0.1, 6);
    expect(out[199]).toBeCloseTo(0.299, 6);
  });

  const tone = (hz: number, rate: number, seconds: number, amp = 0.5): Float32Array =>
    Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));
  /** Frequency from upward zero crossings in out[from, to). */
  const pitchOf = (out: Float32Array, rate: number, from: number, to: number): number => {
    let first = -1;
    let last = -1;
    let n = 0;
    for (let i = from + 1; i < to; i++) {
      if (out[i - 1] < 0 && out[i] >= 0) {
        if (first < 0) first = i;
        last = i;
        n++;
      }
    }
    return ((n - 1) * rate) / (last - first);
  };
  const rms = (a: Float32Array, from: number, to: number): number => {
    let e = 0;
    for (let i = from; i < to; i++) e += a[i] * a[i];
    return Math.sqrt(e / (to - from));
  };

  it.each([
    [2, 48000, 48000],
    [0.5, 48000, 48000],
    [1.5, 44100, 48000],
    [4, 48000, 48000],
    [0.25, 48000, 44100],
  ])('speed %s (%i → %i Hz) changes the tempo but keeps the pitch (like preservesPitch in the preview)', (speed, srcRate, outRate) => {
    const srcSeconds = 1;
    const frames = Math.round((srcSeconds / speed) * outRate);
    const src = tone(440, srcRate, srcSeconds + 0.1);
    const out = runResampler(new SegmentResampler(seg({ frames, speed }), 1, srcRate, outRate), src, 1024, 0, frames);
    const from = Math.round(0.05 * outRate);
    const to = frames - Math.round(0.05 * outRate);
    expect(pitchOf(out, outRate, from, to)).toBeCloseTo(440, -1); // ±5 Hz (tape-style would be 440 · speed)
    expect(rms(out, from, to)).toBeGreaterThan(0.5 * Math.SQRT1_2 * 0.93);
    expect(rms(out, from, to)).toBeLessThan(0.5 * Math.SQRT1_2 * 1.07);
  });

  it('time-stretched audio stays in sync: a burst at source 0.6 s plays at output 0.3 s at 2x', () => {
    const rate = 48000;
    const src = new Float32Array(rate * 1.1);
    const burst = tone(1000, rate, 0.02, 0.8);
    src.set(burst, Math.round(0.6 * rate));
    const frames = rate / 2;
    const out = runResampler(new SegmentResampler(seg({ frames, speed: 2 }), 1, rate, rate), src, 777, 0, frames);
    let peak = 0;
    for (let i = 1; i < frames; i++) if (Math.abs(out[i]) > Math.abs(out[peak])) peak = i;
    expect(Math.abs(peak / rate - 0.31)).toBeLessThan(0.02);
    // Stereo planes are stretched identically.
    const L = tone(440, rate, 1.1);
    const r2 = new SegmentResampler(seg({ frames, speed: 2 }), 2, rate, rate);
    const oL = new Float32Array(frames);
    const oR = new Float32Array(frames);
    let pos = 0;
    for (let i = 0; i < L.length; i += 1000) {
      const part = L.subarray(i, Math.min(L.length, i + 1000));
      r2.push([part, part], i, part.length);
      pos += r2.pull([oL, oR], pos, frames - pos);
    }
    r2.end();
    pos += r2.pull([oL, oR], pos, frames - pos);
    expect(pos).toBe(frames);
    expect(Array.from(oL)).toEqual(Array.from(oR));
  });

  it('resamples 44.1k → 48k', () => {
    const src = ramp(441);
    const out = runResampler(new SegmentResampler(seg({ frames: 480 }), 1, 44100, 48000), src, 100, 0, 480);
    // Output frame 240 is at 5 ms → source position 220.5.
    expect(out[240]).toBeCloseTo(0.2205, 5);
  });

  it('pads with silence when the source runs out, and fills gaps', () => {
    const src = new Float32Array(50).fill(0.5);
    const out = runResampler(new SegmentResampler(seg({ frames: 100 }), 1, 48000, 48000), src, 50, 0, 100);
    expect(out[10]).toBeCloseTo(0.5, 6);
    expect(out[99]).toBe(0);

    const r = new SegmentResampler(seg({ frames: 300 }), 1, 48000, 48000);
    const o = new Float32Array(300);
    let pos = 0;
    r.push([new Float32Array(100).fill(0.25)], 0, 100);
    pos += r.pull([o], pos, 300);
    r.push([new Float32Array(100).fill(0.75)], 200, 100); // 100-frame hole
    pos += r.pull([o], pos, 300 - pos);
    r.end();
    pos += r.pull([o], pos, 300 - pos);
    expect(pos).toBe(300);
    expect(o[50]).toBeCloseTo(0.25, 6);
    expect(o[150]).toBe(0);
    expect(o[250]).toBeCloseTo(0.75, 6);
  });

  it('applies gain, clipping and de-click fades', () => {
    const src = new Float32Array(1000).fill(0.8);
    const r = new SegmentResampler(seg({ frames: 1000, gain: 2, fadeIn: true, fadeOut: true }), 1, 48000, 48000);
    const out = runResampler(r, src, 256, 0, 1000);
    expect(out[0]).toBeLessThan(0.05); // fading in
    expect(out[500]).toBe(1); // 1.6 clipped
    expect(out[999]).toBeLessThan(0.05); // fading out
  });
});

describe('mixPlanes', () => {
  it('duplicates mono, averages to mono, downmixes 5.1', () => {
    const a = Float32Array.of(1, 0.5);
    const b = Float32Array.of(0, 0.5);
    const L = new Float32Array(2);
    const R = new Float32Array(2);
    mixPlanes([a], 1, [L, R], 2, 2);
    expect(Array.from(R)).toEqual([1, 0.5]);
    const M = new Float32Array(2);
    mixPlanes([a, b], 2, [M], 1, 2);
    expect(Array.from(M)).toEqual([0.5, 0.5]);
    const ch = Array.from({ length: 6 }, () => Float32Array.of(0));
    ch[2][0] = 1; // center only
    mixPlanes(ch, 6, [L, R], 2, 1);
    expect(L[0]).toBeCloseTo(R[0], 6);
    expect(L[0]).toBeGreaterThan(0.2);
  });
});

/** Minimal GIF parser: counts image descriptors, reads GCE delays/flags and the loop extension. */
function parseGif(bytes: Uint8Array): { width: number; height: number; frames: number; delays: number[]; transparentFrames: number; loops: boolean } {
  const hdr = String.fromCharCode(...bytes.subarray(0, 6));
  expect(hdr).toBe('GIF89a');
  const width = bytes[6] | (bytes[7] << 8);
  const height = bytes[8] | (bytes[9] << 8);
  let p = 13;
  if (bytes[10] & 0x80) p += 3 * (1 << ((bytes[10] & 7) + 1));
  const delays: number[] = [];
  let frames = 0;
  let transparentFrames = 0;
  let loops = false;
  const skipSubBlocks = (): void => {
    while (bytes[p] !== 0) p += bytes[p] + 1;
    p++;
  };
  while (p < bytes.length) {
    const b = bytes[p++];
    if (b === 0x3b) break;
    if (b === 0x21) {
      const label = bytes[p++];
      if (label === 0xf9) {
        const packed = bytes[p + 1];
        delays.push(bytes[p + 2] | (bytes[p + 3] << 8));
        if (packed & 1) transparentFrames++;
        p += bytes[p] + 1;
        skipSubBlocks();
      } else {
        if (label === 0xff && String.fromCharCode(...bytes.subarray(p + 1, p + 12)) === 'NETSCAPE2.0') loops = true;
        skipSubBlocks();
      }
    } else if (b === 0x2c) {
      frames++;
      const packed = bytes[p + 8];
      p += 9;
      if (packed & 0x80) p += 3 * (1 << ((packed & 7) + 1));
      p++; // LZW min code size
      skipSubBlocks();
    } else {
      throw new Error(`bad block 0x${b.toString(16)} at ${p - 1}`);
    }
  }
  return { width, height, frames, delays, transparentFrames, loops };
}

describe('GIF', () => {
  const W = 64;
  const H = 36;
  const gradient = (shift: number): Uint8ClampedArray => {
    const d = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        d[o] = (x * 4 + shift) & 255;
        d[o + 1] = y * 7;
        d[o + 2] = 128;
        d[o + 3] = 255;
      }
    }
    return d;
  };

  it('maps to the nearest palette entry', () => {
    const m = new PaletteMapper();
    m.setPalette([[0, 0, 0], [255, 255, 255], [255, 0, 0]]);
    const px = Uint8ClampedArray.of(250, 250, 250, 255, 10, 5, 0, 255, 200, 30, 20, 255);
    const out = new Uint8Array(3);
    m.map(px, 3, out, false);
    expect(Array.from(out)).toEqual([1, 0, 2]);
  });

  it('writes a valid looping animation with delta frames and stable palettes', () => {
    const g = new GifWriter(W, H);
    const still = gradient(0);
    for (let i = 0; i < 5; i++) g.addFrame(still, gifFrameDelayMs(i, 15));
    const moved = gradient(0);
    moved.fill(255, 0, W * 4 * 4); // a white bar appears at the top
    g.addFrame(moved, gifFrameDelayMs(5, 15));
    const bytes = g.finish();
    const info = parseGif(bytes);
    expect(info).toMatchObject({ width: W, height: H, frames: 6, loops: true });
    expect(info.transparentFrames).toBeGreaterThanOrEqual(4);
    expect(info.delays.reduce((a, b) => a + b, 0)).toBe(40); // 6 frames at 15 fps = 0.4 s
    expect(g.paletteBuilds).toBeLessThanOrEqual(2);
  });

  it('rebuilds the palette on a scene change', () => {
    const g = new GifWriter(W, H, { dither: false });
    const gray = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < gray.length; i += 4) gray[i] = gray[i + 1] = gray[i + 2] = (i / 4) % 64, gray[i + 3] = 255;
    g.addFrame(gray, 100);
    const red = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < red.length; i += 4) red[i] = 128 + ((i / 4) % 128), red[i + 3] = 255;
    g.addFrame(red, 100);
    expect(g.paletteBuilds).toBe(2);
    expect(parseGif(g.finish()).frames).toBe(2);
  });
});

describe('ProgressReporter', () => {
  it('throttles frame updates, never goes backwards and computes fps/eta', () => {
    let t = 0;
    const events: ExportProgress[] = [];
    const r = new ProgressReporter((p) => events.push(p), () => t, 100);
    r.stage('preparing');
    r.setTotalFrames(100);
    r.stage('rendering');
    for (let i = 1; i <= 100; i++) {
      t += 10; // 100 fps
      r.frame(i);
    }
    r.stage('finalizing');
    r.stage('done', 1);
    const rendering = events.filter((e) => e.stage === 'rendering');
    expect(rendering.length).toBeLessThan(15);
    expect(rendering[rendering.length - 1].frame).toBe(100);
    const mid = rendering[3];
    expect(mid.fps).toBeCloseTo(100, 0);
    expect(mid.eta).toBeGreaterThan(0);
    for (let i = 1; i < events.length; i++) expect(events[i].progress).toBeGreaterThanOrEqual(events[i - 1].progress);
    expect(events[events.length - 1]).toMatchObject({ stage: 'done', progress: 1 });
  });

  it('survives a throwing callback', () => {
    const r = new ProgressReporter(() => {
      throw new Error('ui');
    });
    expect(() => r.stage('preparing')).not.toThrow();
  });
});
