/**
 * OWNER: agent "analysis" (Phase 1).
 * Decoding side of motion analysis, shared by the Web Worker (autozoom.worker.ts) and the main-thread
 * fallback: mediabunny VideoSampleSink → FrameReader (luma plane box-filtered to ~160 px wide, every
 * analysis pixel a proper area average) → frame differences.
 *
 * A video is sampled at `t0 + i·step` for i ∈ [0, count). A job covers an index range [from, to); it
 * decodes one extra frame before `from` so that its first sample is a real difference — this lets the
 * driver split long videos into chunks analyzed by parallel workers with results identical to a
 * single pass.
 */
import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, UnsupportedInputFormatError, VideoSampleSink } from 'mediabunny';
import type { InputVideoTrack } from 'mediabunny';
import type { ActivitySample, Rect, Size } from '../types';
import { clamp } from '../ids';
import { MediaFileError, abortError, isAbortError, type MediaErrorCode } from '../media/errors';
import { FrameReader, analysisSize, toCropRectangle } from './frameReader';
import { diffFrames, type GrayFrame } from './motion';

export interface SamplingPlan {
  /** Time of sample 0: the video track's first timestamp (>= 0). */
  t0: number;
  /** Seconds between samples. */
  step: number;
  /** Number of samples covering the whole video. */
  count: number;
  /** End timestamp of the video track (s). */
  end: number;
  /**
   * Largest distance (s) from a few probe times back to their key frame. Small values mean chunks
   * can be decoded independently (parallel analysis). Infinity when unknown or not measured.
   */
  keyframeLag: number;
}

export interface SamplingJob {
  plan: SamplingPlan;
  /** Sample index range [from, to). */
  from: number;
  to: number;
  /** Analysis width in pixels (height follows the aspect ratio). */
  width: number;
  /** Normalized crop applied before analysis. */
  crop: Rect | null;
}

export interface SamplingResult {
  samples: ActivitySample[];
  /** Pixel size of the analysis frames; its aspect is the (cropped) content aspect. */
  size: Size;
  /** How many frames were read by copying their luma plane vs. through a canvas (diagnostics). */
  reads?: { copy: number; canvas: number };
}

export interface SamplingHooks {
  /** Called after each produced sample with the number of samples done in this job. */
  onSample?: (done: number) => void;
  isAborted?: () => boolean;
}

/** Messages main thread → worker. */
export type WorkerRequest =
  | { type: 'plan'; blob: Blob; sampleFps: number; keyframeProbeMinSpan: number }
  | { type: 'run'; blob: Blob; job: SamplingJob };

/** A structured-clone friendly error. */
export interface SerializedError {
  name: string;
  message: string;
  code?: MediaErrorCode;
}

/** Messages worker → main thread. */
export type WorkerResponse =
  | { type: 'plan'; plan: SamplingPlan }
  | { type: 'progress'; done: number }
  | { type: 'result'; result: SamplingResult }
  | { type: 'error'; error: SerializedError };

export function serializeError(e: unknown): SerializedError {
  if (e instanceof MediaFileError) return { name: e.name, message: e.message, code: e.code };
  if (e instanceof Error) return { name: e.name, message: e.message };
  return { name: 'Error', message: String(e) };
}

export function deserializeError(e: SerializedError): Error {
  if (e.name === 'AbortError') return abortError();
  if (e.code) return new MediaFileError(e.code, e.message);
  const err = new Error(e.message);
  err.name = e.name;
  return err;
}

const openInput = (blob: Blob): Input => new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });

/** Primary video track, or a friendly error explaining why there is none we can use. */
async function requireVideoTrack(input: Input): Promise<InputVideoTrack> {
  let track: InputVideoTrack | null;
  try {
    track = await input.getPrimaryVideoTrack();
  } catch (e) {
    if (e instanceof UnsupportedInputFormatError) throw new MediaFileError('unsupported', undefined, { cause: e });
    throw e;
  }
  if (!track) throw new MediaFileError('no-video');
  if (!(await track.canDecode())) {
    throw new MediaFileError(typeof VideoDecoder === 'undefined' ? 'environment' : 'codec');
  }
  return track;
}

/**
 * Sample times, how many, and — for videos at least `keyframeProbeMinSpan` seconds long — whether key
 * frames are dense enough for chunked decoding.
 */
export async function planSampling(blob: Blob, sampleFps: number, keyframeProbeMinSpan = Infinity): Promise<SamplingPlan> {
  const input = openInput(blob);
  try {
    const track = await requireVideoTrack(input);
    const t0 = Math.max(0, await track.getFirstTimestamp());
    const end = await track.computeDuration();
    const span = end - t0;
    if (!(span > 0)) throw new MediaFileError('empty');
    const step = 1 / sampleFps;
    // Sample times t0 + i·step strictly inside the video.
    const count = Math.max(1, Math.ceil(span / step - 1e-9));

    let keyframeLag = Infinity;
    if (span >= keyframeProbeMinSpan) {
      const packets = new EncodedPacketSink(track);
      keyframeLag = 0;
      // Several probes: the lag at one point depends on where it falls inside a GOP.
      for (const q of [0.2, 0.35, 0.5, 0.65, 0.8, 0.95]) {
        const t = t0 + span * q;
        const key = await packets.getKeyPacket(t, { metadataOnly: true });
        if (!key) {
          keyframeLag = Infinity;
          break;
        }
        keyframeLag = Math.max(keyframeLag, t - key.timestamp);
      }
    }
    return { t0, step, count, end, keyframeLag };
  } finally {
    input.dispose();
  }
}

const emptySample = (t: number): ActivitySample => ({ t, changed: 0, bbox: null, centroid: null });

/** Decode the job's frames and turn them into activity samples. */
export async function runSampling(blob: Blob, job: SamplingJob, hooks: SamplingHooks = {}): Promise<SamplingResult> {
  const { plan } = job;
  const from = clamp(Math.floor(job.from), 0, plan.count);
  const to = clamp(Math.floor(job.to), from, plan.count);
  const samples: ActivitySample[] = [];
  if (to <= from) return { samples, size: { w: 0, h: 0 } };

  const input = openInput(blob);
  try {
    const track = await requireVideoTrack(input);
    const dw = await track.getDisplayWidth();
    const dh = await track.getDisplayHeight();
    const cropRect = toCropRectangle(job.crop, dw, dh);
    const size = analysisSize(job.width, dw, dh, cropRect);
    const reader = new FrameReader(size, job.crop, cropRect);
    const sink = new VideoSampleSink(track);

    const first = Math.max(0, from - 1);
    const times = function* (): Generator<number> {
      for (let i = first; i < to; i++) yield plan.t0 + i * plan.step;
    };

    // Two alternating luminance buffers: the current frame never overwrites the previous one.
    const n = size.w * size.h;
    const buffers = [new Uint8Array(n), new Uint8Array(n)];
    let flip = 0;
    let prev: GrayFrame | null = null;
    let i = first;
    for await (const sample of sink.samplesAtTimestamps(times())) {
      let cur: GrayFrame | null = null;
      try {
        if (hooks.isAborted?.()) throw abortError();
        const t = plan.t0 + i * plan.step;
        if (sample && (await reader.read(sample, buffers[flip]))) {
          cur = { t, w: size.w, h: size.h, data: buffers[flip] };
          flip ^= 1;
        }
        if (i >= from) {
          samples.push(cur && prev ? diffFrames(prev, cur) : emptySample(t));
          hooks.onSample?.(samples.length);
        }
      } finally {
        sample?.close();
      }
      if (cur) prev = cur;
      if (++i >= to) break;
    }
    // Defensive: the sink yields one entry per timestamp, but never return a short series.
    for (; i < to; i++) if (i >= from) samples.push(emptySample(plan.t0 + i * plan.step));
    return { samples, size, reads: { ...reader.stats } };
  } finally {
    input.dispose();
  }
}

/** Wrap an unexpected (non-friendly) failure into a friendly error; aborts and friendly errors pass through. */
export function friendlyAnalysisError(e: unknown): Error {
  if (isAbortError(e) || e instanceof MediaFileError) return e as Error;
  const detail = e instanceof Error ? e.message : String(e);
  return new MediaFileError('empty', `Couldn't analyze this video (${detail}).`, { cause: e });
}
