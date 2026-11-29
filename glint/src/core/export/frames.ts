/**
 * Monotonic frame access for offline rendering.
 *
 * The exporter knows every source timestamp it will need up front (one per output frame), and they
 * are non-decreasing because clips are kept in increasing source order. mediabunny's
 * samplesAtTimestamps() decodes each packet at most once for such a sequence and starts a new
 * decode batch at the next key frame when a cut skips ahead, so ONE iterator serves the whole
 * export, cuts and speed changes included.
 *
 * Fast path: VideoSampleSink → the decoded VideoFrame is drawn directly (no intermediate canvas).
 * Rotated / non-square-pixel tracks go through CanvasSink, which applies rotation for us.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input, VideoSampleSink, type InputVideoTrack, type VideoSample, type WrappedCanvas } from 'mediabunny';
import type { FrameImage, Size } from '../types';
import { ExportError } from './errors';

export function openInput(blob: Blob): Input {
  return new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
}

/** Primary, decodable video track of an input (ExportError 'decode' otherwise). */
export async function decodableVideoTrack(input: Input): Promise<InputVideoTrack> {
  let track: InputVideoTrack | null = null;
  try {
    track = await input.getPrimaryVideoTrack();
  } catch (e) {
    throw new ExportError('decode', undefined, { cause: e });
  }
  if (!track) throw new ExportError('decode');
  if (!(await track.canDecode())) throw new ExportError('decode');
  return track;
}

type FrameIterator = AsyncGenerator<VideoSample | WrappedCanvas | null, void, unknown>;

export class VideoFrameStream {
  private readonly iter: FrameIterator;
  private sample: VideoSample | null = null;
  private canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private finished = false;
  private disposed = false;
  /** Intrinsic size of the current image (display size: rotation and pixel aspect applied). */
  readonly size: Size = { w: 0, h: 0 };

  private constructor(iter: FrameIterator) {
    this.iter = iter;
  }

  /**
   * Stream frames of `track` at `timestamps` (seconds, should be non-decreasing). Times before the
   * first frame are clamped to it so the first output frames are never empty.
   */
  static async open(track: InputVideoTrack, timestamps: ArrayLike<number>): Promise<VideoFrameStream> {
    const [rotation, par, first] = await Promise.all([
      track.getRotation(),
      track.getPixelAspectRatio(),
      track.getFirstTimestampOrNull().catch(() => null),
    ]);
    const t0 = first !== null && Number.isFinite(first) ? first : 0;
    const times = clampedTimes(timestamps, t0);
    const direct = rotation === 0 && par.num === par.den;
    const iter: FrameIterator = direct
      ? new VideoSampleSink(track).samplesAtTimestamps(times)
      : new CanvasSink(track, { poolSize: 3 }).canvasesAtTimestamps(times);
    return new VideoFrameStream(iter);
  }

  /** Advance to the next requested timestamp. Keeps the previous frame when none is available. */
  async next(): Promise<void> {
    if (this.finished || this.disposed) return;
    let r: IteratorResult<VideoSample | WrappedCanvas | null, void>;
    try {
      r = await this.iter.next();
    } catch (e) {
      throw new ExportError('decode', undefined, { cause: e });
    }
    if (this.disposed) {
      if (!r.done && r.value && isSample(r.value)) r.value.close();
      return;
    }
    if (r.done) {
      this.finished = true;
      return;
    }
    const v = r.value;
    if (!v) return;
    if (isSample(v)) {
      this.sample?.close();
      this.sample = v;
      this.size.w = v.displayWidth;
      this.size.h = v.displayHeight;
    } else {
      this.canvas = v.canvas;
      this.size.w = v.canvas.width;
      this.size.h = v.canvas.height;
    }
  }

  /**
   * The current frame, to be drawn IMMEDIATELY (synchronously): a VideoFrame handed out by
   * VideoSample.toCanvasImageSource() is only guaranteed valid until the next microtask.
   */
  image(): FrameImage | null {
    if (this.sample) return this.sample.toCanvasImageSource();
    return this.canvas;
  }

  get hasFrame(): boolean {
    return !!(this.sample || this.canvas);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.sample?.close();
    this.sample = null;
    this.canvas = null;
    // Terminates the decode pipeline and closes any samples it still holds.
    void this.iter.return(undefined).catch(() => {});
  }
}

function isSample(v: VideoSample | WrappedCanvas): v is VideoSample {
  return typeof (v as VideoSample).close === 'function' && !('canvas' in v);
}

/** Copy of `timestamps` with every value clamped to >= t0 (and NaN → t0). */
function clampedTimes(timestamps: ArrayLike<number>, t0: number): Float64Array {
  const out = new Float64Array(timestamps.length);
  for (let i = 0; i < out.length; i++) {
    const t = timestamps[i];
    out[i] = t >= t0 ? t : t0; // NaN fails the comparison → t0
  }
  return out;
}

/** One frame at `time` (seconds), rotation applied, as a canvas. Null when the track has no frame there. */
export async function frameCanvasAt(track: InputVideoTrack, time: number): Promise<HTMLCanvasElement | OffscreenCanvas | null> {
  const first = await track.getFirstTimestampOrNull().catch(() => null);
  const t = Math.max(Number.isFinite(time) ? time : 0, first ?? 0);
  const sink = new CanvasSink(track);
  const wrapped = await sink.getCanvas(t);
  return wrapped?.canvas ?? null;
}
