/**
 * MP4 / WebM / GIF export of video projects.
 *
 * MP4/WebM: frames are rendered in order onto one canvas and captured by a mediabunny CanvasSource
 * (awaiting add() applies encoder backpressure). The edited soundtrack is produced CONCURRENTLY by
 * audio.ts into an AudioSampleSource, so the muxer receives both tracks interleaved and never has
 * to hold a whole track back.
 *
 * GIF: the same frames are copied into a CPU-readable canvas and fed to GifWriter (gif.ts).
 */
import {
  AudioSampleSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  WebMOutputFormat,
  type AudioCodec,
  type InputAudioTrack,
  type Quality,
} from 'mediabunny';
import { codecLabel } from '../media/errors';
import { createCanvas, releaseCanvas } from '../render/canvas';
import { preloadRenderFonts } from '../render/compositor';
import type { ExportOptions, ExportProgress, ExportQuality, ExportResult, Project, ProjectMedia } from '../types';
import { planSoundtrack, writeSoundtrack, type SoundtrackPlan } from './audio';
import { probeCapabilities } from './capabilities';
import { asExportError, ExportError, exportCanceled, throwIfCanceled } from './errors';
import { GifWriter } from './gif';
import { fileNameFor } from './naming';
import { ProgressReporter, yieldToEventLoop } from './progress';
import { RenderSession } from './session';
import { gifExportSize, gifFrameDelayMs, sanitizeGifFps, screenSizeOf, videoExportSize } from './sizing';

export interface ExportControl {
  signal?: AbortSignal;
  onProgress?: (p: ExportProgress) => void;
}

const VIDEO_QUALITY: Record<ExportQuality, Quality> = {
  low: QUALITY_LOW,
  medium: QUALITY_MEDIUM,
  high: QUALITY_HIGH,
  'very-high': QUALITY_VERY_HIGH,
};

/** Yield to the event loop at least this often (ms) so progress can paint during long exports. */
const YIELD_INTERVAL_MS = 40;
/** Max wait for the audio task to wind down after a failure / cancel. */
const AUDIO_SETTLE_MS = 1000;

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function sanitizeVideoFps(fps: number): 24 | 30 | 60 {
  return fps === 24 || fps === 60 ? fps : 30;
}

interface AudioPlan {
  track: InputAudioTrack;
  codec: AudioCodec;
  sampleRate: number;
  channels: number;
  plan: SoundtrackPlan;
}

/** Decide whether (and how) the soundtrack is exported. Null → video only. */
async function planAudio(session: RenderSession, project: Project, codec: AudioCodec | null): Promise<AudioPlan | null> {
  if (!codec || project.settings.audio.muted) return null;
  let track: InputAudioTrack | null = null;
  try {
    track = await session.screenInput.getPrimaryAudioTrack();
    if (track && !(await track.canDecode())) {
      console.warn('[export] the recording\'s audio codec cannot be decoded; exporting video only');
      track = null;
    }
  } catch (e) {
    console.warn('[export] could not read the recording\'s audio; exporting video only', e);
    track = null;
  }
  if (!track) return null;
  const [srcRate, srcChannels] = await Promise.all([track.getSampleRate(), track.getNumberOfChannels()]);
  // Opus is always 48 kHz; AAC keeps the common source rates as they are (no resampling).
  const sampleRate = codec === 'opus' ? 48000 : srcRate === 44100 || srcRate === 48000 ? srcRate : 48000;
  const plan = planSoundtrack(project.clips, project.settings.audio, sampleRate);
  if (!plan.audible) return null;
  return { track, codec, sampleRate, channels: srcChannels >= 2 ? 2 : 1, plan };
}

/** Render + encode an MP4 or WebM. */
export async function encodeVideo(project: Project, media: ProjectMedia, opts: ExportOptions, ctl?: ExportControl): Promise<ExportResult> {
  const signal = ctl?.signal;
  const reporter = new ProgressReporter(ctl?.onProgress);
  throwIfCanceled(signal);
  reporter.stage('preparing');

  const fps = sanitizeVideoFps(opts.fps);
  const size = videoExportSize(project.settings, screenSizeOf(project), opts.resolution);
  await preloadRenderFonts();
  const caps = await probeCapabilities(size, fps);
  const cap = opts.format === 'mp4' ? caps.mp4 : caps.webm;
  if (!cap) throw new ExportError(typeof VideoEncoder === 'undefined' ? 'environment' : 'codec');
  throwIfCanceled(signal);

  const session = await RenderSession.open({ project, media, size, fps, signal });
  let output: Output | null = null;
  let audioTask: Promise<void> | null = null;
  const onAbort = (): void => {
    if (output && (output.state === 'pending' || output.state === 'started')) void output.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort);
  try {
    const audio = await planAudio(session, project, cap.audio);
    throwIfCanceled(signal);
    const format = opts.format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat();
    const target = new BufferTarget();
    output = new Output({ format, target });

    const videoSource = new CanvasSource(session.canvas, {
      codec: cap.video,
      quality: VIDEO_QUALITY[opts.quality] ?? QUALITY_HIGH,
      keyFrameInterval: 2,
      latencyMode: 'quality',
    });
    output.addVideoTrack(videoSource, { frameRate: fps });
    let audioSource: AudioSampleSource | null = null;
    if (audio) {
      audioSource = new AudioSampleSource({ codec: audio.codec, quality: QUALITY_HIGH });
      output.addAudioTrack(audioSource);
    }
    await output.start();

    // Soundtrack runs alongside the frames; its failure surfaces at the next frame.
    let audioFraction = 0;
    let waitingForAudio = false;
    let audioError: unknown = null;
    const onAudioProgress = (f: number): void => {
      audioFraction = f;
      if (waitingForAudio) reporter.stage('audio', f);
    };
    audioTask =
      audio && audioSource
        ? runSoundtrack(audio, audioSource, signal, onAudioProgress).catch((e: unknown) => {
            audioError = e;
          })
        : null;

    reporter.setTotalFrames(session.totalFrames);
    reporter.stage('rendering');
    const frameDuration = 1 / fps;
    let lastYield = now();
    for (let i = 0; i < session.totalFrames; i++) {
      throwIfCanceled(signal);
      if (audioError) throw audioError;
      await session.renderFrame(i);
      await videoSource.add(i * frameDuration, frameDuration);
      reporter.frame(i + 1);
      if (now() - lastYield > YIELD_INTERVAL_MS) {
        await yieldToEventLoop();
        lastYield = now();
      }
    }
    videoSource.close();

    if (audioTask) {
      if (audioFraction < 1) {
        waitingForAudio = true;
        reporter.stage('audio', audioFraction);
      }
      await audioTask;
      if (audioError) throw audioError;
    }
    throwIfCanceled(signal);
    reporter.stage('finalizing');
    await output.finalize();
    throwIfCanceled(signal); // aborted while finalizing: the caller asked for no file
    const buffer = target.buffer;
    if (!buffer || buffer.byteLength === 0) throw new ExportError('encode');

    const mimeType = format.mimeType;
    const blob = new Blob([buffer], { type: mimeType });
    reporter.stage('done', 1);
    return {
      blob,
      mimeType,
      fileName: fileNameFor(project.name, opts.format),
      codecs: audio ? `${codecLabel(cap.video)} + ${codecLabel(audio.codec)}` : codecLabel(cap.video),
    };
  } catch (e) {
    if (output && output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    // Let the soundtrack notice the cancel before its Input is disposed (bounded: never hang here).
    if (audioTask) await Promise.race([audioTask, delay(AUDIO_SETTLE_MS)]);
    if (signal?.aborted) throw exportCanceled();
    throw asExportError(e, 'encode');
  } finally {
    signal?.removeEventListener('abort', onAbort);
    session.dispose();
  }
}

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function runSoundtrack(audio: AudioPlan, source: AudioSampleSource, signal: AbortSignal | undefined, onProgress: (f: number) => void): Promise<void> {
  try {
    await writeSoundtrack(audio.track, {
      plan: audio.plan,
      sampleRate: audio.sampleRate,
      channels: audio.channels,
      target: source,
      signal,
      onProgress,
    });
  } finally {
    try {
      source.close();
    } catch {
      /* output already canceled */
    }
  }
}

/** Render + encode an animated GIF. */
export async function encodeGif(project: Project, media: ProjectMedia, opts: ExportOptions, ctl?: ExportControl): Promise<ExportResult> {
  const signal = ctl?.signal;
  const reporter = new ProgressReporter(ctl?.onProgress);
  throwIfCanceled(signal);
  reporter.stage('preparing');

  const fps = sanitizeGifFps(opts.gifFps);
  const size = gifExportSize(project.settings, screenSizeOf(project), opts.gifWidth);
  await preloadRenderFonts();
  const session = await RenderSession.open({ project, media, size, fps, signal });
  // Never read pixels back from the render canvas itself (it would lose GPU acceleration).
  const readCanvas = createCanvas(size.w, size.h);
  try {
    const read = readCanvas?.getContext('2d', { willReadFrequently: true, alpha: false }) as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (!read) throw new ExportError('environment');
    const gif = new GifWriter(size.w, size.h);

    reporter.setTotalFrames(session.totalFrames);
    reporter.stage('rendering');
    let lastYield = now();
    for (let i = 0; i < session.totalFrames; i++) {
      throwIfCanceled(signal);
      await session.renderFrame(i);
      read.drawImage(session.canvas, 0, 0);
      const pixels = read.getImageData(0, 0, size.w, size.h).data;
      gif.addFrame(pixels, gifFrameDelayMs(i, fps));
      reporter.frame(i + 1);
      if (now() - lastYield > YIELD_INTERVAL_MS) {
        await yieldToEventLoop();
        lastYield = now();
      }
    }
    throwIfCanceled(signal);
    reporter.stage('finalizing');
    const bytes = gif.finish();
    throwIfCanceled(signal);
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
    reporter.stage('done', 1);
    return { blob, mimeType: 'image/gif', fileName: fileNameFor(project.name, 'gif'), codecs: 'GIF' };
  } catch (e) {
    if (signal?.aborted) throw exportCanceled();
    throw asExportError(e, 'encode');
  } finally {
    releaseCanvas(readCanvas);
    session.dispose();
  }
}
