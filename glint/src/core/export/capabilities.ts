/**
 * What this browser can encode, probed once per size + fps and cached (probing configures real
 * encoders, which takes tens of milliseconds).
 */
import { getFirstEncodableAudioCodec, getFirstEncodableVideoCodec, type AudioCodec, type VideoCodec } from 'mediabunny';
import type { Size } from '../types';
import { even } from './sizing';

export interface ContainerCapability {
  video: VideoCodec;
  audio: AudioCodec | null;
}

export interface ExportCapabilities {
  mp4: ContainerCapability | null;
  webm: ContainerCapability | null;
  gif: boolean;
}

const MP4_VIDEO: VideoCodec[] = ['avc', 'vp9', 'av1'];
const MP4_AUDIO: AudioCodec[] = ['aac', 'opus'];
const WEBM_VIDEO: VideoCodec[] = ['vp9', 'vp8', 'av1'];
const WEBM_AUDIO: AudioCodec[] = ['opus'];

const pending = new Map<string, Promise<ExportCapabilities>>();
const resolved = new Map<string, ExportCapabilities>();

const keyOf = (size: Size, fps: number): string => `${even(size.w)}x${even(size.h)}@${Math.round(fps) || 30}`;

/** Probe (cached; concurrent callers share one probe; failures are not cached). */
export function probeCapabilities(size: Size, fps: number): Promise<ExportCapabilities> {
  const key = keyOf(size, fps);
  const hit = pending.get(key);
  if (hit) return hit;
  const p = probe(size, fps).then(
    (caps) => {
      resolved.set(key, caps);
      return caps;
    },
    (e: unknown) => {
      pending.delete(key);
      throw e;
    },
  );
  pending.set(key, p);
  return p;
}

/** Already-probed capabilities for this size + fps, or null (synchronous; used by size estimates). */
export function cachedCapabilities(size: Size, fps: number): ExportCapabilities | null {
  return resolved.get(keyOf(size, fps)) ?? null;
}

/** True when the platform can render frames for a GIF (any canvas). */
export function canRenderFrames(): boolean {
  return typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined';
}

async function probe(size: Size, fps: number): Promise<ExportCapabilities> {
  const gif = canRenderFrames();
  if (typeof VideoEncoder === 'undefined' || !canRenderFrames()) return { mp4: null, webm: null, gif };
  const opts = { width: even(size.w), height: even(size.h), frameRate: Math.round(fps) || 30 };
  const hasAudio = typeof AudioEncoder !== 'undefined';
  const audioOpts = { numberOfChannels: 2, sampleRate: 48000 };
  const [mp4v, webmv, mp4a, webma] = await Promise.all([
    safe(getFirstEncodableVideoCodec(MP4_VIDEO, opts)),
    safe(getFirstEncodableVideoCodec(WEBM_VIDEO, opts)),
    hasAudio ? safe(getFirstEncodableAudioCodec(MP4_AUDIO, audioOpts)) : null,
    hasAudio ? safe(getFirstEncodableAudioCodec(WEBM_AUDIO, audioOpts)) : null,
  ]);
  return {
    mp4: mp4v ? { video: mp4v, audio: mp4a } : null,
    webm: webmv ? { video: webmv, audio: webma } : null,
    gif,
  };
}

async function safe<T>(p: Promise<T | null>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}
