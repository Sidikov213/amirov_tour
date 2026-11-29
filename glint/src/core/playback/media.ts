/**
 * DOM media helpers for the preview engine: hidden <video> elements, event waits with timeouts,
 * robust seeking, image decoding. Every wait is bounded so the engine can never deadlock on an
 * element that stalls or silently drops an event.
 */
import type { Seconds, Size } from '../types';

/** readyState constants (HTMLMediaElement.HAVE_*), spelled out so this file also loads in node tests. */
export const HAVE_METADATA = 1;
export const HAVE_CURRENT_DATA = 2;

/** Max time to wait for a seek to complete before carrying on with whatever frame is there. */
export const SEEK_TIMEOUT_MS = 4000;
/** Max time to wait for a video's first frame on load. */
export const LOAD_TIMEOUT_MS = 20000;

let host: HTMLDivElement | null = null;
let hostUsers = 0;

/**
 * Off-screen host for the engine's <video> elements. They are attached to the document (some
 * browsers throttle or refuse to decode detached / invisible media) but sized 2×2 px, nearly
 * transparent and inert, so they never show up or catch input.
 */
function acquireHost(): HTMLDivElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (!host || !host.isConnected) {
    host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.dataset.glintPlayback = '';
    host.style.cssText =
      'position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0.01;pointer-events:none;z-index:-1;contain:strict;';
    document.body.appendChild(host);
  }
  hostUsers++;
  return host;
}

function releaseHost(): void {
  hostUsers = Math.max(0, hostUsers - 1);
  if (hostUsers === 0 && host) {
    host.remove();
    host = null;
  }
}

/** A hidden <video> for `url`. `muted` elements never produce sound (webcam / standby elements). */
export function createHiddenVideo(url: string, muted: boolean): HTMLVideoElement {
  const v = document.createElement('video');
  v.muted = muted;
  v.defaultMuted = muted;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.preload = 'auto';
  v.controls = false;
  v.loop = false;
  v.disablePictureInPicture = true;
  (v as HTMLVideoElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
  v.preservesPitch = true;
  v.style.cssText = 'width:2px;height:2px;';
  acquireHost()?.appendChild(v);
  v.src = url;
  return v;
}

/** Stop and detach a video created by createHiddenVideo, releasing its decoder. */
export function disposeVideo(v: HTMLVideoElement | null): void {
  if (!v || (!v.hasAttribute('src') && !v.parentNode)) return; // already disposed
  try {
    v.pause();
    v.removeAttribute('src');
    v.load(); // aborts fetching/decoding and frees the media pipeline
  } catch {
    /* already torn down */
  }
  if (v.parentNode) {
    v.remove();
    releaseHost();
  }
}

/**
 * Wait until `el` has decoded its first frame (readyState >= HAVE_CURRENT_DATA).
 * Rejects on a media error or timeout.
 */
export function waitForFirstFrame(el: HTMLVideoElement, timeoutMs = LOAD_TIMEOUT_MS): Promise<void> {
  if (el.readyState >= HAVE_CURRENT_DATA) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const cleanup = (): void => {
      clearTimeout(timer);
      el.removeEventListener('loadeddata', onReady);
      el.removeEventListener('canplay', onReady);
      el.removeEventListener('error', onError);
      el.removeEventListener('emptied', onAbort);
    };
    const onReady = (): void => {
      if (el.readyState < HAVE_CURRENT_DATA) return;
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(mediaError(el));
    };
    const onAbort = (): void => {
      cleanup();
      reject(new Error('Loading the video was aborted.'));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out while loading the video.'));
    }, timeoutMs);
    el.addEventListener('loadeddata', onReady);
    el.addEventListener('canplay', onReady);
    el.addEventListener('error', onError);
    el.addEventListener('emptied', onAbort);
  });
}

/** Human-readable error for a failed media element. */
export function mediaError(el: HTMLMediaElement): Error {
  const e = el.error;
  const reasons: Record<number, string> = {
    1: 'loading was aborted',
    2: 'a network error occurred',
    3: 'the video could not be decoded',
    4: 'the video format is not supported by this browser',
  };
  const why = e ? (reasons[e.code] ?? 'an unknown error occurred') : 'an unknown error occurred';
  return new Error(`Could not play the video: ${why}${e?.message ? ` (${e.message})` : ''}.`);
}

/**
 * Seek `el` to `time` and resolve once the frame at that time is available (`seeked`), the element
 * errors, or `timeoutMs` passes. Resolves `true` on success. Never rejects.
 *
 * - A `seeked` that belongs to an older seek (already queued when we started) is ignored by checking
 *   `el.seeking`: a newer seek always leaves the element seeking until it completes.
 * - When the element already sits on `time` with a decoded frame no seek is issued at all
 *   (setting currentTime to the same value would still decode the frame again).
 */
export function seekVideo(el: HTMLMediaElement, time: Seconds, timeoutMs = SEEK_TIMEOUT_MS): Promise<boolean> {
  const target = Number.isFinite(time) && time > 0 ? time : 0;
  if (!el.seeking && el.readyState >= HAVE_CURRENT_DATA && Math.abs(el.currentTime - target) < 1e-6) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      el.removeEventListener('seeked', onSeeked);
      el.removeEventListener('error', onError);
      el.removeEventListener('emptied', onError);
      resolve(ok);
    };
    const onSeeked = (): void => {
      if (!el.seeking) finish(true);
    };
    const onError = (): void => finish(false);
    const timer = setTimeout(() => finish(el.readyState >= HAVE_CURRENT_DATA), timeoutMs);
    el.addEventListener('seeked', onSeeked);
    el.addEventListener('error', onError);
    el.addEventListener('emptied', onError);
    try {
      el.currentTime = target;
    } catch {
      finish(false);
    }
  });
}

/** Intrinsic size of a decoded video (0×0 until metadata is known). */
export function videoSize(el: HTMLVideoElement | null): Size {
  return el ? { w: el.videoWidth || 0, h: el.videoHeight || 0 } : { w: 0, h: 0 };
}

/** Decode an image blob, honouring EXIF orientation. Rejects with a readable error. */
export async function decodeImage(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    try {
      return await createImageBitmap(blob);
    } catch {
      throw new Error('Could not decode the image.');
    }
  }
}

/** `requestVideoFrameCallback` support (Chrome/Edge/Safari 15.4+, Firefox 132+). */
export function supportsVideoFrameCallback(el: HTMLVideoElement): boolean {
  return typeof (el as Partial<HTMLVideoElement>).requestVideoFrameCallback === 'function';
}

/**
 * Call `play()` and resolve `true` once playback started, `false` when the browser refused
 * (autoplay policy, element torn down, interrupted by pause()). Never rejects.
 */
export async function tryPlay(el: HTMLMediaElement): Promise<{ ok: boolean; error?: unknown }> {
  try {
    await el.play();
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

/** True when the play() rejection was an autoplay/permission refusal (not an AbortError from pause()). */
export function isPlayRefusal(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === 'NotAllowedError' || name === 'NotSupportedError';
}
