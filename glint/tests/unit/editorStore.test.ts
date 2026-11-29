import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaRef, Project, ZoomSegment } from '../../src/core/types';
import { createProject } from '../../src/core/defaults';

type Base = { updatedAt: number; name: string };
const written = (p: Project): Project => ({ ...p, updatedAt: Date.now() });
/** Urgent (unload) writes. */
const saveProject = vi.fn(async (p: Project) => written(p));
/** Regular autosave (checked write). */
const saveMock = vi.fn(async (p: Project, _base: Base) => written(p));
const getProject = vi.fn(async (_id: string): Promise<Project | null> => null);
const getMedia = vi.fn(async (_id: string): Promise<Blob | null> => new Blob(['x']));
const putMedia = vi.fn(async (_id: string, _b: Blob) => undefined);
const pruneProjectAssets = vi.fn(async (_id: string, _extra?: string[]): Promise<Project | null> => null);
// Hoisted: the store subscribes while it is being created (at import time).
const changeListeners = vi.hoisted(() => [] as Array<(c: { type: 'saved' | 'deleted'; id: string }) => void>);
vi.mock('../../src/storage/db', () => ({
  saveProject: (p: Project) => saveProject(p),
  updateProject: (p: Project, base: Base) => saveMock(p, base),
  getProject: (id: string) => getProject(id),
  getMedia: (id: string) => getMedia(id),
  putMedia: (id: string, b: Blob) => putMedia(id, b),
  pruneProjectAssets: (id: string, extra?: string[]) => pruneProjectAssets(id, extra),
  deleteMedia: async () => undefined,
  isProjectDeletedError: (e: unknown) => (e as { name?: string } | null)?.name === 'ProjectDeletedError',
  onProjectsChanged: (cb: (c: { type: 'saved' | 'deleted'; id: string }) => void) => {
    changeListeners.push(cb);
    return () => undefined;
  },
}));
/** Simulates a message from another tab on the "glint-projects" channel. */
const otherTab = (type: 'saved' | 'deleted', id = 'p1') => changeListeners.forEach((cb) => cb({ type, id }));
const deletedError = () => Object.assign(new Error('gone'), { name: 'ProjectDeletedError' });

const autoZoomMock = vi.fn(async (..._a: unknown[]): Promise<ZoomSegment[]> => []);
vi.mock('../../src/core/analysis/autozoom', () => ({ autoZoom: (...a: unknown[]) => autoZoomMock(...a) }));

import { beginGesture, endGesture, useEditor } from '../../src/state/editorStore';

const ref: MediaRef = { id: 'ms', kind: 'video', mimeType: 'video/webm', width: 1920, height: 1080, duration: 20, hasAudio: true, size: 1 };
const zoom = (id: string, start: number, end: number, auto = true): ZoomSegment => ({ id, start, end, scale: 2, focus: { x: 0.3, y: 0.3 }, mode: 'fixed', auto });

function fresh(): Project {
  return { ...createProject({ screen: ref, name: 'T' }), id: 'p1', autoZoomDone: true };
}

async function openProject(p: Project = fresh()): Promise<void> {
  getProject.mockResolvedValue(p);
  await useEditor.getState().open(p.id);
}
const st = () => useEditor.getState();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  await st().close(); // flushes anything a previous test left pending
  saveProject.mockReset().mockImplementation(async (p: Project) => written(p));
  saveMock.mockReset().mockImplementation(async (p: Project) => written(p));
  pruneProjectAssets.mockReset().mockResolvedValue(null);
  putMedia.mockClear();
  autoZoomMock.mockReset().mockResolvedValue([]);
  getMedia.mockReset().mockResolvedValue(new Blob(['x']));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('open / close', () => {
  it('loads a project', async () => {
    await openProject();
    expect(st().status).toBe('ready');
    expect(st().duration).toBe(20);
    expect(st().media?.screen).toBeInstanceOf(Blob);
  });

  it('reports an error for a missing project', async () => {
    getProject.mockResolvedValue(null);
    await st().open('nope');
    expect(st().status).toBe('error');
    expect(st().error).toMatch(/not be found/i);
  });

  it('reports an error for missing media', async () => {
    getMedia.mockResolvedValue(null);
    getProject.mockResolvedValue(fresh());
    await st().open('p1');
    expect(st().status).toBe('error');
  });

  it('auto-runs auto-zoom for fresh recordings', async () => {
    autoZoomMock.mockResolvedValue([zoom('a', 1, 3)]);
    await openProject({ ...fresh(), autoZoomDone: false });
    await vi.waitFor(() => expect(st().autoZoom.status).toBe('done'));
    expect(st().project!.zooms.map((z) => z.id)).toEqual(['a']);
    expect(st().project!.autoZoomDone).toBe(true);
  });

  it('close flushes a pending save', async () => {
    await openProject();
    st().rename('Hello');
    expect(saveMock).not.toHaveBeenCalled();
    await st().close();
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock.mock.calls[0][0].name).toBe('Hello');
    expect(st().project).toBeNull();
  });
});

describe('history', () => {
  it('mutate / undo / redo', async () => {
    await openProject();
    st().rename('A');
    vi.advanceTimersByTime(1000);
    st().rename('B');
    expect(st().canUndo).toBe(true);
    st().undo();
    expect(st().project!.name).toBe('A');
    st().undo();
    expect(st().project!.name).toBe('T');
    expect(st().canUndo).toBe(false);
    expect(st().canRedo).toBe(true);
    st().redo();
    expect(st().project!.name).toBe('A');
    st().rename('C'); // new edit clears redo
    expect(st().canRedo).toBe(false);
  });

  it('coalesces by key within 800ms only', async () => {
    await openProject();
    const set = (v: number, key = 'k') => st().updateSettings({ frame: { padding: v } }, { coalesceKey: key });
    set(0.1);
    vi.advanceTimersByTime(300);
    set(0.12);
    vi.advanceTimersByTime(300);
    set(0.14);
    st().undo();
    expect(st().canUndo).toBe(false); // one step
    st().redo();
    vi.advanceTimersByTime(2000);
    set(0.2);
    set(0.22, 'other');
    st().undo();
    expect(st().project!.settings.frame.padding).toBe(0.2);
  });

  it('history:false does not add steps', async () => {
    await openProject();
    st().mutate((p) => ({ ...p, name: 'Z' }), { history: false });
    expect(st().canUndo).toBe(false);
  });

  it('caps history at 200', async () => {
    await openProject();
    for (let i = 0; i < 230; i++) st().mutate((p) => ({ ...p, name: `n${i}` }));
    let n = 0;
    while (st().canUndo) {
      st().undo();
      n++;
    }
    expect(n).toBe(200);
  });
});

describe('editing', () => {
  it('splits and deletes clips, clamping the playhead', async () => {
    await openProject();
    st().setPlayhead(5);
    st().splitAtPlayhead();
    const clips = st().project!.clips;
    expect(clips).toHaveLength(2);
    st().select({ kind: 'clip', id: clips[1].id });
    st().deleteSelection();
    expect(st().project!.clips).toHaveLength(1);
    expect(st().duration).toBeCloseTo(5);
    expect(st().selection).toBeNull();
    st().setPlayhead(100);
    expect(st().playhead).toBeCloseTo(5);
    st().undo();
    expect(st().duration).toBeCloseTo(20);
  });

  it('speed changes duration', async () => {
    await openProject();
    st().setClipSpeed(st().project!.clips[0].id, 2);
    expect(st().duration).toBeCloseTo(10);
    st().toggleClipMute(st().project!.clips[0].id);
    expect(st().project!.clips[0].muted).toBe(true);
  });

  it('adds, updates and removes zooms', async () => {
    await openProject();
    st().setPlayhead(4);
    st().addZoomAtPlayhead();
    const z = st().project!.zooms[0];
    expect(z.start).toBeCloseTo(4);
    expect(z.focus).toEqual({ x: 0.5, y: 0.5 });
    expect(st().selection).toEqual({ kind: 'zoom', id: z.id });
    st().updateZoom(z.id, { scale: 3 });
    expect(st().project!.zooms[0].scale).toBe(3);
    st().deleteSelection();
    expect(st().project!.zooms).toHaveLength(0);
    expect(st().selection).toBeNull();
    st().undo();
    st().removeZoom(z.id);
    expect(st().project!.zooms).toHaveLength(0);
  });

  it('adds and removes overlays', async () => {
    await openProject();
    st().setPlayhead(2);
    st().addOverlayAtPlayhead('Hi');
    const o = st().project!.overlays[0];
    expect(o.text).toBe('Hi');
    st().updateOverlay(o.id, { text: 'Yo', id: 'hack' });
    expect(st().project!.overlays[0]).toMatchObject({ id: o.id, text: 'Yo' });
    st().removeOverlay(o.id);
    expect(st().project!.overlays).toHaveLength(0);
  });

  it('updateSettings deep merges and replaces background on type change', async () => {
    await openProject();
    const before = st().project!.settings;
    st().updateSettings({ frame: { padding: 0.2 }, webcam: { customPosition: { x: 0.1, y: 0.2 } } });
    const s = st().project!.settings;
    expect(s.frame.padding).toBe(0.2);
    expect(s.frame.radius).toBe(before.frame.radius);
    expect(s.webcam.customPosition).toEqual({ x: 0.1, y: 0.2 });
    st().updateSettings({ background: { type: 'solid', color: '#123456' } });
    expect(st().project!.settings.background).toEqual({ type: 'solid', color: '#123456' });
    st().updateSettings({ background: { color: '#abcdef' } as never });
    expect(st().project!.settings.background).toEqual({ type: 'solid', color: '#abcdef' });
    const n = st().project;
    st().updateSettings({ frame: { padding: 0.2 } }); // no-op
    expect(st().project).toBe(n);
  });

  it('setBackgroundImage stores the blob; replaced images stay listed until the session ends', async () => {
    await openProject();
    await st().setBackgroundImage(new Blob(['i'], { type: 'image/png' }));
    const p = st().project!;
    expect(putMedia).toHaveBeenCalledTimes(1);
    expect(p.settings.background).toMatchObject({ type: 'image', blur: 0, dim: 0, mediaId: p.assets[0].id });
    expect(p.assets).toHaveLength(1);
    await st().setBackgroundImage(new Blob(['j'], { type: 'image/png' }));
    const q = st().project!;
    expect(q.assets.map((a) => a.id)).toEqual([p.assets[0].id, (q.settings.background as { mediaId: string }).mediaId]);
    const second = q.assets[1].id;
    st().undo();
    expect(st().project!.settings.background).toEqual(p.settings.background);
    // Closing: no undo history can reach the undone image any more → its blob is freed.
    await st().close();
    expect(pruneProjectAssets).toHaveBeenCalledWith('p1', [second]);
  });

  it('open drops assets an earlier session left unused', async () => {
    const stale: MediaRef = { ...ref, id: 'old', kind: 'image', mimeType: 'image/png', duration: 0 };
    const p = { ...fresh(), assets: [stale] };
    pruneProjectAssets.mockResolvedValue({ ...p, assets: [] });
    await openProject(p);
    expect(pruneProjectAssets).toHaveBeenCalledWith('p1', undefined);
    expect(st().project!.assets).toEqual([]);
    expect(getMedia).not.toHaveBeenCalledWith('old');
  });
});

describe('autosave', () => {
  it('debounces 500ms and updates saveStatus', async () => {
    await openProject();
    expect(st().saveStatus).toBe('saved');
    st().rename('A');
    expect(st().saveStatus).toBe('saving');
    vi.advanceTimersByTime(300);
    st().rename('AB');
    vi.advanceTimersByTime(300);
    expect(saveMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveMock.mock.calls[0][0].name).toBe('AB');
    expect(st().saveStatus).toBe('saved');
  });

  it('reports save errors', async () => {
    await openProject();
    saveMock.mockRejectedValueOnce(new Error('quota'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    st().rename('A');
    await vi.advanceTimersByTimeAsync(600);
    expect(st().saveStatus).toBe('error');
  });
});

describe('runAutoZoom', () => {
  it('replaces auto zooms, keeps manual ones, drops colliding new ones; one undo step', async () => {
    const p = { ...fresh(), zooms: [zoom('old', 10, 12, true), zoom('man', 2, 5, false)] };
    await openProject(p);
    autoZoomMock.mockImplementation(async (...args: unknown[]) => {
      (args[2] as { onProgress: (n: number) => void }).onProgress(0.5);
      return [zoom('n1', 1, 3), zoom('n2', 6, 8), zoom('n3', 14, 16)];
    });
    const run = st().runAutoZoom();
    expect(st().autoZoom.status).toBe('running');
    await run;
    const ids = st().project!.zooms.map((z) => z.id);
    expect(ids).toEqual(['man', 'n2', 'n3']);
    expect(st().project!.zooms.every((z) => z.auto || z.id === 'man')).toBe(true);
    expect(st().autoZoom).toEqual({ status: 'done', progress: 1, found: 2 });
    st().undo();
    expect(st().project!.zooms.map((z) => z.id)).toEqual(['man', 'old']);
  });

  it('passes the crop and never throws on failure', async () => {
    await openProject();
    st().updateSettings({ crop: { x: 0, y: 0, w: 0.5, h: 0.5 } });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    autoZoomMock.mockRejectedValue(new Error('boom'));
    await expect(st().runAutoZoom()).resolves.toBeUndefined();
    expect(st().autoZoom.status).toBe('error');
    expect((autoZoomMock.mock.calls[0][2] as { crop: unknown }).crop).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
  });

  it('clearAutoZooms keeps manual zooms', async () => {
    await openProject({ ...fresh(), zooms: [zoom('a', 1, 3, true), zoom('m', 5, 7, false)] });
    st().clearAutoZooms();
    expect(st().project!.zooms.map((z) => z.id)).toEqual(['m']);
  });
});

describe('auto-zoom lifecycle', () => {
  it('undoing the auto zooms keeps autoZoomDone (no re-run on the next open)', async () => {
    autoZoomMock.mockResolvedValue([zoom('a', 1, 3)]);
    await openProject({ ...fresh(), autoZoomDone: false });
    await vi.waitFor(() => expect(st().autoZoom.status).toBe('done'));
    st().undo();
    expect(st().project!.zooms).toEqual([]);
    expect(st().project!.autoZoomDone).toBe(true);
    st().redo();
    expect(st().project!.zooms).toHaveLength(1);
    await st().close();
    expect(saveMock.mock.calls.at(-1)![0].autoZoomDone).toBe(true);
  });

  it('aborts the running analysis on close, on open and when re-run', async () => {
    const signals: AbortSignal[] = [];
    autoZoomMock.mockImplementation(
      (...args: unknown[]) =>
        new Promise<ZoomSegment[]>((_resolve, reject) => {
          const signal = (args[2] as { signal: AbortSignal }).signal;
          signals.push(signal);
          signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
    );
    await openProject({ ...fresh(), autoZoomDone: false });
    expect(signals).toHaveLength(1);
    void st().runAutoZoom(); // e.g. "More zooms" while the first run is still going
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    await st().close();
    expect(signals[1].aborted).toBe(true);
    await openProject({ ...fresh(), autoZoomDone: false });
    await openProject({ ...fresh(), id: 'p2', autoZoomDone: false });
    expect(signals[2].aborted).toBe(true);
    expect(signals[3].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(st().autoZoom.status).toBe('running'); // the aborted runs reported nothing
  });

  it('maps results into the crop the user picked while the analysis ran', async () => {
    let finish: (z: ZoomSegment[]) => void = () => undefined;
    autoZoomMock.mockImplementation(() => new Promise<ZoomSegment[]>((r) => (finish = r)));
    await openProject({ ...fresh(), autoZoomDone: false });
    st().updateSettings({ crop: { x: 0.5, y: 0, w: 0.5, h: 1 } }); // right half
    finish([{ ...zoom('a', 1, 3), focus: { x: 0.8, y: 0.4 } }]); // analysed on the full frame
    await vi.waitFor(() => expect(st().autoZoom.status).toBe('done'));
    const f = st().project!.zooms[0].focus;
    expect(f.x).toBeCloseTo(0.6);
    expect(f.y).toBeCloseTo(0.4);
  });
});

describe('crop', () => {
  it('re-targets zooms (focus + track) in the same undo step', async () => {
    const z: ZoomSegment = { ...zoom('m', 1, 3, false), focus: { x: 0.8, y: 0.3 }, mode: 'follow', track: [{ t: 1, x: 0.8, y: 0.3 }, { t: 2, x: 0.1, y: 0.9 }] };
    await openProject({ ...fresh(), zooms: [z] });
    st().updateSettings({ crop: { x: 0.25, y: 0.2, w: 0.75, h: 0.8 } });
    const moved = st().project!.zooms[0];
    // Same source pixel: 0.8 of the full width = 0.25 + x·0.75 → x = 0.7333.
    expect(moved.focus.x).toBeCloseTo(0.7333, 3);
    expect(moved.focus.y).toBeCloseTo(0.125, 3);
    expect(moved.track![1].x).toBe(0); // left of the crop → clamped to its edge
    expect(moved.track![1].y).toBeCloseTo(0.875, 3);
    st().updateSettings({ crop: null }); // reset → back to the original numbers
    expect(st().project!.zooms[0].focus.x).toBeCloseTo(0.8, 6);
    expect(st().project!.zooms[0].focus.y).toBeCloseTo(0.3, 6);
    st().undo();
    st().undo();
    expect(st().project!.zooms[0]).toEqual(z);
    expect(st().project!.settings.crop).toBeNull();
  });
});

describe('other tabs', () => {
  it('a delete elsewhere stops the editor instead of writing the project back', async () => {
    await openProject();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    saveMock.mockRejectedValueOnce(deletedError());
    st().rename('A');
    await vi.advanceTimersByTimeAsync(600);
    expect(st().status).toBe('error');
    expect(st().error).toMatch(/could not be found/i);
    expect(st().project).toBeNull();
    st().rename('B');
    await st().close();
    expect(saveMock).toHaveBeenCalledTimes(1);
    expect(saveProject).not.toHaveBeenCalled();
  });

  it('reacts to a delete broadcast by another tab', async () => {
    await openProject();
    st().rename('pending');
    otherTab('deleted', 'other-project');
    expect(st().status).toBe('ready');
    otherTab('deleted');
    expect(st().status).toBe('error');
    await vi.advanceTimersByTimeAsync(600);
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('adopts a rename made in another tab (and undo does not revert it)', async () => {
    await openProject();
    st().updateSettings({ frame: { padding: 0.2 } });
    getProject.mockResolvedValue({ ...fresh(), name: 'From library', updatedAt: 5 });
    otherTab('saved');
    await vi.waitFor(() => expect(st().project!.name).toBe('From library'));
    st().undo();
    expect(st().project!.name).toBe('From library');
    await vi.advanceTimersByTimeAsync(600);
    expect(saveMock.mock.calls.at(-1)![1]).toEqual({ updatedAt: 5, name: 'From library' });
  });

  it('autosave passes the last known record and takes the merged name it wrote', async () => {
    await openProject({ ...fresh(), updatedAt: 7 });
    saveMock.mockImplementationOnce(async (p: Project) => ({ ...p, name: 'Renamed elsewhere', updatedAt: 9 }));
    st().updateSettings({ frame: { padding: 0.2 } });
    await vi.advanceTimersByTimeAsync(600);
    expect(saveMock.mock.calls[0][1]).toEqual({ updatedAt: 7, name: 'T' });
    expect(st().project!.name).toBe('Renamed elsewhere');
    st().updateSettings({ frame: { padding: 0.3 } });
    await vi.advanceTimersByTimeAsync(600);
    expect(saveMock.mock.calls[1][1]).toEqual({ updatedAt: 9, name: 'Renamed elsewhere' });
  });
});

describe('leaving', () => {
  it('urgent flush writes immediately with a blind put', async () => {
    await openProject();
    st().updateSettings({ frame: { padding: 0.2 } });
    void st().flush({ urgent: true });
    expect(saveProject).toHaveBeenCalledTimes(1); // synchronously issued, no debounce / read first
    expect(saveProject.mock.calls[0][0].settings.frame.padding).toBe(0.2);
    await vi.advanceTimersByTimeAsync(600);
    expect(saveMock).not.toHaveBeenCalled();
    expect(st().saveStatus).toBe('saved');
  });

  it('keeps edits whose final save failed and restores them on reopen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await openProject();
    saveMock.mockRejectedValueOnce(new Error('quota'));
    st().rename('Keep me');
    await vi.advanceTimersByTimeAsync(600);
    expect(st().hasUnsavedChanges()).toBe(true);
    saveMock.mockRejectedValueOnce(new Error('quota'));
    await st().close();
    expect(st().project).toBeNull();
    await openProject(); // storage still has the old copy
    expect(st().project!.name).toBe('Keep me');
    expect(st().saveStatus).toBe('saving'); // retrying
    await vi.advanceTimersByTimeAsync(600);
    expect(saveMock.mock.calls.at(-1)![0].name).toBe('Keep me');
    expect(st().saveStatus).toBe('saved');
    await st().close();
    await openProject(); // recovered once only
    expect(st().project!.name).toBe('T');
  });
});

describe('gesture coalescing', () => {
  const pad = (v: number) => st().updateSettings({ frame: { padding: v } }, { coalesceKey: 'frame:padding' });

  it('one pointer drag is one undo step however slow; two drags are two', async () => {
    await openProject();
    beginGesture();
    pad(0.1);
    vi.advanceTimersByTime(1500); // pause mid-drag
    pad(0.12);
    vi.advanceTimersByTime(1500);
    pad(0.14);
    endGesture();
    pad(0.14); // final commit value right after release
    beginGesture(); // second drag right away
    pad(0.2);
    endGesture();
    st().undo();
    expect(st().project!.settings.frame.padding).toBe(0.14);
    st().undo();
    expect(st().canUndo).toBe(false);
  });

  it('keyboard steps still merge within 800ms only', async () => {
    await openProject();
    pad(0.1);
    vi.advanceTimersByTime(300);
    pad(0.11);
    vi.advanceTimersByTime(900);
    pad(0.12);
    st().undo();
    expect(st().project!.settings.frame.padding).toBe(0.11);
    st().undo();
    expect(st().canUndo).toBe(false);
  });
});

describe('zooms and cuts', () => {
  const clip = (id: string, sourceStart: number, sourceEnd: number) => ({ id, sourceStart, sourceEnd, speed: 1 });

  it('addZoomAtPlayhead selects the zoom that already covers the playhead', async () => {
    await openProject({ ...fresh(), zooms: [zoom('z', 3, 6)] });
    st().select(null);
    st().setPlayhead(4);
    st().addZoomAtPlayhead();
    expect(st().project!.zooms.map((z) => z.id)).toEqual(['z']);
    expect(st().selection).toEqual({ kind: 'zoom', id: 'z' });
  });

  it('a zoom that was cut out does not block adding or dragging one', async () => {
    // 5..9 is cut out; the zoom 6..8 lies entirely inside the cut.
    await openProject({ ...fresh(), clips: [clip('a', 0, 5), clip('b', 9, 20)], zooms: [zoom('hidden', 6, 8, false), zoom('m', 1, 3, false)] });
    st().updateZoom('m', { end: 9.5 });
    expect(st().project!.zooms.find((z) => z.id === 'm')!.end).toBeCloseTo(9.5);
  });

  it('auto-zoom drops detections inside cut-out parts', async () => {
    await openProject({ ...fresh(), clips: [clip('a', 0, 5), clip('b', 9, 20)] });
    autoZoomMock.mockResolvedValue([zoom('kept', 1, 3), zoom('inCut', 6, 8), zoom('later', 12, 14)]);
    await st().runAutoZoom();
    expect(st().project!.zooms.map((z) => z.id)).toEqual(['kept', 'later']);
    expect(st().autoZoom.found).toBe(2);
  });
});

describe('own writes', () => {
  it('ignores change notifications for its own (local) writes', async () => {
    await openProject();
    getProject.mockClear();
    changeListeners.forEach((cb) => (cb as (c: { type: string; id: string; local?: boolean }) => void)({ type: 'deleted', id: 'p1', local: true }));
    expect(st().status).toBe('ready');
    changeListeners.forEach((cb) => (cb as (c: { type: string; id: string; local?: boolean }) => void)({ type: 'saved', id: 'p1', local: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(getProject).not.toHaveBeenCalled();
  });
});
