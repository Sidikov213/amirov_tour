import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createProject } from '../../src/core/defaults';
import type { MediaRef, Project } from '../../src/core/types';
import {
  closeDb,
  deleteMedia,
  deleteProject,
  duplicateProject,
  getMedia,
  getProject,
  isProjectDeletedError,
  listProjects,
  onProjectsChanged,
  pruneProjectAssets,
  putMedia,
  saveProject,
  setProjectThumbnail,
  updateProject,
  type ProjectsChange,
} from '../../src/storage/db';

const ref = (id: string, kind: 'video' | 'image' = 'video', duration = 10): MediaRef => ({
  id, kind, mimeType: kind === 'video' ? 'video/webm' : 'image/png', width: 1920, height: 1080, duration: kind === 'image' ? 0 : duration, hasAudio: false, size: 3,
});

function mk(id: string, mediaId: string): Project {
  return { ...createProject({ screen: ref(mediaId), name: id }), id };
}

async function reset(): Promise<void> {
  for (const s of await listProjects()) await deleteProject(s.id);
}

beforeEach(async () => {
  await closeDb();
  await reset();
});

describe('db', () => {
  it('stores and reads blobs (Blob survives fake-indexeddb)', async () => {
    await putMedia('m1', new Blob(['hello'], { type: 'text/plain' }));
    const b = await getMedia('m1');
    expect(b).not.toBeNull();
    expect(b!.size).toBe(5);
    expect(await getMedia('nope')).toBeNull();
    await deleteMedia('m1');
    expect(await getMedia('m1')).toBeNull();
  });

  it('saves, gets and lists projects sorted by updatedAt desc', async () => {
    const a = mk('a', 'ma');
    const b = mk('b', 'mb');
    await saveProject({ ...a, updatedAt: 1000 }, true);
    await saveProject({ ...b, updatedAt: 2000 }, true);
    const list = await listProjects();
    expect(list.map((s) => s.id)).toEqual(['b', 'a']);
    expect(list[0]).toMatchObject({ kind: 'video', width: 1920, height: 1080, duration: 10 });
    expect(await getProject('a')).toMatchObject({ id: 'a' });
    expect(await getProject('zzz')).toBeNull();
  });

  it('bumps updatedAt unless keepTimestamp', async () => {
    const a = { ...mk('a', 'ma'), updatedAt: 5 };
    await saveProject(a);
    expect((await getProject('a'))!.updatedAt).toBeGreaterThan(5);
    await saveProject(a, true);
    expect((await getProject('a'))!.updatedAt).toBe(5);
  });

  it('delete removes project and its media', async () => {
    const p = mk('a', 'ma');
    p.assets = [ref('bg', 'image')];
    await putMedia('ma', new Blob(['1']));
    await putMedia('bg', new Blob(['2']));
    await saveProject(p);
    await deleteProject('a');
    expect(await getProject('a')).toBeNull();
    expect(await getMedia('ma')).toBeNull();
    expect(await getMedia('bg')).toBeNull();
  });

  it('delete keeps media shared with another project; duplicate shares media safely', async () => {
    await putMedia('ma', new Blob(['video']));
    await saveProject(mk('a', 'ma'));
    const copy = await duplicateProject('a', 'Copy');
    expect(copy.id).not.toBe('a');
    expect(copy.name).toBe('Copy');
    expect(copy.screen.id).toBe('ma');
    expect((await listProjects()).length).toBe(2);

    await deleteProject('a');
    expect(await getMedia('ma')).not.toBeNull();
    await deleteProject(copy.id);
    expect(await getMedia('ma')).toBeNull();
  });

  it('duplicate of a missing project rejects; deleting a missing project is a no-op', async () => {
    await expect(duplicateProject('missing', 'x')).rejects.toThrow(/not found/i);
    await expect(deleteProject('missing')).resolves.toBeUndefined();
  });

  it('storageEstimate returns null when unsupported', async () => {
    const { storageEstimate } = await import('../../src/storage/db');
    const est = await storageEstimate();
    expect(est === null || typeof est.quota === 'number').toBe(true);
  });
});

describe('db: editor autosave and cleanup', () => {
  it('updateProject refuses to recreate a deleted project', async () => {
    const a = mk('a', 'ma');
    await saveProject(a, true);
    await deleteProject('a');
    const err = await updateProject(a, { updatedAt: a.updatedAt, name: a.name }).catch((e: unknown) => e);
    expect(isProjectDeletedError(err)).toBe(true);
    expect(await getProject('a')).toBeNull();
  });

  it('updateProject keeps a rename made elsewhere unless the editor renamed too', async () => {
    const a = { ...mk('a', 'ma'), updatedAt: 100 };
    await saveProject(a, true);
    await saveProject({ ...a, name: 'Library name' }); // another tab
    const w = await updateProject({ ...a, zooms: [] }, { updatedAt: 100, name: 'a' });
    expect(w.name).toBe('Library name');
    expect(w.updatedAt).toBeGreaterThan(100);
    expect((await getProject('a'))!.name).toBe('Library name');
    const w2 = await updateProject({ ...a, name: 'Editor name' }, { updatedAt: 100, name: 'a' });
    expect(w2.name).toBe('Editor name');
    // No external change: the editor's record is written as is.
    const w3 = await updateProject({ ...a, name: 'Again' }, { updatedAt: w2.updatedAt, name: 'Editor name' });
    expect(w3.name).toBe('Again');
  });

  it('pruneProjectAssets drops unused assets and frees blobs nobody references', async () => {
    const img = (id: string): MediaRef => ref(id, 'image');
    const a: Project = {
      ...mk('a', 'ma'),
      assets: [img('bg1'), img('bg2'), img('shared')],
      settings: { ...mk('a', 'ma').settings, background: { type: 'image', mediaId: 'bg2', blur: 0, dim: 0 } },
    };
    const b: Project = { ...mk('b', 'mb'), assets: [img('shared')] };
    await saveProject(a, true);
    await saveProject(b, true);
    for (const id of ['ma', 'mb', 'bg1', 'bg2', 'shared', 'undone']) await putMedia(id, new Blob([id]));
    const next = await pruneProjectAssets('a', ['undone', 'bg2']);
    expect(next!.assets.map((x) => x.id)).toEqual(['bg2']);
    expect((await getProject('a'))!.assets.map((x) => x.id)).toEqual(['bg2']);
    expect(await getMedia('bg1')).toBeNull();
    expect(await getMedia('undone')).toBeNull();
    expect(await getMedia('bg2')).not.toBeNull(); // still the background
    expect(await getMedia('shared')).not.toBeNull(); // project b uses it
    // A project that is gone: only the given extra ids are considered.
    await putMedia('orphan', new Blob(['o']));
    expect(await pruneProjectAssets('gone', ['orphan', 'mb'])).toBeNull();
    expect(await getMedia('orphan')).toBeNull();
    expect(await getMedia('mb')).not.toBeNull();
  });

  it('announces writes to other tabs and this one, and relays theirs', async () => {
    const heard: ProjectsChange[] = [];
    const other = new BroadcastChannel('glint-projects'); // stands in for another tab
    other.onmessage = (e) => heard.push(e.data as ProjectsChange);
    const relayed: ProjectsChange[] = [];
    const off = onProjectsChanged((c) => relayed.push(c));
    try {
      await saveProject(mk('a', 'ma'), true);
      await deleteProject('a');
      await deleteProject('a'); // no-op: nothing announced
      other.postMessage({ type: 'deleted', id: 'x' });
      other.postMessage({ type: 'bogus', id: 'y' });
      await new Promise((r) => setTimeout(r, 30));
      expect(heard).toEqual([
        { type: 'saved', id: 'a' },
        { type: 'deleted', id: 'a' },
      ]);
      // This tab's own writes reach its listeners too (marked local), right after they commit.
      expect(relayed).toEqual([
        { type: 'saved', id: 'a', local: true },
        { type: 'deleted', id: 'a', local: true },
        { type: 'deleted', id: 'x' },
      ]);
    } finally {
      off();
      other.close();
    }
  });

  it('sets a thumbnail without bumping updatedAt, only on the version it was rendered from', async () => {
    const p = await saveProject({ ...mk('t', 'mt'), updatedAt: 5 }, true);
    const relayed: ProjectsChange[] = [];
    const off = onProjectsChanged((c) => relayed.push(c));
    try {
      expect(await setProjectThumbnail('t', 'data:image/jpeg;base64,AAA', 4)).toBe(false); // stale render
      expect((await getProject('t'))?.thumbnail).toBeUndefined();
      expect(await setProjectThumbnail('t', 'data:image/jpeg;base64,AAA', p.updatedAt)).toBe(true);
      const stored = await getProject('t');
      expect(stored?.thumbnail).toBe('data:image/jpeg;base64,AAA');
      expect(stored?.updatedAt).toBe(5);
      expect(await setProjectThumbnail('t', 'data:image/jpeg;base64,AAA', 5)).toBe(false); // unchanged
      expect(await setProjectThumbnail('gone', 'x', 5)).toBe(false);
      expect(relayed).toEqual([{ type: 'saved', id: 't', local: true }]);
    } finally {
      off();
    }
  });
});
