/**
 * OWNER: agent "state" (Phase 1).
 * Zustand editor store: the single source of truth for the open project, with undo/redo and autosave.
 * UI components read from it with selectors; the PlaybackEngine is owned by the UI (not by the store).
 */
import { create } from 'zustand';
import type { AutoZoomOptions, Background, MediaRef, Project, ProjectMedia, ProjectSettings, Seconds, TextOverlay, ZoomSegment } from '../core/types';
import { uid } from '../core/ids';
import { normalizeProject } from '../core/defaults';
import {
  createOverlayAt,
  createZoomAt,
  getOutputDuration,
  normalizeOverlays,
  normalizeZooms,
  outputToSource,
  removeClip,
  setClipMuted,
  setClipSpeed,
  splitAt,
  trimClip as trimClipOp,
  updateZoom as updateZoomOp,
} from '../core/timeline';
import { autoZoom as runAutoZoomAnalysis } from '../core/analysis/autozoom';
import { getMedia, getProject, putMedia, saveProject } from '../storage/db';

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


// ---------------------------------------------------------------------------
// Module-level (non-reactive) bookkeeping: history stacks, autosave, async tokens.
// Only one project is open at a time, so module scope is fine.
// ---------------------------------------------------------------------------

const MAX_HISTORY = 200;
const COALESCE_MS = 800;
const SAVE_DEBOUNCE_MS = 500;

let undoStack: Project[] = [];
let redoStack: Project[] = [];
let lastKey: string | null = null;
let lastMutationAt = 0;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveDirty = false;
let saveChain: Promise<void> = Promise.resolve();

/** Incremented by open()/close(); async work compares to detect that the project changed under it. */
let sessionToken = 0;
let autoZoomToken = 0;

const isPlain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Deep merge: nested plain objects merge, arrays/primitives/null replace. Returns `base` itself when
 * nothing changed (so no-op patches do not create undo steps).
 */
function deepMerge<T>(base: T, patch: unknown): T {
  if (patch === undefined) return base;
  if (!isPlain(base) || !isPlain(patch)) return patch as T;
  let out: Record<string, unknown> | null = null;
  for (const key of Object.keys(patch)) {
    const pv = patch[key];
    if (pv === undefined) continue;
    const bv = base[key];
    const nv = deepMerge(bv, pv);
    if (nv !== bv) {
      out ??= { ...base };
      out[key] = nv;
    }
  }
  return (out ?? base) as T;
}

function mergeSettings(cur: ProjectSettings, patch: DeepPartial<ProjectSettings>): ProjectSettings {
  const { background, ...rest } = patch;
  let next = deepMerge(cur, rest);
  if (background !== undefined) {
    const bg = background as Partial<Background>;
    // Different background types have disjoint fields → replace instead of merging stale fields in.
    const merged =
      bg.type && bg.type !== cur.background.type ? (bg as Background) : deepMerge(cur.background, bg);
    if (merged !== cur.background) next = { ...next, background: merged };
  }
  return next;
}

function outputDurationOf(p: Project): Seconds {
  return p.kind === 'video' ? getOutputDuration(p.clips) : 0;
}

/** Re-establish invariants that depend on several fields (zooms vs source length, overlays vs output length). */
function finalize(p: Project): Project {
  let next = p;
  if (p.kind === 'video') {
    const zooms = normalizeZooms(p.zooms, p.screen.duration);
    if (zooms !== p.zooms) next = { ...next, zooms };
  }
  const overlays = normalizeOverlays(p.overlays, outputDurationOf(p));
  if (overlays !== p.overlays) next = { ...next, overlays };
  return next;
}

function selectionExists(p: Project, sel: Selection): boolean {
  if (!sel) return true;
  const list = sel.kind === 'clip' ? p.clips : sel.kind === 'zoom' ? p.zooms : p.overlays;
  return list.some((x) => x.id === sel.id);
}

const clampTime = (t: number, duration: number): number => (Number.isFinite(t) ? Math.min(Math.max(t, 0), duration) : 0);

const initialState = {
  project: null,
  media: null,
  status: 'idle',
  error: null,
  playhead: 0,
  playing: false,
  duration: 0,
  selection: null,
  canUndo: false,
  canRedo: false,
  saveStatus: 'saved',
  autoZoom: { status: 'idle', progress: 0, found: 0 },
} as const satisfies Partial<EditorState>;

function resetBookkeeping(): void {
  undoStack = [];
  redoStack = [];
  lastKey = null;
  lastMutationAt = 0;
}

const errorMessage = (e: unknown, fallback: string): string => (e instanceof Error && e.message ? e.message : fallback);

export const useEditor = create<EditorState>()((set, get) => {
  // ---- autosave ----------------------------------------------------------

  /** Write the latest project now (serialized after any in-flight write). */
  function flushSave(): Promise<void> {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    saveChain = saveChain.then(async () => {
      if (!saveDirty) return;
      const p = get().project;
      saveDirty = false;
      if (!p) return;
      try {
        await saveProject(p);
        if (!saveDirty) set({ saveStatus: 'saved' });
      } catch (e) {
        saveDirty = true; // retry on the next change / flush
        console.error('Glint: autosave failed', e);
        set({ saveStatus: 'error' });
      }
    });
    return saveChain;
  }

  function scheduleSave(): void {
    saveDirty = true;
    if (get().saveStatus !== 'saving') set({ saveStatus: 'saving' });
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void flushSave();
    }, SAVE_DEBOUNCE_MS);
  }

  // ---- state transitions ---------------------------------------------------

  /** Install a new project value and refresh everything derived from it. */
  function commit(next: Project): void {
    const s = get();
    const duration = outputDurationOf(next);
    set({
      project: next,
      duration,
      playhead: clampTime(s.playhead, duration),
      selection: selectionExists(next, s.selection) ? s.selection : null,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
    });
    scheduleSave();
  }

  function mutate(updater: (p: Project) => Project, opts?: MutateOptions): void {
    const cur = get().project;
    if (!cur) return;
    const result = updater(cur);
    if (result === cur) return;
    const next = finalize(result);

    if (opts?.history !== false) {
      const now = Date.now();
      const key = opts?.coalesceKey ?? null;
      const coalesce = key !== null && key === lastKey && now - lastMutationAt < COALESCE_MS && undoStack.length > 0;
      if (!coalesce) {
        undoStack.push(cur);
        if (undoStack.length > MAX_HISTORY) undoStack.shift();
      }
      redoStack = [];
      lastKey = key;
      lastMutationAt = now;
    }
    commit(next);
  }

  function stepHistory(from: Project[], to: Project[]): void {
    const cur = get().project;
    const target = from.pop();
    if (!cur || !target) return;
    to.push(cur);
    lastKey = null; // an undo/redo always ends a coalescing run
    commit(target);
  }

  const fixed = (name: string) => (c: Project['clips'][number]) => c.id === name;

  return {
    ...initialState,
    pxPerSecond: 80,

    async open(id) {
      const token = ++sessionToken;
      autoZoomToken++;
      await flushSave(); // never lose edits of the previously open project
      if (token !== sessionToken) return;
      resetBookkeeping();
      set({ ...initialState, status: 'loading' });
      try {
        const stored = await getProject(id);
        if (!stored) throw new Error('This project could not be found. It may have been deleted.');
        const project = normalizeProject(stored);
        const screen = await getMedia(project.screen.id);
        if (!screen) throw new Error('The recording for this project is missing from local storage.');
        const webcam = project.webcam ? await getMedia(project.webcam.id) : null;
        const assets: Record<string, Blob> = {};
        for (const a of project.assets) {
          const blob = await getMedia(a.id);
          if (blob) assets[a.id] = blob;
        }
        if (token !== sessionToken) return;
        set({
          project,
          media: { screen, webcam, assets },
          status: 'ready',
          error: null,
          duration: outputDurationOf(project),
          playhead: 0,
          saveStatus: 'saved',
        });
        if (project.kind === 'video' && !project.autoZoomDone) void get().runAutoZoom();
      } catch (e) {
        if (token !== sessionToken) return;
        set({ ...initialState, status: 'error', error: errorMessage(e, 'Could not open this project.') });
      }
    },

    async close() {
      sessionToken++;
      autoZoomToken++;
      await flushSave();
      resetBookkeeping();
      saveDirty = false;
      set({ ...initialState });
    },

    mutate,

    updateSettings(patch, opts) {
      mutate((p) => {
        const settings = mergeSettings(p.settings, patch);
        return settings === p.settings ? p : { ...p, settings };
      }, opts);
    },

    rename(name) {
      const clean = typeof name === 'string' ? name.trim() : '';
      if (!clean) return;
      mutate((p) => (p.name === clean ? p : { ...p, name: clean }), { coalesceKey: 'rename' });
    },

    setPlayhead(t) {
      const duration = get().duration;
      const next = clampTime(t, duration);
      if (next !== get().playhead) set({ playhead: next });
    },
    setPlaying(playing) {
      if (get().playing !== playing) set({ playing });
    },
    select(sel) {
      const cur = get().selection;
      if (cur === sel || (cur && sel && cur.kind === sel.kind && cur.id === sel.id)) return;
      set({ selection: sel });
    },
    setPxPerSecond(v) {
      if (Number.isFinite(v)) set({ pxPerSecond: Math.min(Math.max(v, 0.5), 2000) });
    },

    splitAtPlayhead() {
      const t = get().playhead;
      mutate((p) => {
        if (p.kind !== 'video') return p;
        const clips = splitAt(p.clips, t);
        return clips === p.clips ? p : { ...p, clips };
      });
    },

    deleteSelection() {
      const sel = get().selection;
      if (!sel) return;
      mutate((p) => {
        if (sel.kind === 'clip') {
          const clips = removeClip(p.clips, sel.id);
          return clips === p.clips ? p : { ...p, clips };
        }
        if (sel.kind === 'zoom') {
          const zooms = p.zooms.filter((z) => z.id !== sel.id);
          return zooms.length === p.zooms.length ? p : { ...p, zooms };
        }
        const overlays = p.overlays.filter((o) => o.id !== sel.id);
        return overlays.length === p.overlays.length ? p : { ...p, overlays };
      });
    },

    setClipSpeed(clipId, speed) {
      mutate((p) => {
        const clips = setClipSpeed(p.clips, clipId, speed);
        return clips === p.clips ? p : { ...p, clips };
      }, { coalesceKey: `speed:${clipId}` });
    },

    toggleClipMute(clipId) {
      mutate((p) => {
        const clip = p.clips.find(fixed(clipId));
        if (!clip) return p;
        const clips = setClipMuted(p.clips, clipId, !clip.muted);
        return clips === p.clips ? p : { ...p, clips };
      });
    },

    trimClip(clipId, edge, newSourceTime, opts) {
      mutate((p) => {
        const clips = trimClipOp(p.clips, clipId, edge, newSourceTime, p.screen.duration);
        return clips === p.clips ? p : { ...p, clips };
      }, opts);
    },

    addZoomAtPlayhead(init) {
      const s = get();
      const p = s.project;
      if (!p || p.kind !== 'video') return;
      const pos = outputToSource(p.clips, s.playhead);
      const tSrc = pos ? pos.sourceTime : 0;
      // Default focus: centre of the content (the camera module has no "suggest focus" API).
      const zoom = createZoomAt(p.zooms, tSrc, p.screen.duration, { focus: { x: 0.5, y: 0.5 }, ...init });
      if (!zoom) return;
      mutate((cur) => ({ ...cur, zooms: [...cur.zooms, zoom] }));
      set({ selection: { kind: 'zoom', id: zoom.id } });
    },

    updateZoom(id, patch, opts) {
      mutate((p) => {
        const zooms = updateZoomOp(p.zooms, id, patch, p.screen.duration);
        return zooms === p.zooms ? p : { ...p, zooms };
      }, opts ?? { coalesceKey: `zoom:${id}` });
    },

    removeZoom(id) {
      mutate((p) => {
        const zooms = p.zooms.filter((z) => z.id !== id);
        return zooms.length === p.zooms.length ? p : { ...p, zooms };
      });
    },

    async runAutoZoom(opts) {
      const s = get();
      const p = s.project;
      const media = s.media;
      if (!p || !media || p.kind !== 'video') return;
      const token = ++autoZoomToken;
      const session = sessionToken;
      const live = (): boolean => token === autoZoomToken && session === sessionToken;
      set({ autoZoom: { status: 'running', progress: 0, found: 0 } });
      try {
        const found = await runAutoZoomAnalysis(media.screen, p.screen.duration, {
          ...opts,
          crop: p.settings.crop,
          onProgress: (pr) => {
            if (live() && Number.isFinite(pr)) set({ autoZoom: { status: 'running', progress: Math.min(Math.max(pr, 0), 1), found: 0 } });
          },
        });
        if (!live()) return;
        let added = 0;
        mutate((cur) => {
          const manual = cur.zooms.filter((z) => !z.auto);
          // Manual zooms always win: drop auto zooms that would collide with one.
          const fresh = found
            .filter((z) => !manual.some((m) => z.start < m.end && z.end > m.start))
            .map((z) => ({ ...z, auto: true }));
          added = fresh.length;
          return { ...cur, zooms: normalizeZooms([...manual, ...fresh], cur.screen.duration), autoZoomDone: true };
        });
        set({ autoZoom: { status: 'done', progress: 1, found: added } });
      } catch (e) {
        if (!live()) return;
        console.error('Glint: auto-zoom failed', e);
        set({ autoZoom: { status: 'error', progress: 0, found: 0 } });
      }
    },

    clearAutoZooms() {
      mutate((p) => {
        const zooms = p.zooms.filter((z) => !z.auto);
        if (zooms.length === p.zooms.length && p.autoZoomDone) return p;
        // autoZoomDone stays true so clearing is not undone by a re-run on the next open.
        return { ...p, zooms, autoZoomDone: true };
      });
    },

    addOverlayAtPlayhead(text = 'Your text') {
      const s = get();
      if (!s.project) return;
      const overlay = createOverlayAt(s.playhead, s.duration, text);
      mutate((p) => ({ ...p, overlays: [...p.overlays, overlay] }));
      set({ selection: { kind: 'overlay', id: overlay.id } });
    },

    updateOverlay(id, patch, opts) {
      mutate((p) => {
        if (!p.overlays.some((o) => o.id === id)) return p;
        const { id: _ignored, ...safe } = patch;
        void _ignored;
        return { ...p, overlays: p.overlays.map((o) => (o.id === id ? { ...o, ...safe } : o)) };
      }, opts ?? { coalesceKey: `overlay:${id}` });
    },

    removeOverlay(id) {
      mutate((p) => {
        const overlays = p.overlays.filter((o) => o.id !== id);
        return overlays.length === p.overlays.length ? p : { ...p, overlays };
      });
    },

    async setBackgroundImage(file) {
      const session = sessionToken;
      if (!get().project) return;
      const id = uid('m');
      await putMedia(id, file);
      if (session !== sessionToken || !get().project) return;
      const { width, height } = await probeImageSize(file);
      const ref: MediaRef = {
        id,
        kind: 'image',
        mimeType: file.type || 'image/png',
        width,
        height,
        duration: 0,
        hasAudio: false,
        size: file.size,
      };
      // The blob must be available to the renderer before the project references it.
      const media = get().media;
      if (media) set({ media: { ...media, assets: { ...media.assets, [id]: file } } });
      mutate((p) => {
        const prev = p.settings.background;
        // Drop the previous background asset from the project (its blob stays in memory/DB so undo works).
        const assets = p.assets.filter((a) => !(prev.type === 'image' && a.id === prev.mediaId));
        assets.push(ref);
        return { ...p, assets, settings: { ...p.settings, background: { type: 'image', mediaId: id, blur: 0, dim: 0 } } };
      });
    },

    undo() {
      stepHistory(undoStack, redoStack);
    },
    redo() {
      stepHistory(redoStack, undoStack);
    },
  };
});

/** Natural size of an image blob (createImageBitmap when available; 0x0 → renderer falls back to the decoded image). */
async function probeImageSize(file: Blob): Promise<{ width: number; height: number }> {
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(file);
      const size = { width: bmp.width, height: bmp.height };
      bmp.close();
      return size;
    }
  } catch {
    /* undecodable here; keep going with unknown size */
  }
  return { width: 0, height: 0 };
}
