/**
 * Preview-only UI state for the editor shell (not persisted, not in undo history).
 * Holds the single PlaybackEngine instance so sibling components (playback bar, overlays) can reach it
 * without prop drilling, plus the canvas geometry the HTML overlays are mapped with.
 */
import { create } from 'zustand';
import type { PlaybackEngine } from '../../../../core/playback/engine';
import type { Size } from '../../../../core/types';

export interface PreviewState {
  engine: PlaybackEngine | null;
  /** Canvas backing-store size in device pixels (what the engine renders at). */
  canvas: Size;
  /** Canvas size in CSS pixels (what the user sees). */
  css: Size;
  /** First frame of the current project is on screen. */
  ready: boolean;
  /** Media could not be loaded/decoded (message for the details line). */
  loadError: string | null;
  loop: boolean;
  /** Preview volume 0..1 (multiplied with the project volume by the engine). */
  volume: number;
  muted: boolean;
  /** Text overlay currently edited inline on the canvas (hidden from the engine while editing). */
  editingOverlay: string | null;
  /** Select all text when inline editing starts (fresh overlay from the T shortcut). */
  editingSelectAll: boolean;
  fullscreen: boolean;
}

const VOLUME_KEY = 'glint.previewVolume';
const LOOP_KEY = 'glint.previewLoop';

function readNumber(key: string, fallback: number): number {
  try {
    const v = Number(localStorage.getItem(key));
    return localStorage.getItem(key) !== null && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
  } catch {
    return fallback;
  }
}

function readBool(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: preference is just not remembered */
  }
}

export const usePreview = create<PreviewState>(() => ({
  engine: null,
  canvas: { w: 0, h: 0 },
  css: { w: 0, h: 0 },
  ready: false,
  loadError: null,
  loop: readBool(LOOP_KEY),
  volume: readNumber(VOLUME_KEY, 1),
  muted: false,
  editingOverlay: null,
  editingSelectAll: false,
  fullscreen: false,
}));

export function setPreviewVolume(volume: number): void {
  const v = Math.min(1, Math.max(0, volume));
  usePreview.setState({ volume: v, muted: v === 0 ? usePreview.getState().muted : false });
  write(VOLUME_KEY, String(v));
}

export function togglePreviewMute(): void {
  const s = usePreview.getState();
  if (s.muted || s.volume === 0) {
    usePreview.setState({ muted: false, volume: s.volume === 0 ? 1 : s.volume });
    if (s.volume === 0) write(VOLUME_KEY, '1');
  } else {
    usePreview.setState({ muted: true });
  }
}

export function toggleLoop(): void {
  const loop = !usePreview.getState().loop;
  usePreview.setState({ loop });
  write(LOOP_KEY, loop ? '1' : '0');
}

export function startEditingOverlay(id: string, selectAll = false): void {
  usePreview.setState({ editingOverlay: id, editingSelectAll: selectAll });
}

export function stopEditingOverlay(): void {
  if (usePreview.getState().editingOverlay !== null) usePreview.setState({ editingOverlay: null, editingSelectAll: false });
}

/** Reset per-project preview state (called when the editor unmounts). */
export function resetPreview(): void {
  usePreview.setState({
    engine: null,
    canvas: { w: 0, h: 0 },
    css: { w: 0, h: 0 },
    ready: false,
    loadError: null,
    editingOverlay: null,
    editingSelectAll: false,
    fullscreen: false,
  });
}
