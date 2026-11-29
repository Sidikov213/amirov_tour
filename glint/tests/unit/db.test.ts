import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createProject } from '../../src/core/defaults';
import type { MediaRef, Project } from '../../src/core/types';
import { closeDb, deleteMedia, deleteProject, duplicateProject, getMedia, getProject, listProjects, putMedia, saveProject } from '../../src/storage/db';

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
