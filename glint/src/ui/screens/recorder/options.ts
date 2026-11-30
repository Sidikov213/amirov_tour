/** Persisted recorder options + small pure helpers for the recorder screen. */
import type { RecorderOptions } from '../../../recorder/recorder';

const KEY = 'glint.recorder.options';

export const DEFAULT_OPTIONS: RecorderOptions = {
  systemAudio: false,
  mic: false,
  webcam: false,
  countdown: 3,
  frameRate: 30,
  quality: 'high',
};

export function loadOptions(): RecorderOptions {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_OPTIONS };
    const o = JSON.parse(raw) as Partial<RecorderOptions>;
    return {
      systemAudio: o.systemAudio === true,
      mic: o.mic === true,
      micDeviceId: typeof o.micDeviceId === 'string' && o.micDeviceId ? o.micDeviceId : undefined,
      webcam: o.webcam === true,
      webcamDeviceId: typeof o.webcamDeviceId === 'string' && o.webcamDeviceId ? o.webcamDeviceId : undefined,
      countdown: o.countdown === 0 || o.countdown === 3 || o.countdown === 5 || o.countdown === 10 ? o.countdown : 3,
      frameRate: o.frameRate === 60 ? 60 : 30,
      quality: o.quality === 'standard' ? 'standard' : 'high',
    };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

export function saveOptions(o: RecorderOptions): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {
    /* storage unavailable: options just won't persist */
  }
}

/** Recording timecode, always HH:MM:SS: 83.4 → "00:01:23", 3725 → "01:02:05". */
export function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/** Map the (English) warnings emitted by ScreenRecorder to translation keys. */
export function warningKey(w: string): { key: string; params?: Record<string, string> } {
  const rules: Array<[RegExp, string]> = [
    [/System audio was not shared/i, 'recorder.warn.systemAudio'],
    [/Microphone access was denied/i, 'recorder.warn.micDenied'],
    [/No microphone found/i, 'recorder.warn.micMissing'],
    [/Microphone unavailable/i, 'recorder.warn.micUnavailable'],
    [/Camera access was denied/i, 'recorder.warn.camDenied'],
    [/No camera found/i, 'recorder.warn.camMissing'],
    [/Camera unavailable/i, 'recorder.warn.camUnavailable'],
    [/Audio mixing failed|Web Audio is unavailable/i, 'recorder.warn.audioMixing'],
    [/webcam/i, 'recorder.warn.webcamFailed'],
    [/disconnected/i, 'recorder.warn.deviceLost'],
  ];
  for (const [re, key] of rules) if (re.test(w)) return { key };
  return { key: 'recorder.warn.generic', params: { message: w } };
}

export function isAbort(e: unknown): boolean {
  return (e instanceof DOMException || e instanceof Error) && e.name === 'AbortError';
}
