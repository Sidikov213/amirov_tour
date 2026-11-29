/**
 * OWNER: agent "analysis" (Phase 1).
 * Media helpers built on mediabunny + DOM: probing, fixing MediaRecorder output, thumbnails, waveform, filmstrip.
 *
 * Conventions
 * - Times are mediabunny timestamps of the file (== source time; recordings start at 0).
 * - `duration` of a video is the end of its VIDEO track (audio that runs longer is ignored), so the
 *   timeline, the waveform buckets and the frames agree.
 * - User-facing failures throw MediaFileError (see errors.ts) with a localizable `code`.
 * - Every mediabunny Input is disposed when the operation ends (success, error or abort).
 */
import {
  ALL_FORMATS,
  AudioBufferSink,
  BlobSource,
  BufferTarget,
  CanvasSink,
  Conversion,
  EncodedPacketSink,
  Input,
  Mp4OutputFormat,
  Output,
  UnsupportedInputFormatError,
  WebMOutputFormat,
} from 'mediabunny';
import type { EncodedPacket, InputAudioTrack, InputVideoTrack, MediaCodec, OutputFormat } from 'mediabunny';
import type { MediaKind, Seconds } from '../types';
import { clamp } from '../ids';
import { MediaFileError, abortError, isAbortError, throwIfAborted } from './errors';

export { MediaFileError, codecLabel, isAbortError } from './errors';
export type { MediaErrorCode } from './errors';

export interface MediaInfo {
  kind: MediaKind;
  mimeType: string;
  width: number;
  height: number;
  duration: Seconds;
  hasAudio: boolean;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  /**
   * True when the file is cut off (e.g. an interrupted download or copy): its metadata promised more
   * than the data holds, so `duration` was clamped to the last readable video frame.
   */
  incomplete?: boolean;
}

// ---------------------------------------------------------------------------
// File type detection
// ---------------------------------------------------------------------------

import { IMAGE_EXT, VIDEO_EXT, mimeOf, nameOf, isImageBlob, isVideoBlob } from './kind';
export { isImageBlob, isVideoBlob };
void IMAGE_EXT;

/** MIME types of the containers mediabunny reads (ALL_FORMATS); VIDEO_EXT lists the matching file extensions. */
const READABLE_VIDEO_MIME = /^video\/(mp4|x-m4v|quicktime|webm|x-matroska|matroska|ogg|mp2t|3gpp2?)$/;

/**
 * True when the file says (by MIME type, or by name when it has no specific type) that it is a container we
 * can read, or its first bytes carry such a container's signature. If it then can't be read, it is damaged
 * or incomplete, not an unsupported format.
 */
async function claimsReadableVideo(blob: Blob): Promise<boolean> {
  const type = mimeOf(blob).split(';')[0].trim();
  if (READABLE_VIDEO_MIME.test(type)) return true;
  if ((!type || type === 'application/octet-stream') && VIDEO_EXT.test(nameOf(blob))) return true;
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number): string => String.fromCharCode(...head.subarray(from, to));
  if (ascii(4, 8) === 'ftyp' || ascii(4, 8) === 'moov') return true; // MP4 / QuickTime
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true; // Matroska / WebM
  return ascii(0, 4) === 'OggS';
}

/** Image MIME type from the file signature (for blobs without a usable type/name), or null. */
async function sniffImageType(blob: Blob): Promise<string | null> {
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const ascii = (from: number, to: number): string => String.fromCharCode(...head.subarray(from, to));
  if (head[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (ascii(0, 4) === 'GIF8') return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, 2) === 'BM') return 'image/bmp';
  if (ascii(4, 8) === 'ftyp' && /^(avif|avis)$/.test(ascii(8, 12))) return 'image/avif';
  return null;
}

// ---------------------------------------------------------------------------
// mediabunny plumbing
// ---------------------------------------------------------------------------

const openInput = (blob: Blob): Input => new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });

/** Run `fn` with a fresh Input that is always disposed afterwards. */
async function withInput<T>(blob: Blob, fn: (input: Input) => Promise<T>): Promise<T> {
  const input = openInput(blob);
  try {
    return await fn(input);
  } finally {
    input.dispose();
  }
}

/** getPrimaryVideoTrack with friendly errors for unknown containers. */
async function primaryVideo(input: Input): Promise<InputVideoTrack | null> {
  try {
    return await input.getPrimaryVideoTrack();
  } catch (e) {
    if (e instanceof UnsupportedInputFormatError) throw new MediaFileError('unsupported', undefined, { cause: e });
    throw e;
  }
}

/** A decodable primary video track, or a friendly error. */
async function requireVideo(input: Input): Promise<InputVideoTrack> {
  const track = await primaryVideo(input);
  if (!track) throw new MediaFileError('no-video');
  if (!(await track.canDecode())) {
    if (typeof VideoDecoder === 'undefined') throw new MediaFileError('environment');
    const codec = await track.getCodec();
    throw new MediaFileError('codec', `This video uses ${codec ? codecName(codec) : 'a format'} which your browser can't decode. Try converting it to MP4 (H.264) or WebM (VP9).`);
  }
  return track;
}

function codecName(codec: string): string {
  const names: Record<string, string> = { avc: 'H.264', hevc: 'HEVC (H.265)', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', prores: 'ProRes' };
  return names[codec] ?? codec;
}

/**
 * [first timestamp, end] of a video track, end > first guaranteed (else 'empty'). `end` is where the data
 * actually ends (see readableVideoEnd); the third value is true when the file is cut off before the end its
 * metadata promised.
 */
async function videoSpan(track: InputVideoTrack): Promise<[number, number, boolean]> {
  const first = Math.max(0, await track.getFirstTimestamp());
  const end = await track.computeDuration();
  if (!(end > first)) throw new MediaFileError('empty');
  const dataEnd = await readableVideoEnd(track, first, end);
  return [first, dataEnd, dataEnd < end];
}

/** Precision of the search for the end of a truncated file (well under one frame). */
const TRUNCATION_SEARCH_PRECISION = 1 / 240;

/**
 * End of the video data that is actually present. A file cut off mid-download or mid-copy can still carry
 * complete metadata (an MP4 with its moov box up front) that promises the full duration, while every packet
 * past the cut is unreadable: the timeline would end in a frozen, silent tail. One single-packet read for an
 * intact file; for a truncated one, a binary search for the last readable packet (~20 small reads).
 * Returns `end` when intact, else the end of the last readable packet.
 */
async function readableVideoEnd(track: InputVideoTrack, first: number, end: number): Promise<number> {
  const sink = new EncodedPacketSink(track);
  const readable = async (t: number): Promise<EncodedPacket | null> => {
    try {
      const packet = await sink.getPacket(t);
      return packet && packet.data.byteLength > 0 ? packet : null;
    } catch {
      return null;
    }
  };
  if (await readable(end)) return end;
  let best = await readable(first);
  if (!best) throw new MediaFileError('empty');
  let lo = Math.max(first, best.timestamp);
  let hi = end;
  while (hi - lo > TRUNCATION_SEARCH_PRECISION) {
    const mid = (lo + hi) / 2;
    const packet = await readable(mid);
    if (packet) {
      lo = mid;
      if (packet.timestamp > best.timestamp) best = packet;
    } else {
      hi = mid;
    }
  }
  const last = best.timestamp + (best.duration > 0 ? best.duration : 0);
  return last > first ? Math.min(end, last) : end;
}

/** Best frame-rate estimate from frame timestamps; undefined when unknown. */
async function estimateFps(track: InputVideoTrack): Promise<number | undefined> {
  const tidy = (v: number): number | undefined => (Number.isFinite(v) && v > 0 && v < 1000 ? Math.round(v * 100) / 100 : undefined);
  try {
    const m = await track.computeFrameRateMetrics({ targetPacketCount: 240 });
    const fps = tidy(m.bestGuessFrameRate);
    if (fps) return fps;
  } catch {
    /* fall through */
  }
  try {
    return tidy((await track.computePacketStats(240)).averagePacketRate);
  } catch {
    return undefined;
  }
}

async function audioInfo(input: Input): Promise<{ track: InputAudioTrack | null; codec?: string; decodable: boolean }> {
  const track = await input.getPrimaryAudioTrack().catch(() => null);
  if (!track) return { track: null, decodable: false };
  const codec = (await track.getCodec().catch(() => null)) ?? undefined;
  const decodable = await track.canDecode().catch(() => false);
  return { track, codec, decodable };
}

// ---------------------------------------------------------------------------
// Canvas helpers
// ---------------------------------------------------------------------------

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type Any2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function createCanvas(w: number, h: number): AnyCanvas {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  throw new MediaFileError('environment');
}

function get2d(canvas: AnyCanvas): Any2D {
  const ctx = (canvas as OffscreenCanvas).getContext('2d') as Any2D | null;
  if (!ctx) throw new MediaFileError('environment', "Couldn't create a 2D canvas.");
  return ctx;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
}

async function canvasToJpegDataUrl(canvas: AnyCanvas, quality: number): Promise<string> {
  if ('toDataURL' in canvas) return canvas.toDataURL('image/jpeg', quality);
  return blobToDataUrl(await canvas.convertToBlob({ type: 'image/jpeg', quality }));
}

/**
 * Draw `src` scaled to w×h with good quality: strong downscales go through successive halvings
 * (plain bilinear filtering would skip pixels and alias small text).
 */
function drawScaled(src: CanvasImageSource, sw: number, sh: number, w: number, h: number, background?: string): AnyCanvas {
  let cur: CanvasImageSource = src;
  let cw = sw;
  let ch = sh;
  while (cw / 2 >= w * 1.0001 && ch / 2 >= h * 1.0001) {
    const nw = Math.max(w, Math.round(cw / 2));
    const nh = Math.max(h, Math.round(ch / 2));
    const step = createCanvas(nw, nh);
    const ctx = get2d(step);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
    cur = step;
    cw = nw;
    ch = nh;
  }
  const out = createCanvas(w, h);
  const ctx = get2d(out);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, w, h);
  return out;
}

// ---------------------------------------------------------------------------
// Probe
// ---------------------------------------------------------------------------

async function probeImage(blob: Blob, mimeType: string): Promise<MediaInfo> {
  const bmp = await loadImageBitmap(blob);
  try {
    if (!(bmp.width > 0 && bmp.height > 0)) throw new MediaFileError('empty');
    return { kind: 'image', mimeType, width: bmp.width, height: bmp.height, duration: 0, hasAudio: false };
  } finally {
    bmp.close();
  }
}

async function probeVideo(blob: Blob): Promise<MediaInfo> {
  return withInput(blob, async (input) => {
    const readable = await input.canRead().catch(() => false);
    // A file that says it is an MP4/WebM/... but can't be read is damaged, not of an unsupported type.
    if (!readable) throw new MediaFileError((await claimsReadableVideo(blob)) ? 'empty' : 'unsupported');
    const track = await requireVideo(input);
    const width = await track.getDisplayWidth();
    const height = await track.getDisplayHeight();
    if (!(width > 0 && height > 0)) throw new MediaFileError('empty');
    const [, end, incomplete] = await videoSpan(track);
    const audio = await audioInfo(input);
    const videoCodec = (await track.getCodec()) ?? undefined;
    const fps = await estimateFps(track);
    const mimeType = mimeOf(blob) || (await input.getFormat()).mimeType;
    const info: MediaInfo = { kind: 'video', mimeType, width, height, duration: end, hasAudio: audio.decodable, videoCodec };
    if (incomplete) info.incomplete = true;
    if (fps !== undefined) info.fps = fps;
    if (audio.codec) info.audioCodec = audio.codec;
    return info;
  });
}

/** Probe a video or image blob. Throws a friendly Error for unsupported files. */
export async function probeMedia(blob: Blob): Promise<MediaInfo> {
  if (!(blob instanceof Blob)) throw new MediaFileError('unsupported');
  if (blob.size === 0) throw new MediaFileError('empty');
  try {
    if (isImageBlob(blob)) return await probeImage(blob, mimeOf(blob) || (await sniffImageType(blob)) || 'image/png');
    if (!isVideoBlob(blob)) {
      // No usable type or name (e.g. a pasted/fetched blob): look at the bytes.
      const sniffed = await sniffImageType(blob);
      if (sniffed) return await probeImage(blob, sniffed);
    }
    return await probeVideo(blob);
  } catch (e) {
    if (e instanceof MediaFileError || isAbortError(e)) throw e;
    throw new MediaFileError(isImageBlob(blob) ? 'image' : 'empty', undefined, { cause: e });
  }
}

// ---------------------------------------------------------------------------
// prepareRecording
// ---------------------------------------------------------------------------

/** Above this size the remux (which holds the whole output in memory) is skipped. */
const MAX_REMUX_BYTES = 1.5 * 1024 ** 3;

/** First output format that can hold both codecs without re-encoding: WebM, then MP4. */
function remuxFormat(video: MediaCodec | null, audio: MediaCodec | null): OutputFormat | null {
  if (!video) return null;
  const candidates: OutputFormat[] = [new WebMOutputFormat(), new Mp4OutputFormat({ fastStart: 'in-memory' })];
  for (const f of candidates) {
    const supported = f.getSupportedCodecs();
    if (supported.includes(video) && (!audio || supported.includes(audio))) return f;
  }
  return null;
}

/** The remuxed file must open, have a video track and (about) the original length. */
async function remuxLooksRight(out: Blob, expectedEnd: number): Promise<boolean> {
  try {
    return await withInput(out, async (input) => {
      const track = await input.getPrimaryVideoTrack();
      if (!track) return false;
      const end = await track.computeDuration();
      return end > 0 && end >= expectedEnd * 0.95 - 0.1;
    });
  } catch {
    return false;
  }
}

/**
 * MediaRecorder WebM files have no duration/cues → slow & broken seeking. Remux (no re-encode) with
 * mediabunny into a clean WebM (or MP4 if the codecs need it). Falls back to the input on failure.
 */
export async function prepareRecording(blob: Blob, onProgress?: (p: number) => void): Promise<Blob> {
  const report = (p: number): void => {
    try {
      onProgress?.(clamp(p, 0, 1));
    } catch {
      /* a throwing progress callback must not break the remux */
    }
  };
  if (!(blob instanceof Blob) || blob.size === 0 || blob.size > MAX_REMUX_BYTES) return blob;
  try {
    const out = await withInput(blob, async (input) => {
      const video = await input.getPrimaryVideoTrack();
      if (!video || !(await video.canDecode())) return null;
      const audio = await input.getPrimaryAudioTrack();
      const format = remuxFormat(await video.getCodec(), audio ? await audio.getCodec() : null);
      if (!format) return null;
      const expectedEnd = await video.computeDuration();

      const target = new BufferTarget();
      const output = new Output({ format, target });
      // 'forced' copy: never re-encode (slow, lossy). A track that can't be copied makes us bail out.
      const conversion = await Conversion.init({ input, output, tracks: 'primary', copy: { mode: 'forced' }, showWarnings: false });
      if (!conversion.isValid || conversion.discardedTracks.length > 0) {
        await conversion.cancel().catch(() => undefined);
        return null;
      }
      conversion.onProgress = (p) => report(p * 0.98);
      await conversion.execute();
      const buffer = target.buffer;
      if (!buffer || buffer.byteLength === 0) return null;
      const result = new Blob([buffer], { type: format.mimeType });
      return (await remuxLooksRight(result, expectedEnd)) ? result : null;
    });
    report(1);
    return out ?? blob;
  } catch (e) {
    console.warn('[glint] prepareRecording: remux failed, keeping the original recording.', e);
    report(1);
    return blob;
  }
}

// ---------------------------------------------------------------------------
// Thumbnails & images
// ---------------------------------------------------------------------------

/** Decode an image blob for drawing. */
export async function loadImageBitmap(blob: Blob): Promise<ImageBitmap> {
  let firstError: unknown = null;
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch (e) {
      firstError = e; // e.g. SVG: retry through an <img> element below
    }
  }
  if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      if (!(img.naturalWidth > 0 && img.naturalHeight > 0)) throw new MediaFileError('image');
      return await createImageBitmap(img);
    } catch (e) {
      throw e instanceof MediaFileError ? e : new MediaFileError('image', undefined, { cause: firstError ?? e });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  throw new MediaFileError('image', undefined, { cause: firstError });
}

/** Fit w×h inside maxWidth (never upscales). */
function fitWidth(w: number, h: number, maxWidth: number): [number, number] {
  const tw = Math.max(1, Math.min(Math.round(maxWidth), w));
  return [tw, Math.max(1, Math.round((h * tw) / w))];
}

/** JPEG data URL thumbnail (max width 480 by default). For videos uses the frame at `atTime` (default 10% in, max 1s). */
export async function makeThumbnail(blob: Blob, kind: MediaKind, atTime?: Seconds, maxWidth?: number): Promise<string> {
  const limit = clamp(Number.isFinite(maxWidth) && (maxWidth as number) > 0 ? (maxWidth as number) : 480, 16, 4096);
  if (kind === 'image') {
    const bmp = await loadImageBitmap(blob);
    try {
      const [w, h] = fitWidth(bmp.width, bmp.height, limit);
      // JPEG has no alpha: put transparent screenshots (e.g. macOS window shadows) on white.
      return await canvasToJpegDataUrl(drawScaled(bmp, bmp.width, bmp.height, w, h, '#ffffff'), 0.8);
    } finally {
      bmp.close();
    }
  }
  return withInput(blob, async (input) => {
    const track = await requireVideo(input);
    const [first, end] = await videoSpan(track);
    const span = end - first;
    const at = typeof atTime === 'number' && Number.isFinite(atTime) ? atTime : first + Math.min(1, span * 0.1);
    const t = clamp(at, first, Math.max(first, end - 1e-3));
    const dw = await track.getDisplayWidth();
    const sink = new CanvasSink(track, { width: Math.max(1, Math.min(Math.round(limit), dw)) });
    const frame = (await sink.getCanvas(t)) ?? (await sink.getCanvas(first));
    if (!frame) throw new MediaFileError('empty');
    return canvasToJpegDataUrl(frame.canvas, 0.8);
  });
}

// ---------------------------------------------------------------------------
// Waveform
// ---------------------------------------------------------------------------

/**
 * Peak amplitudes (0..1) in `buckets` equal slices of the whole file's audio; null if no audio.
 * Bucket i covers source time [i·d/n, (i+1)·d/n) where d is the duration reported by probeMedia
 * (the video track's end), so buckets line up with the timeline. Peaks are normalized so the loudest
 * bucket is 1 (all zeros for silent audio).
 */
export async function extractWaveform(blob: Blob, buckets: number, signal?: AbortSignal): Promise<Float32Array | null> {
  throwIfAborted(signal);
  return withInput(blob, async (input) => {
    const audio = await audioInfo(input);
    if (!audio.track || !audio.decodable) return null;
    const n = Number.isFinite(buckets) ? Math.floor(clamp(buckets, 0, 1_000_000)) : 0;
    const peaks = new Float32Array(n);
    if (n === 0) return peaks;
    const video = await input.getPrimaryVideoTrack().catch(() => null);
    // Same duration as probeMedia (the timeline): the end of the readable video data.
    const duration = video ? await videoSpan(video).then(([, end]) => end, () => 0) : await audio.track.computeDuration();
    if (!(duration > 0)) return peaks;

    const perSecond = n / duration;
    const sink = new AudioBufferSink(audio.track);
    for await (const { buffer, timestamp } of sink.buffers()) {
      throwIfAborted(signal);
      const sr = buffer.sampleRate;
      const len = buffer.length;
      const channels: Float32Array[] = [];
      for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
      // Walk the buffer one bucket at a time: sample k sits at timestamp + k / sr.
      let k = 0;
      while (k < len) {
        const b = Math.floor((timestamp + k / sr) * perSecond);
        if (b >= n) break;
        const kEnd = Math.min(len, Math.max(k + 1, Math.ceil(((b + 1) / perSecond - timestamp) * sr)));
        if (b >= 0) {
          let peak = peaks[b];
          for (const data of channels) {
            for (let j = k; j < kEnd; j++) {
              const v = data[j];
              const a = v < 0 ? -v : v;
              if (a > peak) peak = a;
            }
          }
          peaks[b] = peak;
        }
        k = kEnd;
      }
    }
    let max = 0;
    for (let i = 0; i < n; i++) if (peaks[i] > max) max = peaks[i];
    if (max > 0) for (let i = 0; i < n; i++) peaks[i] = Math.min(1, peaks[i] / max);
    return peaks;
  });
}

// ---------------------------------------------------------------------------
// Filmstrip
// ---------------------------------------------------------------------------

/** Small frames (ImageBitmaps of the given height) at the given source times, for the timeline filmstrip. */
export async function extractFilmstrip(blob: Blob, times: Seconds[], height: number, signal?: AbortSignal): Promise<ImageBitmap[]> {
  throwIfAborted(signal);
  if (!Array.isArray(times) || times.length === 0) return [];
  const h = Math.round(clamp(Number.isFinite(height) && height > 0 ? height : 48, 8, 2160));
  return withInput(blob, async (input) => {
    const track = await requireVideo(input);
    const [first, end] = await videoSpan(track);
    const last = Math.max(first, end - 1e-3);
    // canvasesAtTimestamps decodes each packet at most once when timestamps are sorted.
    const order = times
      .map((t, i) => ({ t: clamp(Number.isFinite(t) ? t : first, first, last), i }))
      .sort((a, b) => a.t - b.t || a.i - b.i);
    const sink = new CanvasSink(track, { height: h, poolSize: 2 });
    const out: (ImageBitmap | null)[] = new Array<ImageBitmap | null>(times.length).fill(null);
    try {
      let k = 0;
      for await (const frame of sink.canvasesAtTimestamps(order.map((o) => o.t))) {
        throwIfAborted(signal);
        const slot = order[k++];
        // Awaited before the next frame is pulled, so the pooled canvas is not reused under us.
        if (frame && slot) out[slot.i] = await createImageBitmap(frame.canvas);
        if (k >= order.length) break;
      }
      if (out.some((b) => b === null)) {
        // Times before the first decodable frame: show the first frame instead.
        const firstFrame = (await sink.getCanvas(first)) ?? null;
        if (!firstFrame) throw new MediaFileError('empty');
        for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = await createImageBitmap(firstFrame.canvas);
      }
      throwIfAborted(signal);
      return out as ImageBitmap[];
    } catch (e) {
      for (const b of out) b?.close();
      throw e;
    }
  });
}

/** Re-exported for callers that build their own abortable flows on top of these helpers. */
export { abortError };
