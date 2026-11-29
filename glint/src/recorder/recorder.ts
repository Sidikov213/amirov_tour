/**
 * OWNER: agent "recorder" (Phase 1).
 * Screen + webcam + microphone (+ system/tab audio) recording with MediaRecorder.
 */
import type { Seconds } from '../core/types';

export type RecorderState = 'idle' | 'acquiring' | 'ready' | 'countdown' | 'recording' | 'paused' | 'stopping' | 'done' | 'error';

export interface RecorderOptions {
  /** Capture system/tab audio offered by getDisplayMedia. */
  systemAudio: boolean;
  mic: boolean;
  micDeviceId?: string;
  webcam: boolean;
  webcamDeviceId?: string;
  /** Seconds of countdown before recording starts (0 = none). */
  countdown: 0 | 3 | 5 | 10;
  frameRate: 30 | 60;
  /** 'high' = higher bitrate (≈ 12 Mbps @1080p), 'standard' ≈ 6 Mbps. */
  quality: 'standard' | 'high';
  /** Max resolution for the captured screen (shorter side). Default 2160. */
  maxShortSide?: number;
}

export interface RecordingResult {
  screen: Blob;
  webcam: Blob | null;
  /** Wall-clock recorded duration excluding pauses. */
  duration: Seconds;
  screenMimeType: string;
  webcamMimeType: string | null;
  /** Screen video size as reported by the capture track. */
  width: number;
  height: number;
}

export interface DeviceList {
  mics: MediaDeviceInfo[];
  cams: MediaDeviceInfo[];
}

export interface RecorderEvents {
  state: RecorderState;
  /** Elapsed recorded seconds (excl. pauses), ~4x per second while recording. */
  tick: Seconds;
  /** Countdown seconds remaining. */
  countdown: number;
  /** Mic level 0..1, ~20x per second while acquiring/recording. */
  level: number;
  error: Error;
}

// ---------------------------------------------------------------------------
// Support / devices
// ---------------------------------------------------------------------------

export function isRecordingSupported(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const md = navigator.mediaDevices;
  return (
    window.isSecureContext !== false &&
    !!md &&
    typeof md.getDisplayMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  );
}

function stopStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const t of stream.getTracks()) {
    try { t.stop(); } catch { /* already stopped */ }
  }
}

function splitDevices(all: MediaDeviceInfo[]): DeviceList {
  return {
    mics: all.filter((d) => d.kind === 'audioinput'),
    cams: all.filter((d) => d.kind === 'videoinput'),
  };
}

/** Enumerate devices (requests mic/cam permission briefly if labels are hidden and `withLabels`). */
export async function listDevices(withLabels = false): Promise<DeviceList> {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!md?.enumerateDevices) return { mics: [], cams: [] };
  let all = await md.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
  const io = all.filter((d) => d.kind === 'audioinput' || d.kind === 'videoinput');
  if (withLabels && io.length > 0 && io.some((d) => !d.label) && md.getUserMedia) {
    // Labels are hidden until permission is granted. Ask for mic and cam separately so one
    // missing/denied device does not block the other.
    const hasMic = io.some((d) => d.kind === 'audioinput');
    const hasCam = io.some((d) => d.kind === 'videoinput');
    for (const [wanted, constraints] of [
      [hasMic, { audio: true }],
      [hasCam, { video: true }],
    ] as const) {
      if (!wanted) continue;
      try {
        stopStream(await md.getUserMedia(constraints));
      } catch { /* denied or unavailable: tolerated */ }
    }
    all = await md.enumerateDevices().catch(() => all);
  }
  return splitDevices(all);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SCREEN_MIME_PREFERENCE = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=h264,opus',
  'video/webm',
  'video/mp4',
];
// The webcam is video only and a secondary stream: prefer the cheaper-to-encode VP8 so
// two realtime encoders do not starve the screen capture.
const WEBCAM_MIME_PREFERENCE = [
  'video/webm;codecs=vp8',
  'video/webm;codecs=vp9',
  'video/webm;codecs=h264',
  'video/webm',
  'video/mp4',
];

function pickMimeType(prefs: string[]): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined;
  return prefs.find((m) => MediaRecorder.isTypeSupported(m));
}

/** ≈12 Mbps at 1080p30 for 'high', half for 'standard'; scales with pixel count and (sub-linearly) fps. */
export function computeVideoBitrate(width: number, height: number, fps: number, quality: 'standard' | 'high'): number {
  const w = width > 0 ? width : 1920;
  const h = height > 0 ? height : 1080;
  const pixelScale = (w * h) / (1920 * 1080);
  // Motion costs bits but not linearly: 60fps needs ~1.6x of 30fps, not 2x.
  const fpsScale = Math.pow(Math.max(1, fps) / 30, 0.7);
  const base = quality === 'high' ? 12_000_000 : 6_000_000;
  const bps = base * pixelScale * fpsScale;
  return Math.round(Math.min(40_000_000, Math.max(4_000_000, bps)));
}

const WEBCAM_BITRATE = 2_500_000;
const AUDIO_BITRATE = 160_000;
const TIMESLICE_MS = 1000;
const STOP_TIMEOUT_MS = 8000;

function abortError(message: string): DOMException {
  return new DOMException(message, 'AbortError');
}

/** One MediaRecorder with its collected chunks and a promise that settles when it has fully stopped. */
class RecorderChannel {
  readonly chunks: Blob[] = [];
  readonly finished: Promise<void>;
  error: Error | null = null;

  constructor(readonly recorder: MediaRecorder, onError: (e: Error) => void) {
    this.finished = new Promise<void>((resolve) => {
      recorder.addEventListener('dataavailable', (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      });
      recorder.addEventListener('stop', () => resolve());
      recorder.addEventListener('error', (e) => {
        const err = (e as Event & { error?: Error }).error ?? new Error('MediaRecorder error');
        this.error = err;
        onError(err);
      });
    });
  }

  get active(): boolean { return this.recorder.state !== 'inactive'; }

  stop(): void {
    try {
      if (this.recorder.state !== 'inactive') this.recorder.stop();
    } catch { /* already stopped */ }
  }

  blob(type: string): Blob | null {
    const b = new Blob(this.chunks, { type });
    return b.size > 0 ? b : null;
  }
}

type Listener<K extends keyof RecorderEvents> = (v: RecorderEvents[K]) => void;

export class ScreenRecorder {
  private _state: RecorderState = 'idle';
  private listeners: { [K in keyof RecorderEvents]: Set<Listener<K>> } = {
    state: new Set(), tick: new Set(), countdown: new Set(), level: new Set(), error: new Set(),
  };
  private _warnings: string[] = [];
  private _result: RecordingResult | null = null;

  private displayStream: MediaStream | null = null;
  private screenVideoStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private camStream: MediaStream | null = null;
  private previewStream: MediaStream | null = null;
  /** Bumped by every preview start/stop: a getUserMedia that resolves after a newer call is stale. */
  private previewEpoch = 0;
  private recordStream: MediaStream | null = null;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private levelBuf: Float32Array<ArrayBuffer> | null = null;
  private smoothedLevel = 0;
  private levelTimer: ReturnType<typeof setInterval> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  private opts: RecorderOptions | null = null;
  private screenCh: RecorderChannel | null = null;
  private camCh: RecorderChannel | null = null;
  private screenMime = '';
  private camMime: string | null = null;
  private acquiredSize = { width: 0, height: 0 };

  private elapsedBefore = 0; // seconds accumulated before the current running segment
  private segmentStart = 0; // performance.now() when the current segment began
  private frozenDuration: number | null = null;

  private countdownCancel: (() => void) | null = null;
  private stopPromise: Promise<RecordingResult> | null = null;
  /** Bumped on every acquire/cancel so stale async continuations can detect they were superseded. */
  private epoch = 0;

  get state(): RecorderState { return this._state; }
  /** Non-fatal problems from the last acquire() (e.g. mic denied, no system audio shared). */
  get warnings(): readonly string[] { return this._warnings; }

  on<K extends keyof RecorderEvents>(type: K, cb: (v: RecorderEvents[K]) => void): () => void {
    const set = this.listeners[type] as Set<Listener<K>>;
    set.add(cb);
    return () => { set.delete(cb); };
  }

  private emit<K extends keyof RecorderEvents>(type: K, value: RecorderEvents[K]): void {
    for (const cb of Array.from(this.listeners[type] as Set<Listener<K>>)) {
      try { cb(value); } catch (e) { console.error('[recorder] listener threw', e); }
    }
  }

  private setState(s: RecorderState): void {
    if (this._state === s) return;
    this._state = s;
    this.emit('state', s);
  }

  // --- camera preview -----------------------------------------------------

  /**
   * Webcam-only preview stream for the setup screen (does not record). Rejects with an AbortError when a
   * newer start/stop (or acquire) superseded this call while the camera was opening; that stream is stopped.
   */
  async startCameraPreview(deviceId?: string): Promise<MediaStream> {
    this.stopCameraPreview();
    const epoch = this.previewEpoch;
    const stream = await navigator.mediaDevices.getUserMedia({ video: this.cameraConstraints(deviceId) });
    if (epoch !== this.previewEpoch) {
      stopStream(stream); // nobody tracks it: leaving it open would keep the camera (and its light) on
      throw abortError('Camera preview superseded');
    }
    this.previewStream = stream;
    return stream;
  }

  stopCameraPreview(): void {
    this.previewEpoch++;
    stopStream(this.previewStream);
    this.previewStream = null;
  }

  private cameraConstraints(deviceId?: string): MediaTrackConstraints {
    return {
      ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    };
  }

  // --- acquire ------------------------------------------------------------

  /** Ask for screen (+ mic/cam) access. Resolves when streams are ready. User cancel → rejects with name 'NotAllowedError'. */
  async acquire(opts: RecorderOptions): Promise<void> {
    if (!isRecordingSupported()) throw new Error('Screen recording is not supported in this browser.');
    if (!['idle', 'done', 'error'].includes(this._state)) {
      throw new Error(`Cannot acquire while recorder is "${this._state}".`);
    }
    this.releaseAll();
    this._result = null;
    this._warnings = [];
    this.opts = opts;
    const epoch = ++this.epoch;
    this.setState('acquiring');

    try {
      // Screen first: getDisplayMedia needs a fresh user activation, which a slow
      // mic/cam permission prompt could otherwise let expire.
      this.displayStream = await navigator.mediaDevices.getDisplayMedia(this.displayConstraints(opts));
      if (epoch !== this.epoch) { stopStream(this.displayStream); throw abortError('Acquire superseded'); }

      const videoTrack = this.displayStream.getVideoTracks()[0];
      if (!videoTrack) throw new Error('No video track was shared.');
      try { videoTrack.contentHint = 'detail'; } catch { /* unsupported */ }
      videoTrack.addEventListener('ended', () => this.onScreenEnded());
      const settings = videoTrack.getSettings();
      this.acquiredSize = { width: settings.width ?? 0, height: settings.height ?? 0 };
      this.screenVideoStream = new MediaStream([videoTrack]);

      const [mic, cam] = await Promise.all([
        opts.mic ? this.openMic(opts.micDeviceId) : null,
        opts.webcam ? this.openCamera(opts.webcamDeviceId) : null,
      ]);
      if (epoch !== this.epoch) { stopStream(mic); stopStream(cam); throw abortError('Acquire superseded'); }
      this.micStream = mic;
      this.camStream = cam;

      if (opts.systemAudio && this.displayStream.getAudioTracks().length === 0) {
        this._warnings.push('System audio was not shared. Tick "Share audio" in the browser picker to include it.');
      }
      this.buildAudioGraph();
      this.recordStream = new MediaStream([videoTrack, ...this.outputAudioTracks()]);

      this.startLevelMeter();
      this.setState('ready');
    } catch (e) {
      if (epoch === this.epoch) {
        this.releaseAll();
        this.setState('idle');
      }
      throw e instanceof Error ? e : new Error(String(e));
    }
  }

  private displayConstraints(opts: RecorderOptions): DisplayMediaStreamOptions {
    const short = opts.maxShortSide ?? 2160;
    // Non-standard / Chromium-only hints; cast because lib.dom does not know them all.
    const video = {
      frameRate: { ideal: opts.frameRate },
      width: { ideal: Math.round((short * 16) / 9) },
      height: { ideal: short },
      cursor: 'always',
      displaySurface: 'monitor',
    } as MediaTrackConstraints;
    const options = {
      video,
      audio: opts.systemAudio ? ({ suppressLocalAudioPlayback: false } as MediaTrackConstraints) : false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
      systemAudio: 'include',
    } as DisplayMediaStreamOptions;
    return options;
  }

  private async openMic(deviceId?: string): Promise<MediaStream | null> {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : 'Error';
      this._warnings.push(
        name === 'NotAllowedError' ? 'Microphone access was denied; recording without microphone.'
          : name === 'NotFoundError' ? 'No microphone found; recording without microphone.'
          : 'Microphone unavailable; recording without microphone.',
      );
      return null;
    }
  }

  private async openCamera(deviceId?: string): Promise<MediaStream | null> {
    // Reuse the setup-screen preview if it is live (avoids re-opening the same camera).
    const prev = this.previewStream;
    if (prev) {
      const track = prev.getVideoTracks()[0];
      const matches = !deviceId || track?.getSettings().deviceId === deviceId;
      if (track && track.readyState === 'live' && matches) {
        this.previewEpoch++; // a preview still opening must not replace it
        this.previewStream = null; // ownership moves to the recorder
        return prev;
      }
    }
    this.stopCameraPreview(); // also cancels a preview that is still opening
    try {
      return await navigator.mediaDevices.getUserMedia({ video: this.cameraConstraints(deviceId) });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : 'Error';
      this._warnings.push(
        name === 'NotAllowedError' ? 'Camera access was denied; recording without webcam.'
          : name === 'NotFoundError' ? 'No camera found; recording without webcam.'
          : 'Camera unavailable; recording without webcam.',
      );
      return null;
    }
  }

  /**
   * Builds the Web Audio graph: mic level analyser, and when both system audio and mic exist,
   * a mixer (both → MediaStreamDestination) so the recording has exactly ONE audio track.
   */
  private mixedTrack: MediaStreamTrack | null = null;

  private buildAudioGraph(): void {
    this.mixedTrack = null;
    const sysTracks = this.displayStream?.getAudioTracks() ?? [];
    const micTracks = this.micStream?.getAudioTracks() ?? [];
    if (sysTracks.length === 0 && micTracks.length === 0) return;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) {
      this._warnings.push('Web Audio is unavailable; audio levels and mixing are disabled.');
      return;
    }
    try {
      const ctx = new Ctx();
      this.audioCtx = ctx;
      void ctx.resume().catch(() => undefined);
      if (micTracks.length > 0 && this.micStream) {
        const micSrc = ctx.createMediaStreamSource(this.micStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        micSrc.connect(analyser); // analysers are pulled automatically, no destination needed
        this.analyser = analyser;
        this.levelBuf = new Float32Array(analyser.fftSize);
        if (sysTracks.length > 0 && this.displayStream) {
          const dest = ctx.createMediaStreamDestination();
          micSrc.connect(dest);
          ctx.createMediaStreamSource(new MediaStream(sysTracks)).connect(dest);
          this.mixedTrack = dest.stream.getAudioTracks()[0] ?? null;
        }
      }
    } catch (e) {
      console.warn('[recorder] audio graph failed, falling back to raw tracks', e);
      this._warnings.push('Audio mixing failed; using a single audio source.');
      this.mixedTrack = null;
    }
  }

  private outputAudioTracks(): MediaStreamTrack[] {
    if (this.mixedTrack) return [this.mixedTrack];
    const sys = this.displayStream?.getAudioTracks() ?? [];
    const mic = this.micStream?.getAudioTracks() ?? [];
    // Prefer the mic when mixing is impossible, otherwise system audio.
    const pick = mic[0] ?? sys[0];
    return pick ? [pick] : [];
  }

  /** RMS → dBFS → 0..1 (-60 dB = 0, -6 dB ≈ 0.9), fast attack / slow release for a readable meter. */
  private startLevelMeter(): void {
    if (!this.analyser || !this.levelBuf) return;
    const analyser = this.analyser;
    const buf = this.levelBuf;
    this.smoothedLevel = 0;
    this.levelTimer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const db = rms > 1e-5 ? 20 * Math.log10(rms) : -100;
      const raw = Math.min(1, Math.max(0, (db + 60) / 54));
      this.smoothedLevel = raw > this.smoothedLevel ? raw : this.smoothedLevel * 0.8 + raw * 0.2;
      this.emit('level', this.smoothedLevel);
    }, 50);
  }

  /** The live screen stream (video only, for an in-page preview), after acquire(). */
  get screenStream(): MediaStream | null { return this.screenVideoStream; }
  get webcamStream(): MediaStream | null { return this.camStream; }
  /** Result of the last finished recording (when stop happened via browser UI). */
  get result(): RecordingResult | null { return this._result; }

  // --- start / pause / resume ---------------------------------------------

  /** Run countdown then start recording. Rejects with AbortError if cancelled during the countdown. */
  async start(): Promise<void> {
    if (this._state !== 'ready' || !this.opts || !this.recordStream) {
      throw new Error(`Cannot start while recorder is "${this._state}".`);
    }
    const epoch = this.epoch;
    const seconds = this.opts.countdown;
    if (seconds > 0) {
      this.setState('countdown');
      for (let remaining = seconds; remaining > 0; remaining--) {
        this.emit('countdown', remaining);
        const completed = await this.waitOneSecond();
        if (!completed || epoch !== this.epoch || (this._state as RecorderState) !== 'countdown') {
          throw abortError('Countdown cancelled');
        }
      }
      this.emit('countdown', 0);
    }
    // The share may have ended during the countdown.
    const track = this.displayStream?.getVideoTracks()[0];
    if (!track || track.readyState !== 'live') throw abortError('Screen sharing ended');
    this.beginRecording();
  }

  private waitOneSecond(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => { this.countdownCancel = null; resolve(true); }, 1000);
      this.countdownCancel = () => { clearTimeout(timer); this.countdownCancel = null; resolve(false); };
    });
  }

  private beginRecording(): void {
    const opts = this.opts;
    const stream = this.recordStream;
    if (!opts || !stream) return;
    const settings = stream.getVideoTracks()[0]?.getSettings() ?? {};
    const w = settings.width ?? this.acquiredSize.width;
    const h = settings.height ?? this.acquiredSize.height;
    const fps = settings.frameRate ?? opts.frameRate;

    const screenType = pickMimeType(SCREEN_MIME_PREFERENCE);
    const screenRec = new MediaRecorder(stream, {
      ...(screenType ? { mimeType: screenType } : {}),
      videoBitsPerSecond: computeVideoBitrate(w, h, fps, opts.quality),
      audioBitsPerSecond: AUDIO_BITRATE,
      // Frequent key frames: fast seeking in the editor and parallel auto-zoom analysis.
      // Ignored by browsers that don't support it.
      videoKeyFrameIntervalDuration: 2000,
    } as MediaRecorderOptions);
    this.screenMime = screenRec.mimeType || screenType || 'video/webm';
    this.screenCh = new RecorderChannel(screenRec, (e) => this.onRecorderError(e));

    let camRec: MediaRecorder | null = null;
    const camVideo = this.camStream?.getVideoTracks()[0];
    if (camVideo && camVideo.readyState === 'live') {
      try {
        const camType = pickMimeType(WEBCAM_MIME_PREFERENCE);
        camRec = new MediaRecorder(new MediaStream([camVideo]), {
          ...(camType ? { mimeType: camType } : {}),
          videoBitsPerSecond: WEBCAM_BITRATE,
          videoKeyFrameIntervalDuration: 2000,
        } as MediaRecorderOptions);
        this.camMime = camRec.mimeType || camType || 'video/webm';
        this.camCh = new RecorderChannel(camRec, () => { this._warnings.push('Webcam recording failed.'); });
        camVideo.addEventListener('ended', () => this._warnings.push('Camera disconnected during recording.'));
      } catch (e) {
        this._warnings.push('Could not record the webcam.');
        console.warn('[recorder] webcam recorder failed', e);
      }
    }
    for (const t of this.micStream?.getAudioTracks() ?? []) {
      t.addEventListener('ended', () => this._warnings.push('Microphone disconnected during recording.'));
    }

    // Start both in the same tick for minimal offset between the two files.
    screenRec.start(TIMESLICE_MS);
    camRec?.start(TIMESLICE_MS);

    this.elapsedBefore = 0;
    this.frozenDuration = null;
    this.segmentStart = performance.now();
    this.tickTimer = setInterval(() => this.emit('tick', this.elapsed()), 250);
    this.setState('recording');
    this.emit('tick', 0);
  }

  /** Recorded seconds excluding paused time. Uses performance.now() so hidden-tab timer throttling cannot drift it. */
  private elapsed(): number {
    if (this.frozenDuration !== null) return this.frozenDuration;
    const running = this._state === 'recording' ? (performance.now() - this.segmentStart) / 1000 : 0;
    return this.elapsedBefore + running;
  }

  pause(): void {
    if (this._state !== 'recording') return;
    this.elapsedBefore = this.elapsed();
    try { this.screenCh?.recorder.pause(); } catch { /* ignore */ }
    try { if (this.camCh?.active) this.camCh.recorder.pause(); } catch { /* ignore */ }
    this.setState('paused');
    this.emit('tick', this.elapsedBefore);
  }

  resume(): void {
    if (this._state !== 'paused') return;
    try { this.screenCh?.recorder.resume(); } catch { /* ignore */ }
    try { if (this.camCh?.active) this.camCh.recorder.resume(); } catch { /* ignore */ }
    this.segmentStart = performance.now();
    this.setState('recording');
  }

  // --- stop / cancel ------------------------------------------------------

  /** Stop and return blobs. Also triggered automatically when the user ends the share from the browser UI. */
  async stop(): Promise<RecordingResult> {
    switch (this._state) {
      case 'recording':
      case 'paused':
        return this.finalize();
      case 'stopping':
        if (this.stopPromise) return this.stopPromise;
        throw new Error('Recorder is stopping.');
      case 'done':
        if (this._result) return this._result;
        throw new Error('Nothing was recorded.');
      case 'countdown':
        this.cancel();
        throw abortError('Countdown cancelled');
      default:
        throw new Error('Nothing was recorded.');
    }
  }

  private finalize(): Promise<RecordingResult> {
    if (this.stopPromise) return this.stopPromise;
    this.frozenDuration = this.elapsed();
    this.setState('stopping');
    this.stopPromise = this.finalizeAsync().finally(() => { this.stopPromise = null; });
    return this.stopPromise;
  }

  private async finalizeAsync(): Promise<RecordingResult> {
    const screenCh = this.screenCh;
    const camCh = this.camCh;
    if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; }
    const size = this.currentSize();
    screenCh?.stop();
    camCh?.stop();
    const timeout = new Promise<void>((r) => setTimeout(r, STOP_TIMEOUT_MS));
    await Promise.race([
      Promise.all([screenCh?.finished, camCh?.finished]).then(() => undefined),
      timeout,
    ]);
    const duration = this.frozenDuration ?? 0;
    const screen = screenCh?.blob(this.screenMime);
    this.releaseAll();
    if (!screen) {
      const err = screenCh?.error ?? new Error('The recording is empty.');
      this.setState('error');
      this.emit('error', err);
      throw err;
    }
    const webcam = camCh ? camCh.blob(this.camMime ?? 'video/webm') : null;
    const result: RecordingResult = {
      screen,
      webcam,
      duration,
      screenMimeType: this.screenMime,
      webcamMimeType: webcam ? this.camMime : null,
      width: size.width,
      height: size.height,
    };
    this._result = result;
    this.setState('done');
    return result;
  }

  private currentSize(): { width: number; height: number } {
    const s = this.displayStream?.getVideoTracks()[0]?.getSettings();
    return {
      width: Math.round(s?.width || this.acquiredSize.width),
      height: Math.round(s?.height || this.acquiredSize.height),
    };
  }

  /** Abort everything and release devices. */
  cancel(): void {
    this.epoch++;
    this.countdownCancel?.();
    this.screenCh?.stop();
    this.camCh?.stop();
    this.releaseAll();
    this._result = null;
    this.stopPromise = null;
    this.frozenDuration = null;
    this.setState('idle');
  }

  private onScreenEnded(): void {
    switch (this._state) {
      case 'recording':
      case 'paused':
        // User pressed the browser's "Stop sharing": finish the recording and keep the result.
        this.finalize().catch(() => undefined);
        break;
      case 'countdown':
      case 'ready':
      case 'acquiring':
        this.cancel();
        this.emit('error', abortError('Screen sharing ended before recording started.'));
        break;
      default:
        break;
    }
  }

  private onRecorderError(e: Error): void {
    this.emit('error', e);
    // Salvage whatever was captured so far.
    if (this._state === 'recording' || this._state === 'paused') this.finalize().catch(() => undefined);
  }

  private releaseAll(): void {
    if (this.levelTimer) { clearInterval(this.levelTimer); this.levelTimer = null; }
    if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; }
    stopStream(this.displayStream);
    stopStream(this.micStream);
    stopStream(this.camStream);
    stopStream(this.recordStream);
    this.mixedTrack?.stop();
    this.mixedTrack = null;
    this.displayStream = this.micStream = this.camStream = this.recordStream = this.screenVideoStream = null;
    this.analyser = null;
    this.levelBuf = null;
    const ctx = this.audioCtx;
    this.audioCtx = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
    this.screenCh = null;
    this.camCh = null;
    // previewStream is independent of a session and stays until stopCameraPreview().
  }
}
