/**
 * High-level flows that create projects (used by Home and Recorder screens).
 * Errors thrown here carry friendly English messages that the UI can show as-is.
 */
import type { MediaRef, Project } from '../core/types';
import type { RecordingResult } from '../recorder/recorder';
import { uid } from '../core/ids';
import { createProject, defaultProjectName } from '../core/defaults';
import { projectNameFromFileName } from '../core/fileName';
import { getLocale, t } from '../i18n';
import { formatTime } from '../core/timeline';
import { toast } from '../ui/kit/Toast';
import { isImageBlob, isVideoBlob, makeThumbnail, prepareRecording, probeMedia } from '../core/media/media';
import type { MediaInfo } from '../core/media/media';
import { MediaFileError } from '../core/media/errors';
import { deleteMedia, putMedia, saveProject } from '../storage/db';

type Progress = (p: number) => void;

/** Maps a sub-step's 0..1 progress onto the [from, to] slice of the overall progress. */
function slice(onProgress: Progress | undefined, from: number, to: number): Progress {
  return (p) => {
    if (!onProgress || !Number.isFinite(p)) return;
    onProgress(from + (to - from) * Math.min(Math.max(p, 0), 1));
  };
}

function toRef(id: string, info: MediaInfo, blob: Blob): MediaRef {
  const ref: MediaRef = {
    id,
    kind: info.kind,
    mimeType: info.mimeType || blob.type,
    width: info.width,
    height: info.height,
    duration: info.kind === 'image' ? 0 : info.duration,
    hasAudio: info.hasAudio,
    size: blob.size,
  };
  if (info.fps && info.fps > 0) ref.fps = info.fps;
  return ref;
}

/** Thumbnails are cosmetic: never fail a whole import because of one. */
async function safeThumbnail(blob: Blob, kind: MediaRef['kind']): Promise<string | undefined> {
  try {
    return await makeThumbnail(blob, kind);
  } catch {
    return undefined;
  }
}

/** Run `fn`; if it throws, delete the media ids stored so far so failed imports leave nothing behind. */
async function withCleanup<T>(stored: string[], fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    await Promise.all(stored.map((id) => deleteMedia(id).catch(() => undefined)));
    throw e;
  }
}

/** Import a user file (video or image) → stored project. Throws friendly Errors for unsupported files. */
export async function importFile(file: File | Blob, onProgress?: (p: number) => void): Promise<Project> {
  if (!(file instanceof Blob) || file.size === 0) throw new MediaFileError('empty');
  const isImage = isImageBlob(file);
  const isVideo = !isImage && isVideoBlob(file);
  if (!isImage && !isVideo) throw new MediaFileError('unsupported');
  onProgress?.(0);

  let blob: Blob = file;
  if (isVideo && /webm/i.test(file.type)) {
    // MediaRecorder-style WebM has no duration/cues; remux for fast seeking. Falls back to the input on failure.
    blob = await prepareRecording(file, slice(onProgress, 0, 0.6));
  }
  const info = await probeMedia(blob);
  onProgress?.(0.65);

  const mediaId = uid('m');
  const stored: string[] = [];
  return withCleanup(stored, async () => {
    await putMedia(mediaId, blob);
    stored.push(mediaId);
    onProgress?.(0.8);
    const thumbnail = await safeThumbnail(blob, info.kind);
    const project = createProject({
      // An imported file keeps its own name ("Product demo"); unnamed pastes get "Screenshot · <date>".
      name: (file instanceof File ? projectNameFromFileName(file.name) : null) ?? defaultProjectName(info.kind, new Date(), getLocale()),
      screen: toRef(mediaId, info, blob),
      thumbnail,
    });
    await saveProject(project, true);
    onProgress?.(1);
    if (info.kind === 'video' && info.incomplete && info.duration > 0) {
      // A truncated file (e.g. a recording cut short by a crash): the readable part was imported.
      toast.warning(t('home.import.incomplete'), {
        id: 'import-incomplete',
        description: t('home.import.incompleteHint', { duration: formatTime(info.duration, false) }),
      });
    }
    return project;
  });
}

/** Turn a finished recording into a stored project (remux via prepareRecording, thumbnails, etc.). */
export async function createFromRecording(rec: RecordingResult, onProgress?: (p: number) => void): Promise<Project> {
  if (!rec?.screen || rec.screen.size === 0) throw new Error('The recording is empty. Nothing was captured.');
  onProgress?.(0);
  const hasWebcam = !!rec.webcam && rec.webcam.size > 0;
  const screenBlob = await prepareRecording(rec.screen, slice(onProgress, 0, hasWebcam ? 0.4 : 0.6));
  const webcamBlob = hasWebcam ? await prepareRecording(rec.webcam as Blob, slice(onProgress, 0.4, 0.6)) : null;

  const screenInfo = await probeMedia(screenBlob);
  const webcamInfo = webcamBlob ? await probeMedia(webcamBlob).catch(() => null) : null; // a broken webcam track must not lose the screen recording
  onProgress?.(0.7);

  const stored: string[] = [];
  return withCleanup(stored, async () => {
    const screenId = uid('m');
    await putMedia(screenId, screenBlob);
    stored.push(screenId);
    let webcamRef: MediaRef | null = null;
    if (webcamBlob && webcamInfo) {
      const webcamId = uid('m');
      await putMedia(webcamId, webcamBlob);
      stored.push(webcamId);
      webcamRef = toRef(webcamId, webcamInfo, webcamBlob);
    }
    onProgress?.(0.85);
    const thumbnail = await safeThumbnail(screenBlob, 'video');
    const ref = toRef(screenId, screenInfo, screenBlob);
    // Prefer the probed duration; fall back to the wall-clock one if the container reports none.
    if (!(ref.duration > 0) && rec.duration > 0) ref.duration = rec.duration;
    const project = createProject({
      name: defaultProjectName('video', new Date(), getLocale()),
      screen: ref,
      webcam: webcamRef,
      thumbnail,
    });
    await saveProject(project, true);
    onProgress?.(1);
    return project;
  });
}

function firstImage(files: Iterable<File | null | undefined>): File | null {
  for (const f of files) if (f && isImageBlob(f)) return f;
  return null;
}

/** Read an image from a paste event or the async clipboard API and import it. Returns null if there is none. */
export async function importFromClipboard(e?: ClipboardEvent, onProgress?: (p: number) => void): Promise<Project | null> {
  let image: Blob | null = null;
  const data = e?.clipboardData;
  if (data) {
    image = firstImage(Array.from(data.files ?? []));
    if (!image) {
      const files: Array<File | null> = [];
      for (const item of Array.from(data.items ?? [])) if (item.kind === 'file' && item.type.startsWith('image/')) files.push(item.getAsFile());
      image = firstImage(files);
    }
  } else if (typeof navigator !== 'undefined' && navigator.clipboard?.read) {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) {
          image = await item.getType(type);
          break;
        }
      }
    } catch {
      return null; // permission denied or clipboard unreadable → treat as "no image"
    }
  }
  if (!image) return null;
  // Pasted blobs often have no name; make sure the type is recognised as an image.
  const typed = image.type ? image : new Blob([image], { type: 'image/png' });
  return importFile(typed, onProgress);
}
