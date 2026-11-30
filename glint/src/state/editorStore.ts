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
  TIME_EPSILON,
  getOutputDuration,
  isZoomVisible,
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
import { remapZoomsForCrop } from '../core/cropRemap';
import { hasUnusedAssets, usedAssetIds } from '../core/assets';
import { autoZoom as runAutoZoomAnalysis } from '../core/analysis/autozoom';
import {
  deleteMedia,
  getMedia,
  getProject,
  isProjectDeletedError,
  onProjectsChanged,
  pruneProjectAssets,
  putMedia,
  saveProject,
  setProjectThumbnail,
  updateProject,
  type SaveBase,
} from '../storage/db';

export type Selection = { kind: 'clip' | 'zoom' | 'overlay'; id: string } | null;

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };

export interface MutateOptions {
  /** Record an undo step (default true). */
  history?: boolean;
  /**
   * Consecutive mutations with the same key collapse into ONE undo step (slider drags, text typing,
   * dragging segments): everything during one pointer gesture (pointerdown → up, however slow), and
   * otherwise (keyboard steps, typing) mutations less than 800ms apart.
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
  /**
   * Flush the pending save and reset. If that final save fails, the edits are kept in memory and
   * reopening the project in this tab restores them (and retries the save).
   */
  close(): Promise<void>;
  /** Write pending edits now. `urgent` (page unload): a single blind write that commits without a round trip. */
  flush(opts?: { urgent?: boolean }): Promise<void>;
  /** True while edits exist that could not be written to storage (the last save failed). */
  hasUnsavedChanges(): boolean;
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

  /** `text`: the localized placeholder (t('editor.defaultText')); the store has no UI strings. */
  addOverlayAtPlayhead(text: string): void;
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
/** The stored record as this tab last read or wrote it (lets autosave detect other tabs' writes). */
let persisted: SaveBase | null = null;
/**
 * Projects whose final save failed when they were closed (e.g. disk full), by id. Reopening one in
 * this tab restores the edits and retries; a beforeunload prompt protects them until then.
 */
const unsavedProjects = new Map<string, Project>();
/** Last project handed to retire() (open() and close() can both see it when they race). */
let lastRetired: Project | null = null;
/** Blobs this editing session stored (background images); freed at the end if the project no longer uses them. */
let sessionAssetIds: string[] = [];

/** The open project's look changed in this session: its library thumbnail is refreshed when it closes. */
let lookChanged = false;

/** Incremented by open()/close(); async work compares to detect that the project changed under it. */
let sessionToken = 0;
let autoZoomToken = 0;
/** Cancels the running auto-zoom analysis (terminates its decoding workers). */
let autoZoomAbort: AbortController | null = null;

function abortAutoZoom(): void {
  autoZoomAbort?.abort();
  autoZoomAbort = null;
}

// Pointer gestures delimit undo steps: a slider/segment drag is one step however long it takes.
let gesture = 0;
let pointerDown = false;
let lastGesture = 0;

/** A pointer went down: later coalescing mutations start a new undo step. Also used by tests. */
export function beginGesture(): void {
  gesture++;
  pointerDown = true;
}

/** The pointer was released. The gesture's step stays open briefly for a final "commit" value. */
export function endGesture(): void {
  pointerDown = false;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pointerdown', beginGesture, true);
  window.addEventListener('pointerup', endGesture, true);
  window.addEventListener('pointercancel', endGesture, true);
  // The window itself losing focus (not an element blur, which also reaches a capturing listener).
  window.addEventListener('blur', (e) => {
    if (e.target === window) endGesture();
  });
}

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

/**
 * Fields that are facts about the project rather than edits, so undo/redo must never revert them.
 * autoZoomDone: undoing the auto zooms must not make the next open re-run the analysis.
 */
function keepFacts(target: Project, cur: Project): Project {
  return cur.autoZoomDone && !target.autoZoomDone ? { ...target, autoZoomDone: true } : target;
}

const DELETED_MESSAGE = 'This project could not be found. It was deleted, possibly in another tab.';

const errorMessage = (e: unknown, fallback: string): string => (e instanceof Error && e.message ? e.message : fallback);

export const useEditor = create<EditorState>()((set, get) => {
  // ---- autosave ----------------------------------------------------------

  function clearSaveTimer(): void {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
  }

  function saveFailed(e: unknown): void {
    saveDirty = true; // retry on the next change / flush
    console.error('Glint: autosave failed', e);
    set({ saveStatus: 'error' });
  }

  /** Remember what storage now holds for the open project `p`. */
  function noteWritten(p: Project, written: Project): void {
    if (get().project?.id !== p.id) return;
    persisted = { updatedAt: written.updatedAt, name: written.name };
    // updateProject kept a name another tab gave the project (this tab had not renamed it).
    if (written.name !== p.name) adoptStoredName(p.name, written.name);
  }

  /** Write the latest project now (serialized after any in-flight write). */
  function flushSave(): Promise<void> {
    clearSaveTimer();
    saveChain = saveChain.then(async () => {
      if (!saveDirty) return;
      const p = get().project;
      saveDirty = false;
      if (!p) return;
      try {
        const written = await updateProject(p, persisted ?? { updatedAt: p.updatedAt, name: p.name });
        noteWritten(p, written);
        if (!saveDirty) set({ saveStatus: 'saved' });
      } catch (e) {
        if (isProjectDeletedError(e)) {
          if (get().project?.id === p.id) projectGone();
          return;
        }
        saveFailed(e);
      }
    });
    return saveChain;
  }

  /**
   * Page unload: one blind put that commits without another round trip to the page (a read-check-write
   * would need the event loop, which may never run again once the user confirms leaving). A delete or
   * rename from another tab has normally been seen through onProjectsChanged by then.
   */
  function flushUrgent(): Promise<void> {
    clearSaveTimer();
    const p = get().project;
    if (!saveDirty || !p) return saveChain;
    saveDirty = false;
    const write = saveProject(p).then(
      (written) => {
        noteWritten(p, written);
        if (!saveDirty) set({ saveStatus: 'saved' });
      },
      saveFailed,
    );
    saveChain = saveChain.then(() => write);
    return write;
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

  // ---- other tabs ------------------------------------------------------------

  /** Another tab renamed the project (library): take its name unless this tab renamed it too. */
  function adoptStoredName(baseName: string, storedName: string): void {
    const cur = get().project;
    if (!cur || storedName === baseName || cur.name !== baseName) return;
    // Undo/redo must not bring the old name back either.
    const rename = (p: Project): Project => (p.name === baseName ? { ...p, name: storedName } : p);
    undoStack = undoStack.map(rename);
    redoStack = redoStack.map(rename);
    set({ project: { ...cur, name: storedName } });
  }

  /** The open project was deleted (in another tab): stop editing it and never write it back. */
  function projectGone(): void {
    const id = get().project?.id;
    const added = sessionAssetIds;
    sessionAssetIds = [];
    if (id && added.length > 0) pruneProjectAssets(id, added).catch(() => undefined);
    autoZoomToken++;
    abortAutoZoom();
    clearSaveTimer();
    saveDirty = false;
    persisted = null;
    resetBookkeeping();
    set({ ...initialState, status: 'error', error: DELETED_MESSAGE });
  }

  /** Another tab wrote the open project's record: re-read it and merge what it changed. */
  async function syncFromStorage(id: string): Promise<void> {
    let stored: Project | null;
    try {
      stored = await getProject(id);
    } catch {
      return; // the next autosave checks again
    }
    if (get().project?.id !== id || get().status !== 'ready') return;
    if (!stored) {
      projectGone();
      return;
    }
    const base = persisted;
    if (!base || stored.updatedAt === base.updatedAt) return;
    persisted = { updatedAt: stored.updatedAt, name: stored.name };
    adoptStoredName(base.name, stored.name);
  }

  onProjectsChanged((change) => {
    if (change.type === 'deleted') unsavedProjects.delete(change.id);
    if (change.local) return; // this tab's own writes (autosaves, library actions) are already known here
    const s = get();
    if (s.status !== 'ready' || s.project?.id !== change.id) return;
    if (change.type === 'deleted') projectGone();
    else void syncFromStorage(change.id);
  });

  /**
   * The session of `p` ended after its final save. If that save failed, keep the edits in memory
   * (reopening restores them); otherwise drop assets it no longer uses (replaced background images).
   */
  function retire(p: Project | null): void {
    if (!p || p === lastRetired) return;
    lastRetired = p;
    const added = sessionAssetIds;
    sessionAssetIds = [];
    const latest = get().project?.id === p.id ? (get().project as Project) : p;
    if (saveDirty) {
      saveDirty = false;
      unsavedProjects.set(p.id, latest);
      console.warn('Glint: the latest edits could not be saved. They are kept while this tab is open; reopen the project to retry.');
      return;
    }
    if (unsavedProjects.has(p.id)) return;
    const used = usedAssetIds(latest);
    const dropped = added.filter((a) => !used.has(a)); // e.g. an image whose "set background" was undone
    if (dropped.length > 0 || hasUnusedAssets(latest)) {
      pruneProjectAssets(p.id, dropped).catch((e: unknown) => console.warn('Glint: could not clean up unused assets', e));
    }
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
    lookChanged = true;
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
      // Same key, same pointer gesture, and either the pointer is still down or the last change was recent.
      const coalesce =
        key !== null &&
        key === lastKey &&
        gesture === lastGesture &&
        (pointerDown || now - lastMutationAt < COALESCE_MS) &&
        undoStack.length > 0;
      if (!coalesce) {
        undoStack.push(cur);
        if (undoStack.length > MAX_HISTORY) undoStack.shift();
      }
      redoStack = [];
      lastKey = key;
      lastGesture = gesture;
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
    commit(keepFacts(target, cur));
  }

  const fixed = (name: string) => (c: Project['clips'][number]) => c.id === name;

  return {
    ...initialState,
    pxPerSecond: 80,

    async open(id) {
      const token = ++sessionToken;
      autoZoomToken++;
      abortAutoZoom();
      const prev = get().project;
      await flushSave(); // never lose edits of the previously open project
      retire(prev);
      if (token !== sessionToken) return;
      resetBookkeeping();
      persisted = null;
      lookChanged = false;
      sessionAssetIds = [];
      set({ ...initialState, status: 'loading' });
      try {
        let stored = await getProject(id);
        const recovered = stored ? unsavedProjects.get(id) : undefined;
        if (stored && !recovered && hasUnusedAssets(stored)) {
          // Replaced background images left behind by a session that ended without cleanup (tab closed).
          stored = await pruneProjectAssets(id).catch(() => stored);
        }
        if (!stored) {
          unsavedProjects.delete(id);
          throw new Error('This project could not be found. It may have been deleted.');
        }
        // Edits whose save failed when the project was closed earlier in this tab win over the stored copy.
        const project = normalizeProject(recovered ?? stored);
        const screen = await getMedia(project.screen.id);
        if (!screen) throw new Error('The recording for this project is missing from local storage.');
        const webcam = project.webcam ? await getMedia(project.webcam.id) : null;
        const assets: Record<string, Blob> = {};
        for (const a of project.assets) {
          const blob = await getMedia(a.id);
          if (blob) assets[a.id] = blob;
        }
        if (token !== sessionToken) return;
        persisted = { updatedAt: stored.updatedAt, name: stored.name };
        set({
          project,
          media: { screen, webcam, assets },
          status: 'ready',
          error: null,
          duration: outputDurationOf(project),
          playhead: 0,
          saveStatus: 'saved',
        });
        if (recovered) {
          unsavedProjects.delete(id);
          scheduleSave(); // retry writing them
        }
        if (project.kind === 'video' && !project.autoZoomDone) void get().runAutoZoom();
      } catch (e) {
        if (token !== sessionToken) return;
        set({ ...initialState, status: 'error', error: errorMessage(e, 'Could not open this project.') });
      }
    },

    async close() {
      const token = ++sessionToken;
      autoZoomToken++;
      abortAutoZoom();
      const closing = get().project;
      const closingMedia = get().media;
      await flushSave();
      // Refresh the library thumbnail only from a version that is safely stored (else storage is failing anyway).
      const stored = closing && persisted && !saveDirty && lookChanged ? { updatedAt: persisted.updatedAt } : null;
      const latest = closing && get().project?.id === closing.id ? (get().project as Project) : closing;
      lookChanged = false;
      retire(closing);
      saveDirty = false;
      if (latest && closingMedia && stored && !unsavedProjects.has(latest.id)) refreshThumbnail(latest, closingMedia, stored.updatedAt);
      if (token !== sessionToken) return; // another project is opening already (and resets the state)
      resetBookkeeping();
      persisted = null;
      set({ ...initialState });
    },

    flush(opts) {
      return opts?.urgent ? flushUrgent() : flushSave();
    },

    hasUnsavedChanges() {
      return get().saveStatus === 'error';
    },

    mutate,

    updateSettings(patch, opts) {
      mutate((p) => {
        const settings = mergeSettings(p.settings, patch);
        if (settings === p.settings) return p;
        // Zoom targets live in content space (after crop): keep them on the same pixels when the crop changes.
        const zooms = remapZoomsForCrop(p.zooms, p.settings.crop, settings.crop);
        return zooms === p.zooms ? { ...p, settings } : { ...p, settings, zooms };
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
      const zoom = createZoomAt(p.zooms, tSrc, p.screen.duration, { focus: { x: 0.5, y: 0.5 }, ...init }, p.clips);
      if (!zoom) {
        // A zoom already covers this moment: select it so it can be edited (like timeline/actions addZoomAt).
        const covering = p.zooms.find((z) => tSrc + TIME_EPSILON >= z.start && tSrc + TIME_EPSILON < z.end && isZoomVisible(p.clips, z));
        if (covering) set({ selection: { kind: 'zoom', id: covering.id } });
        return;
      }
      mutate((cur) => ({ ...cur, zooms: [...cur.zooms, zoom] }));
      set({ selection: { kind: 'zoom', id: zoom.id } });
    },

    updateZoom(id, patch, opts) {
      mutate((p) => {
        const zooms = updateZoomOp(p.zooms, id, patch, p.screen.duration, p.clips);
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
      abortAutoZoom(); // a new run supersedes the previous one: stop its decoding workers now
      const controller = new AbortController();
      autoZoomAbort = controller;
      const token = ++autoZoomToken;
      const session = sessionToken;
      const live = (): boolean => token === autoZoomToken && session === sessionToken;
      const crop = p.settings.crop;
      set({ autoZoom: { status: 'running', progress: 0, found: 0 } });
      // Workers report every few frames (dozens of times a second); the UI only needs whole percents,
      // and each update re-renders the timeline and inspector.
      let shown = 0;
      try {
        const found = await runAutoZoomAnalysis(media.screen, p.screen.duration, {
          ...opts,
          crop,
          signal: controller.signal,
          onProgress: (pr) => {
            if (!live() || !Number.isFinite(pr)) return;
            const v = Math.min(Math.max(pr, 0), 1);
            if (v - shown < 0.01 && v < 1) return;
            shown = v;
            set({ autoZoom: { status: 'running', progress: v, found: 0 } });
          },
        });
        if (!live()) return;
        let added = 0;
        mutate((cur) => {
          const manual = cur.zooms.filter((z) => !z.auto);
          // Manual zooms always win: drop auto zooms that would collide with one, and detections the
          // user has cut out. Results are in the content space of the crop the analysis ran with; the
          // user may have re-cropped since.
          const fresh = remapZoomsForCrop(found, crop, cur.settings.crop)
            .filter((z) => isZoomVisible(cur.clips, z) && !manual.some((m) => z.start < m.end && z.end > m.start))
            .map((z) => ({ ...z, auto: true }));
          added = fresh.length;
          return { ...cur, zooms: normalizeZooms([...manual, ...fresh], cur.screen.duration), autoZoomDone: true };
        });
        set({ autoZoom: { status: 'done', progress: 1, found: added } });
      } catch (e) {
        if (!live()) return; // superseded or aborted: nothing to report
        console.error('Glint: auto-zoom failed', e);
        set({ autoZoom: { status: 'error', progress: 0, found: 0 } });
      } finally {
        if (autoZoomAbort === controller) autoZoomAbort = null;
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

    addOverlayAtPlayhead(text) {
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
      if (session !== sessionToken || !get().project) {
        void deleteMedia(id).catch(() => undefined); // the project closed meanwhile: nothing will reference it
        return;
      }
      sessionAssetIds.push(id);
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
      mutate((p) => ({
        ...p,
        // The replaced image stays listed so undo can bring it back and deleting the project frees its blob;
        // retire()/open() drop unused assets once no undo history can reach them.
        assets: [...p.assets, ref],
        settings: { ...p.settings, background: { type: 'image', mediaId: id, blur: 0, dim: 0 } },
      }));
    },

    undo() {
      stepHistory(undoStack, redoStack);
    },
    redo() {
      stepHistory(redoStack, undoStack);
    },
  };
});

/**
 * Re-render the library thumbnail of a closed project with its edited look (background, frame, zooms, text),
 * in the background. The exporter's still renderer loads lazily; failures only keep the old thumbnail.
 */
function refreshThumbnail(p: Project, media: ProjectMedia, updatedAt: number): void {
  if (typeof document === 'undefined') return; // no canvas (unit tests, workers)
  const at = p.kind === 'video' ? Math.min(1, getOutputDuration(p.clips) * 0.1) : 0;
  void import('../core/export/image')
    .then(({ renderThumbnail }) => renderThumbnail(p, media, at))
    .then((thumbnail) => setProjectThumbnail(p.id, thumbnail, updatedAt))
    .catch((e: unknown) => console.warn('Glint: could not refresh the library thumbnail', e));
}

// Write pending edits when the page goes away: closing/reloading the tab must not lose the last 500 ms.
if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof window.addEventListener === 'function') {
  const urgent = (): void => void useEditor.getState().flush({ urgent: true });
  window.addEventListener('pagehide', urgent);
  window.addEventListener('beforeunload', (e) => {
    urgent();
    // Edits of a closed project whose save failed live only in this tab's memory.
    if (unsavedProjects.size > 0) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void useEditor.getState().flush();
  });
}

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
