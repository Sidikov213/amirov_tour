import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaRef, Project, ZoomSegment } from '../../src/core/types';
import { createProject } from '../../src/core/defaults';

const saveProject = vi.fn(async (_p: Project) => undefined);
const getProject = vi.fn(async (_id: string): Promise<Project | null> => null);
const getMedia = vi.fn(async (_id: string): Promise<Blob | null> => new Blob(['x']));
const putMedia = vi.fn(async (_id: string, _b: Blob) => undefined);
vi.mock('../../src/storage/db', () => ({
  saveProject: (p: Project) => saveProject(p),
  getProject: (id: string) => getProject(id),
  getMedia: (id: string) => getMedia(id),
  putMedia: (id: string, b: Blob) => putMedia(id, b),
}));

const autoZoomMock = vi.fn(async (..._a: unknown[]): Promise<ZoomSegment[]> => []);
vi.mock('../../src/core/analysis/autozoom', () => ({ autoZoom: (...a: unknown[]) => autoZoomMock(...a) }));

import { useEditor } from '../../src/state/editorStore';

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
  saveProject.mockReset().mockResolvedValue(undefined);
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
    expect(saveProject).not.toHaveBeenCalled();
    await st().close();
    expect(saveProject).toHaveBeenCalledTimes(1);
    expect(saveProject.mock.calls[0][0].name).toBe('Hello');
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

  it('setBackgroundImage stores the blob and swaps assets', async () => {
    await openProject();
    await st().setBackgroundImage(new Blob(['i'], { type: 'image/png' }));
    const p = st().project!;
    expect(putMedia).toHaveBeenCalledTimes(1);
    expect(p.settings.background).toMatchObject({ type: 'image', blur: 0, dim: 0 });
    expect(p.assets).toHaveLength(1);
    await st().setBackgroundImage(new Blob(['j'], { type: 'image/png' }));
    expect(st().project!.assets).toHaveLength(1);
    expect(st().project!.assets[0].id).not.toBe(p.assets[0].id);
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
    expect(saveProject).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(saveProject).toHaveBeenCalledTimes(1);
    expect(saveProject.mock.calls[0][0].name).toBe('AB');
    expect(st().saveStatus).toBe('saved');
  });

  it('reports save errors', async () => {
    await openProject();
    saveProject.mockRejectedValueOnce(new Error('quota'));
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
