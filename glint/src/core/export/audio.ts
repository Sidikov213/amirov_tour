/**
 * Edited soundtrack for video export: for every clip, the source audio in [sourceStart, sourceEnd)
 * is decoded, gain-adjusted (volume / mute / clip mute / mute-sped-up), resampled to the encoder's
 * sample rate, time-stretched by the clip speed with WSOLA (pitch preserved, like the preview's
 * `preservesPitch` playback, so what you hear is what you export), and emitted as EXACTLY the clip's
 * output duration in samples (zero-padded or trimmed), so audio and video stay in sync after any
 * number of cuts.
 *
 * Cuts get a 5 ms fade on both sides to avoid clicks (a hard cut in a waveform is a step = broadband
 * click); contiguous clips with the same gain are joined seamlessly instead.
 *
 * The pure parts (planSoundtrack, SegmentResampler, mixPlanes) are unit-tested in Node; the decoding
 * part (writeSoundtrack) uses mediabunny's AudioSampleSink and works in a window or a worker.
 */
import { AudioSample, AudioSampleSink, type InputAudioTrack } from 'mediabunny';
import type { AudioSettings, Clip } from '../types';
import { clampSpeed, clipOutputDuration } from '../timeline';
import { throwIfCanceled } from './errors';

/** Length of the de-click fades at cuts. */
export const DECLICK_SECONDS = 0.005;
/** Output chunk length pushed to the encoder (0.5 s keeps the number of AudioSamples small). */
const CHUNK_SECONDS = 0.5;
/** Decoded chunks this close to the expected position are treated as contiguous (timestamp jitter). */
const JITTER_SECONDS = 0.002;
/** Extra source audio decoded past a clip's end so the last interpolated samples have a neighbour. */
const DECODE_MARGIN_SECONDS = 0.05;
/** WSOLA window length (Chromium's pitch-preserving playback uses the same 20 ms). */
const WSOLA_WINDOW_SECONDS = 0.02;
/** WSOLA search radius around the nominal read position (Chromium searches a 30 ms interval). */
const WSOLA_SEARCH_SECONDS = 0.015;
/** The WSOLA search runs on every 4th lag/sample first, then refines around the best lag. */
const WSOLA_DECIMATION = 4;

export interface AudioSegmentPlan {
  sourceStart: number;
  sourceEnd: number;
  speed: number;
  /** Linear gain; 0 = silence (nothing is decoded). */
  gain: number;
  /** Number of output frames (samples per channel) this clip must produce. */
  frames: number;
  fadeIn: boolean;
  fadeOut: boolean;
}

export interface SoundtrackPlan {
  segments: AudioSegmentPlan[];
  totalFrames: number;
  /** False when every segment is silent (then no audio track is worth exporting). */
  audible: boolean;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Gain of a clip under the project's audio settings. */
export function clipGain(clip: Clip, audio: AudioSettings): number {
  if (audio.muted || clip.muted) return 0;
  const speed = clampSpeed(clip.speed);
  if (audio.muteSpedUp && Math.abs(speed - 1) > 1e-6) return 0;
  const v = isNum(audio.volume) ? audio.volume : 1;
  return v < 0 ? 0 : v > 2 ? 2 : v;
}

/**
 * Per-clip plan. Frame boundaries are rounded from the CUMULATIVE output time, so rounding never
 * accumulates drift: the soundtrack is exactly round(outputDuration · sampleRate) frames.
 */
export function planSoundtrack(clips: Clip[], audio: AudioSettings, sampleRate: number): SoundtrackPlan {
  const segments: AudioSegmentPlan[] = [];
  let acc = 0;
  let startFrame = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    acc += clipOutputDuration(c);
    const endFrame = Math.round(acc * sampleRate);
    segments.push({
      sourceStart: c.sourceStart,
      sourceEnd: c.sourceEnd,
      speed: clampSpeed(c.speed),
      gain: clipGain(c, audio),
      frames: Math.max(0, endFrame - startFrame),
      fadeIn: true,
      fadeOut: true,
    });
    startFrame = endFrame;
  }
  // Seamless joins: same gain and continuous source position (a split without a cut).
  for (let i = 1; i < segments.length; i++) {
    const a = segments[i - 1];
    const b = segments[i];
    if (Math.abs(a.sourceEnd - b.sourceStart) < 1e-6 && a.gain === b.gain) {
      a.fadeOut = false;
      b.fadeIn = false;
    }
  }
  return { segments, totalFrames: startFrame, audible: segments.some((s) => s.gain > 0 && s.frames > 0) };
}

const SQRT1_2 = Math.SQRT1_2;

/**
 * Mix `src` planes (planar Float32, `frames` long) into `out` planes. Same count → copy; mono out →
 * average; mono → stereo → duplicate; surround → stereo uses the ITU-R BS.775 downmix
 * (L = FL + .707·C + .707·SL, R = FR + .707·C + .707·SR, normalized), assuming the WAVE/WebCodecs
 * channel order FL FR C LFE SL SR.
 */
export function mixPlanes(src: Float32Array[], srcCh: number, out: Float32Array[], outCh: number, frames: number): void {
  if (srcCh === outCh) {
    for (let c = 0; c < outCh; c++) out[c].set(src[c].subarray(0, frames));
    return;
  }
  if (outCh === 1) {
    const o = out[0];
    const k = 1 / srcCh;
    for (let i = 0; i < frames; i++) {
      let s = 0;
      for (let c = 0; c < srcCh; c++) s += src[c][i];
      o[i] = s * k;
    }
    return;
  }
  if (srcCh === 1) {
    for (let c = 0; c < outCh; c++) out[c].set(src[0].subarray(0, frames));
    return;
  }
  // srcCh >= 3 → stereo.
  const fl = src[0];
  const fr = src[1];
  const ce = srcCh >= 3 ? src[2] : null;
  const sl = srcCh >= 6 ? src[4] : null;
  const sr = srcCh >= 6 ? src[5] : null;
  const norm = 1 / (1 + (ce ? SQRT1_2 : 0) + (sl ? SQRT1_2 : 0));
  const L = out[0];
  const R = out[1];
  for (let i = 0; i < frames; i++) {
    const c = ce ? ce[i] * SQRT1_2 : 0;
    L[i] = (fl[i] + c + (sl ? sl[i] * SQRT1_2 : 0)) * norm;
    R[i] = (fr[i] + c + (sr ? sr[i] * SQRT1_2 : 0)) * norm;
  }
}

/**
 * WSOLA (waveform-similarity overlap-add) state: Hann windows of N output-rate samples are read from the
 * source every Ha = Hs · speed samples and overlap-added every Hs = N/2 samples, each one shifted by up to
 * ±delta so its waveform continues the previous window's (no phasing / pitch change, only the tempo).
 * Source positions are in "virtual" samples: the source resampled to the output rate (index j reads
 * source frame j · rate).
 */
interface Wsola {
  /** Source frames per virtual sample (srcRate / outRate). */
  readonly rate: number;
  readonly n: number;
  readonly hs: number;
  readonly ha: number;
  readonly delta: number;
  readonly hann: Float32Array;
  /** Overlap-add accumulator per channel, covering output [frame · hs, frame · hs + n). */
  readonly ola: Float32Array[];
  /** Finished output samples per channel (hs of them after each synthesized window). */
  readonly pend: Float32Array[];
  readonly frameBuf: Float32Array;
  readonly ref: Float32Array;
  readonly cand: Float32Array;
  pendPos: number;
  pendLen: number;
  /** Next window index. */
  frame: number;
  /** Virtual position the previous window was read from. */
  prevPos: number;
}

/**
 * Streaming resampler for one segment. Source audio is pushed in decoded chunks. At speed 1, output
 * frame k reads the source at position p = k · step (step = srcRate / outRate) with linear
 * interpolation; any other speed is time-stretched with WSOLA (see Wsola), which keeps the pitch.
 * Only a small window of source frames is kept (about one decoded chunk).
 */
export class SegmentResampler {
  /** Source frames consumed per output frame (on average). */
  readonly step: number;
  private readonly wsola: Wsola | null;
  private readonly win: Float32Array[];
  private cap: number;
  /** Source frame index (relative to the segment's sourceStart) of win[c][0]. */
  private winStart = 0;
  private winLen = 0;
  private nextOut = 0;
  private pushed = false;
  private ended = false;
  private readonly tolerance: number;
  private readonly fadeFrames: number;

  constructor(
    private readonly plan: AudioSegmentPlan,
    private readonly channels: number,
    srcRate: number,
    outRate: number,
  ) {
    this.step = (plan.speed * srcRate) / outRate;
    this.cap = 8192;
    this.win = [];
    for (let c = 0; c < channels; c++) this.win.push(new Float32Array(this.cap));
    this.tolerance = Math.round(JITTER_SECONDS * srcRate);
    this.fadeFrames = Math.max(1, Math.min(Math.round(DECLICK_SECONDS * outRate), Math.floor(plan.frames / 2)));
    this.wsola = Math.abs(plan.speed - 1) > 1e-6 ? createWsola(plan.speed, channels, srcRate / outRate, outRate) : null;
  }

  get done(): boolean {
    return this.nextOut >= this.plan.frames;
  }

  /** Output frames produced so far. */
  get produced(): number {
    return this.nextOut;
  }

  /**
   * Add `frames` decoded source frames (one plane per output channel) starting at source position
   * `startPos` (frames from the segment's sourceStart; may be negative / fractional).
   */
  push(planes: Float32Array[], startPos: number, frames: number): void {
    if (this.ended || !(frames > 0) || !isNum(startPos)) return;
    const g0 = Math.round(startPos);
    const winEnd = this.winStart + this.winLen;
    let skip = 0;
    let gap = 0;
    if (!this.pushed) {
      // Align the very first chunk exactly: it usually starts a little before sourceStart.
      if (g0 < 0) skip = -g0;
      else gap = g0;
      if (skip >= frames) return; // entirely before the segment: still waiting for the first useful chunk
      this.pushed = true;
    } else if (g0 > winEnd + this.tolerance) {
      gap = g0 - winEnd; // missing audio → silence
    } else if (g0 < winEnd - this.tolerance) {
      skip = winEnd - g0; // overlap → drop what we already have
    }
    if (skip >= frames) return;
    const n = frames - skip;
    this.reserve(gap + n);
    for (let c = 0; c < this.channels; c++) {
      const w = this.win[c];
      if (gap > 0) w.fill(0, this.winLen, this.winLen + gap);
      w.set(planes[c].subarray(skip, frames), this.winLen + gap);
    }
    this.winLen += gap + n;
  }

  /** No more source audio: the rest of the segment reads silence. */
  end(): void {
    this.ended = true;
  }

  /** Write up to `max` output frames into `out[c][offset…]`. Returns the number written. */
  pull(out: Float32Array[], offset: number, max: number): number {
    return this.wsola ? this.pullStretched(this.wsola, out, offset, max) : this.pullLinear(out, offset, max);
  }

  /** Gain of output frame k: clip gain × de-click fades. */
  private gainAt(k: number): number {
    const total = this.plan.frames;
    const F = this.fadeFrames;
    let g = this.plan.gain;
    if (this.plan.fadeIn && k < F) g *= (k + 0.5) / F;
    if (this.plan.fadeOut && k >= total - F) g *= (total - k - 0.5) / F;
    return g;
  }

  private pullLinear(out: Float32Array[], offset: number, max: number): number {
    const total = this.plan.frames;
    const step = this.step;
    const winStart = this.winStart;
    const winEnd = winStart + this.winLen;
    let k = this.nextOut;
    let written = 0;
    while (written < max && k < total) {
      const p = k * step;
      const i = Math.floor(p);
      const frac = p - i;
      // Wait for the right-hand neighbour unless the source has ended.
      if ((frac > 0 ? i + 1 : i) >= winEnd && !this.ended) break;
      const g = this.gainAt(k);
      const ia = i - winStart;
      for (let c = 0; c < this.channels; c++) {
        const w = this.win[c];
        const a = ia >= 0 && ia < this.winLen ? w[ia] : 0;
        const b = frac > 0 && ia + 1 >= 0 && ia + 1 < this.winLen ? w[ia + 1] : a;
        let v = (a + (b - a) * frac) * g;
        v = v > 1 ? 1 : v < -1 ? -1 : v;
        out[c][offset + written] = v;
      }
      k++;
      written++;
    }
    this.nextOut = k;
    this.discardBefore(Math.floor(k * step));
    return written;
  }

  private pullStretched(s: Wsola, out: Float32Array[], offset: number, max: number): number {
    const total = this.plan.frames;
    let k = this.nextOut;
    let written = 0;
    while (written < max && k < total) {
      if (s.pendPos >= s.pendLen && !this.synthWindow(s)) break; // needs more source audio
      const n = Math.min(s.pendLen - s.pendPos, max - written, total - k);
      for (let j = 0; j < n; j++) {
        const g = this.gainAt(k + j);
        for (let c = 0; c < this.channels; c++) {
          let v = s.pend[c][s.pendPos + j] * g;
          v = v > 1 ? 1 : v < -1 ? -1 : v;
          out[c][offset + written + j] = v;
        }
      }
      s.pendPos += n;
      k += n;
      written += n;
    }
    this.nextOut = k;
    // The next window reads from its natural continuation or its search range, whichever is earlier.
    const keep = Math.min(s.prevPos + s.hs, Math.round(s.frame * s.ha) - s.delta);
    this.discardBefore(Math.floor(keep * s.rate) - 1);
    return written;
  }

  /** Overlap-add the next WSOLA window; false when the source audio it needs has not arrived yet. */
  private synthWindow(s: Wsola): boolean {
    const m = s.frame;
    const N = s.n;
    const hs = s.hs;
    let pos = 0;
    if (m > 0) {
      const natural = s.prevPos + hs;
      const nominal = Math.round(m * s.ha);
      const lo = Math.max(0, nominal - s.delta);
      const hi = nominal + s.delta;
      if (!this.hasVirtual(s, Math.max(hi, natural) + N)) return false;
      pos = this.bestPosition(s, natural, lo, hi, nominal);
    } else if (!this.hasVirtual(s, N)) {
      return false;
    }
    for (let c = 0; c < this.channels; c++) {
      const o = s.ola[c];
      const buf = s.frameBuf;
      this.readVirtual(s, c, pos, N, buf);
      // The very first window starts at full level instead of fading in from 0.
      for (let i = 0; i < N; i++) o[i] += buf[i] * (m === 0 && i < hs ? 1 : s.hann[i]);
      s.pend[c].set(o.subarray(0, hs));
      o.copyWithin(0, hs);
      o.fill(0, N - hs);
    }
    s.pendPos = 0;
    s.pendLen = hs;
    s.prevPos = pos;
    s.frame = m + 1;
    return true;
  }

  /** True when virtual samples [0, end) are in the window (or the source has ended: the rest is silence). */
  private hasVirtual(s: Wsola, end: number): boolean {
    return this.ended || Math.ceil(end * s.rate) + 1 < this.winStart + this.winLen;
  }

  /** The read position in [lo, hi] whose waveform best continues the previous window (normalized cross-correlation). */
  private bestPosition(s: Wsola, natural: number, lo: number, hi: number, nominal: number): number {
    const D = WSOLA_DECIMATION;
    const span = hi - lo;
    this.readMono(s, natural, s.n, s.ref);
    this.readMono(s, lo, span + s.n, s.cand);
    // Ties (e.g. silence) keep the nominal position, so the tempo never drifts.
    let coarse = nominal - lo;
    let best = this.similarity(s, coarse, D);
    for (let d = 0; d <= span; d += D) {
      const v = this.similarity(s, d, D);
      if (v > best) {
        best = v;
        coarse = d;
      }
    }
    let fine = coarse;
    best = this.similarity(s, coarse, 1);
    for (let d = Math.max(0, coarse - D + 1); d <= Math.min(span, coarse + D - 1); d++) {
      const v = d === coarse ? best : this.similarity(s, d, 1);
      if (v > best) {
        best = v;
        fine = d;
      }
    }
    return lo + fine;
  }

  /** ⟨ref, cand[d…]⟩ / ‖cand[d…]‖ over every `stride`-th sample. */
  private similarity(s: Wsola, d: number, stride: number): number {
    const ref = s.ref;
    const cand = s.cand;
    let xy = 0;
    let yy = 0;
    for (let i = 0; i < s.n; i += stride) {
      const v = cand[d + i];
      xy += ref[i] * v;
      yy += v * v;
    }
    return yy > 1e-12 ? xy / Math.sqrt(yy) : 0;
  }

  /** Channel `c` at virtual samples [from, from + len) into dst (linear interpolation; silence outside the window). */
  private readVirtual(s: Wsola, c: number, from: number, len: number, dst: Float32Array): void {
    const w = this.win[c];
    const winStart = this.winStart;
    const winLen = this.winLen;
    for (let j = 0; j < len; j++) {
      const p = (from + j) * s.rate;
      const i = Math.floor(p);
      const frac = p - i;
      const ia = i - winStart;
      const a = ia >= 0 && ia < winLen ? w[ia] : 0;
      const b = frac > 0 && ia + 1 >= 0 && ia + 1 < winLen ? w[ia + 1] : a;
      dst[j] = a + (b - a) * frac;
    }
  }

  /** Mono mix of the virtual samples [from, from + len) into dst (used for the similarity search only). */
  private readMono(s: Wsola, from: number, len: number, dst: Float32Array): void {
    this.readVirtual(s, 0, from, len, dst);
    if (this.channels === 1) return;
    const tmp = s.frameBuf.length >= len ? s.frameBuf : new Float32Array(len);
    for (let c = 1; c < this.channels; c++) {
      this.readVirtual(s, c, from, len, tmp);
      for (let j = 0; j < len; j++) dst[j] += tmp[j];
    }
  }

  /** Drop window frames before absolute source index `idx` (amortized: only when it frees a lot). */
  private discardBefore(idx: number): void {
    const drop = Math.min(idx - this.winStart, this.winLen);
    if (drop <= 0 || drop < this.winLen / 2) return;
    for (let c = 0; c < this.channels; c++) this.win[c].copyWithin(0, drop, this.winLen);
    this.winStart += drop;
    this.winLen -= drop;
  }

  private reserve(extra: number): void {
    const need = this.winLen + extra;
    if (need <= this.cap) return;
    let cap = this.cap;
    while (cap < need) cap *= 2;
    for (let c = 0; c < this.channels; c++) {
      const next = new Float32Array(cap);
      next.set(this.win[c].subarray(0, this.winLen));
      this.win[c] = next;
    }
    this.cap = cap;
  }
}

function createWsola(speed: number, channels: number, rate: number, outRate: number): Wsola {
  const n = Math.max(16, 2 * Math.round((WSOLA_WINDOW_SECONDS * outRate) / 2));
  const hs = n / 2;
  const delta = Math.max(1, Math.round(WSOLA_SEARCH_SECONDS * outRate));
  // Periodic Hann: windows overlapping by half sum to exactly 1.
  const hann = new Float32Array(n);
  for (let i = 0; i < n; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  const planes = (len: number): Float32Array[] => Array.from({ length: channels }, () => new Float32Array(len));
  return {
    rate,
    n,
    hs,
    ha: hs * speed,
    delta,
    hann,
    ola: planes(n),
    pend: planes(hs),
    frameBuf: new Float32Array(2 * delta + n),
    ref: new Float32Array(n),
    cand: new Float32Array(2 * delta + n),
    pendPos: 0,
    pendLen: 0,
    frame: 0,
    prevPos: 0,
  };
}

/** Where encoded-ready PCM goes (mediabunny's AudioSampleSource satisfies this). */
export interface AudioSampleTarget {
  add(sample: AudioSample): Promise<void>;
}

/** Accumulates planar PCM and hands it to the encoder in CHUNK_SECONDS AudioSamples. */
class PcmWriter {
  readonly planes: Float32Array[] = [];
  pos = 0;
  private flushed = 0;
  private readonly chunk: number;

  constructor(
    private readonly target: AudioSampleTarget,
    private readonly channels: number,
    private readonly rate: number,
  ) {
    this.chunk = Math.max(1024, Math.round(CHUNK_SECONDS * rate));
    for (let c = 0; c < channels; c++) this.planes.push(new Float32Array(this.chunk));
  }

  get space(): number {
    return this.chunk - this.pos;
  }

  /** Frames handed to the encoder or buffered. */
  get written(): number {
    return this.flushed + this.pos;
  }

  async flush(): Promise<void> {
    const n = this.pos;
    if (n === 0) return;
    // A fresh buffer per chunk: the encoder may still read it after add() resolves.
    const data = new Float32Array(this.channels * n);
    for (let c = 0; c < this.channels; c++) data.set(this.planes[c].subarray(0, n), c * n);
    const sample = new AudioSample({
      data,
      format: 'f32-planar',
      numberOfChannels: this.channels,
      sampleRate: this.rate,
      timestamp: this.flushed / this.rate,
    });
    this.pos = 0;
    this.flushed += n;
    try {
      await this.target.add(sample);
    } finally {
      sample.close();
    }
  }

  async silence(frames: number): Promise<void> {
    let left = frames;
    while (left > 0) {
      const n = Math.min(left, this.space);
      for (let c = 0; c < this.channels; c++) this.planes[c].fill(0, this.pos, this.pos + n);
      this.pos += n;
      left -= n;
      if (this.space === 0) await this.flush();
    }
  }

  /** Pull everything the resampler can produce right now. */
  async drain(r: SegmentResampler): Promise<void> {
    while (!r.done) {
      const n = r.pull(this.planes, this.pos, this.space);
      this.pos += n;
      if (this.space === 0) await this.flush();
      else if (n === 0) return; // needs more source audio
    }
  }
}

export interface WriteSoundtrackOptions {
  plan: SoundtrackPlan;
  /** Output sample rate / channel count (constant for the whole track). */
  sampleRate: number;
  channels: number;
  target: AudioSampleTarget;
  signal?: AbortSignal;
  /** 0..1 as the soundtrack is produced. */
  onProgress?: (fraction: number) => void;
}

/** Scratch planes for decoded samples, grown on demand (no per-chunk allocation in steady state). */
class PlaneScratch {
  planes: Float32Array[] = [];
  get(count: number, frames: number): Float32Array[] {
    while (this.planes.length < count) this.planes.push(new Float32Array(0));
    for (let c = 0; c < count; c++) {
      if (this.planes[c].length < frames) this.planes[c] = new Float32Array(Math.max(frames, this.planes[c].length * 2));
    }
    return this.planes;
  }
}

/** Decode, edit and encode the whole soundtrack described by `plan`. */
export async function writeSoundtrack(track: InputAudioTrack, o: WriteSoundtrackOptions): Promise<void> {
  const writer = new PcmWriter(o.target, o.channels, o.sampleRate);
  const sink = new AudioSampleSink(track);
  const decoded = new PlaneScratch();
  const mixed = new PlaneScratch();
  const total = Math.max(1, o.plan.totalFrames);

  for (const seg of o.plan.segments) {
    throwIfCanceled(o.signal);
    const segStart = writer.written;
    if (seg.gain > 0 && seg.frames > 0) {
      try {
        await decodeSegment(sink, seg, writer, decoded, mixed, o);
      } catch (e) {
        if ((e as { name?: string })?.name === 'AbortError') throw e;
        // A damaged audio packet must not kill the whole export: the rest of this clip goes silent.
        console.warn('[export] audio decode failed, filling with silence', e);
      }
    }
    // Whatever the decoder delivered, the segment occupies exactly seg.frames.
    const missing = segStart + seg.frames - writer.written;
    if (missing > 0) await writer.silence(missing);
    o.onProgress?.(Math.min(1, writer.written / total));
  }
  await writer.flush();
}

async function decodeSegment(
  sink: AudioSampleSink,
  seg: AudioSegmentPlan,
  writer: PcmWriter,
  decoded: PlaneScratch,
  mixed: PlaneScratch,
  o: WriteSoundtrackOptions,
): Promise<void> {
  let r: SegmentResampler | null = null;
  // Interpolation (and the WSOLA search, up to ~35 ms) reads a little past the clip's end.
  const end = seg.sourceEnd + DECODE_MARGIN_SECONDS * Math.max(1, seg.speed);
  for await (const sample of sink.samples(seg.sourceStart, end)) {
    try {
      throwIfCanceled(o.signal);
      const srcRate = sample.sampleRate;
      const srcCh = Math.max(1, sample.numberOfChannels);
      const frames = sample.numberOfFrames;
      if (!r) r = new SegmentResampler(seg, o.channels, srcRate, o.sampleRate);
      if (frames > 0) {
        const src = decoded.get(srcCh, frames);
        for (let c = 0; c < srcCh; c++) sample.copyTo(src[c], { planeIndex: c, format: 'f32-planar', frameCount: frames });
        const out = srcCh === o.channels ? src : mixed.get(o.channels, frames);
        if (out !== src) mixPlanes(src, srcCh, out, o.channels, frames);
        r.push(out, (sample.timestamp - seg.sourceStart) * srcRate, frames);
      }
    } finally {
      sample.close();
    }
    if (!r) continue;
    await writer.drain(r);
    if (r.done) break; // leaving the loop returns the iterator, which stops decoding
  }
  if (r) {
    r.end();
    await writer.drain(r);
  }
}
