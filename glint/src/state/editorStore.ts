/**
 * OWNER: agent "state" (Phase 1).
 * Zustand editor store: the single source of truth for the open project, with undo/redo and autosave.
 * UI components read from it with selectors; the PlaybackEngine is owned by the UI (not by the store).
 */
import { create } from 'zustand';
import type { AutoZoomOptions, Project, ProjectMedia, ProjectSettings, Seconds, TextOverlay, ZoomSegment } from '../core/types';

export type Selection = { kind: 'clip' | 'zoom' | 'overlay'; id: string } | null;

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };

export interface MutateOptions {
  /** Record an undo step (default true). */
  history?: boolean;
  /**
   * Consecutive mutations with the same key within 800ms collapse into ONE undo step
   * (slider drags, text typing, dragging segments).
   */
  coalesceKey?: string;
}

export interface EditorState {
  project: Project | null;
  media: ProjectMedia | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  /** Output time of the playhead. */
  playhead: Seconds;
  playing: boolean;
  /** Output duration (derived from clips; 0 for images). */
  duration: Seconds;
  selection: Selection;
  /** Timeline zoom in pixels per output second. */
  pxPerSecond: number;
  canUndo: boolean;
  canRedo: boolean;
  saveStatus: 'saved' | 'saving' | 'error';
  autoZoom: { status: 'idle' | 'running' | 'done' | 'error'; progress: number; found: number };

  /** Load project + media blobs from IndexedDB. Runs auto-zoom automatically for fresh recordings (autoZoomDone !== true). */
  open(id: string): Promise<void>;
  /** Flush pending save and reset. */
  close(): Promise<void>;
  /** Generic mutation. All other mutating actions go through this. */
  mutate(updater: (p: Project) => Project, opts?: MutateOptions): void;
  updateSettings(patch: DeepPartial<ProjectSettings>, opts?: MutateOptions): void;
  rename(name: string): void;
  setPlayhead(t: Seconds): void;
  setPlaying(playing: boolean): void;
  select(sel: Selection): void;
  setPxPerSecond(v: number): void;

  splitAtPlayhead(): void;
  /** Deletes the selected clip / zoom / overlay. */
  deleteSelection(): void;
  setClipSpeed(clipId: string, speed: number): void;
  toggleClipMute(clipId: string): void;
  trimClip(clipId: string, edge: 'start' | 'end', newSourceTime: Seconds, opts?: MutateOptions): void;

  addZoomAtPlayhead(init?: Partial<ZoomSegment>): void;
  updateZoom(id: string, patch: Partial<ZoomSegment>, opts?: MutateOptions): void;
  removeZoom(id: string): void;
  /** Replace auto zooms (keeps manual ones) with fresh analysis results. */
  runAutoZoom(opts?: AutoZoomOptions): Promise<void>;
  clearAutoZooms(): void;

  addOverlayAtPlayhead(text?: string): void;
  updateOverlay(id: string, patch: Partial<TextOverlay>, opts?: MutateOptions): void;
  removeOverlay(id: string): void;

  /** Add/replace a background image asset (stores the blob, sets background to image). */
  setBackgroundImage(file: Blob): Promise<void>;

  undo(): void;
  redo(): void;
}

export const useEditor = create<EditorState>(() => {
  throw new Error('TODO useEditor');
});
