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

export function isRecordingSupported(): boolean { throw new Error('TODO'); }

/** Enumerate devices (requests mic/cam permission briefly if labels are hidden and `withLabels`). */
export async function listDevices(withLabels?: boolean): Promise<DeviceList> { void withLabels; throw new Error('TODO'); }

export class ScreenRecorder {
  constructor() {}
  get state(): RecorderState { return 'idle'; }
  on<K extends keyof RecorderEvents>(type: K, cb: (v: RecorderEvents[K]) => void): () => void { void type; void cb; throw new Error('TODO'); }
  /** Webcam-only preview stream for the setup screen (does not record). */
  async startCameraPreview(deviceId?: string): Promise<MediaStream> { void deviceId; throw new Error('TODO'); }
  stopCameraPreview(): void {}
  /** Ask for screen (+ mic/cam) access. Resolves when streams are ready. User cancel → rejects with name 'NotAllowedError'. */
  async acquire(opts: RecorderOptions): Promise<void> { void opts; throw new Error('TODO'); }
  /** The live screen stream (for an in-page preview), after acquire(). */
  get screenStream(): MediaStream | null { return null; }
  get webcamStream(): MediaStream | null { return null; }
  /** Run countdown then start recording. */
  async start(): Promise<void> { throw new Error('TODO'); }
  pause(): void {}
  resume(): void {}
  /** Stop and return blobs. Also triggered automatically when the user ends the share from the browser UI (emit state 'stopping' → 'done'). */
  async stop(): Promise<RecordingResult> { throw new Error('TODO'); }
  /** Abort everything and release devices. */
  cancel(): void {}
  /** Result of the last finished recording (when stop happened via browser UI). */
  get result(): RecordingResult | null { return null; }
}
