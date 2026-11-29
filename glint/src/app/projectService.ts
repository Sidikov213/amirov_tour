/**
 * OWNER: agent "state" (Phase 1).
 * High-level flows that create projects (used by Home and Recorder screens).
 */
import type { Project } from '../core/types';
import type { RecordingResult } from '../recorder/recorder';

/** Import a user file (video or image) → stored project. Throws friendly Errors for unsupported files. */
export async function importFile(file: File | Blob, onProgress?: (p: number) => void): Promise<Project> { void file; void onProgress; throw new Error('TODO'); }

/** Turn a finished recording into a stored project (remux via prepareRecording, thumbnails, etc.). */
export async function createFromRecording(rec: RecordingResult, onProgress?: (p: number) => void): Promise<Project> { void rec; void onProgress; throw new Error('TODO'); }

/** Read an image from the clipboard (async clipboard API) or a paste event and import it. Returns null if none. */
export async function importFromClipboard(e?: ClipboardEvent): Promise<Project | null> { void e; throw new Error('TODO'); }
