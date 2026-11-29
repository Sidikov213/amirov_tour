/**
 * IndexedDB persistence (projects + media blobs). Everything stays on the user's device.
 *
 * Schema: DB "glint" v1
 *   - "projects": keyPath "id" → Project (structured-clone friendly plain data)
 *   - "media":    out-of-line key (MediaRef.id) → Blob
 *
 * Media blobs may be shared between projects (duplicateProject); deleteProject therefore only
 * removes blobs that no other project still references (a scan of the project store — fine for
 * the small libraries this app deals with).
 */
import type { Project, ProjectSummary } from '../core/types';
import { projectSummary } from '../core/defaults';
import { uid } from '../core/ids';

const DB_NAME = 'glint';
const DB_VERSION = 1;
const PROJECTS = 'projects';
const MEDIA = 'media';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Local storage (IndexedDB) is not available in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROJECTS)) db.createObjectStore(PROJECTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(MEDIA)) db.createObjectStore(MEDIA);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab upgrades the schema, or the browser evicts the connection: drop ours and reopen lazily.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(friendlyError(req.error));
    req.onblocked = () => reject(new Error('Storage is blocked by another open Glint tab. Close it and try again.'));
  });
  dbPromise = p;
  p.catch(() => {
    if (dbPromise === p) dbPromise = null;
  });
  return p;
}

/** Test helper / manual reset: closes the singleton connection. */
export async function closeDb(): Promise<void> {
  const p = dbPromise;
  dbPromise = null;
  if (p) {
    try {
      (await p).close();
    } catch {
      /* never opened */
    }
  }
}

function friendlyError(err: unknown): Error {
  const name = (err as { name?: string } | null)?.name;
  if (name === 'QuotaExceededError') {
    return new Error('Not enough storage space on this device. Delete some projects or free up disk space and try again.');
  }
  if (err instanceof Error) return err;
  return new Error('Storage error' + (name ? `: ${name}` : ''));
}

/** Run `fn` inside one transaction; resolves with fn's value once the transaction COMMITS. */
async function withTx<T>(stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T> | T): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(stores, mode);
    } catch (e) {
      reject(friendlyError(e));
      return;
    }
    let result: T;
    let failed = false;
    tx.oncomplete = () => {
      if (!failed) resolve(result);
    };
    tx.onerror = () => {
      failed = true;
      reject(friendlyError(tx.error));
    };
    tx.onabort = () => {
      failed = true;
      reject(friendlyError(tx.error));
    };
    Promise.resolve()
      .then(() => fn(tx))
      .then((v) => {
        result = v;
      })
      .catch((e) => {
        failed = true;
        reject(friendlyError(e));
        try {
          tx.abort();
        } catch {
          /* already finished */
        }
      });
  });
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** All media ids a project references. */
function mediaIdsOf(p: Project): string[] {
  const ids = new Set<string>();
  if (p.screen?.id) ids.add(p.screen.id);
  if (p.webcam?.id) ids.add(p.webcam.id);
  for (const a of p.assets ?? []) if (a?.id) ids.add(a.id);
  return [...ids];
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await withTx([PROJECTS], 'readonly', (tx) => req(tx.objectStore(PROJECTS).getAll() as IDBRequest<Project[]>));
  return all
    .map((p) => {
      try {
        return projectSummary(p);
      } catch {
        return null;
      }
    })
    .filter((s): s is ProjectSummary => s !== null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProject(id: string): Promise<Project | null> {
  const p = await withTx([PROJECTS], 'readonly', (tx) => req(tx.objectStore(PROJECTS).get(id) as IDBRequest<Project | undefined>));
  return p ?? null;
}

/** Insert or replace (bumps updatedAt unless `keepTimestamp`). */
export async function saveProject(p: Project, keepTimestamp?: boolean): Promise<void> {
  const record: Project = keepTimestamp ? p : { ...p, updatedAt: Date.now() };
  await withTx([PROJECTS], 'readwrite', (tx) => req(tx.objectStore(PROJECTS).put(record)));
}

/** Delete the project and all media it references, unless another project still uses the same media id. */
export async function deleteProject(id: string): Promise<void> {
  await withTx([PROJECTS, MEDIA], 'readwrite', async (tx) => {
    const projects = tx.objectStore(PROJECTS);
    const target = (await req(projects.get(id) as IDBRequest<Project | undefined>)) ?? null;
    if (!target) return;
    const others = (await req(projects.getAll() as IDBRequest<Project[]>)).filter((p) => p.id !== id);
    const inUse = new Set<string>();
    for (const o of others) for (const m of mediaIdsOf(o)) inUse.add(m);
    projects.delete(id);
    const media = tx.objectStore(MEDIA);
    for (const m of mediaIdsOf(target)) if (!inUse.has(m)) media.delete(m);
  });
}

/** Copy a project. Media blobs are shared by id (safe thanks to the reference check in deleteProject). */
export async function duplicateProject(id: string, newName: string): Promise<Project> {
  const src = await getProject(id);
  if (!src) throw new Error('Project not found.');
  const now = Date.now();
  const copy: Project = { ...structuredClone(src), id: uid('p'), name: newName, createdAt: now, updatedAt: now };
  await saveProject(copy, true);
  return copy;
}

export async function putMedia(id: string, blob: Blob): Promise<void> {
  await withTx([MEDIA], 'readwrite', (tx) => req(tx.objectStore(MEDIA).put(blob, id)));
}

export async function getMedia(id: string): Promise<Blob | null> {
  const b = await withTx([MEDIA], 'readonly', (tx) => req(tx.objectStore(MEDIA).get(id) as IDBRequest<Blob | undefined>));
  return b ?? null;
}

export async function deleteMedia(id: string): Promise<void> {
  await withTx([MEDIA], 'readwrite', (tx) => req(tx.objectStore(MEDIA).delete(id)));
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}

/** navigator.storage.persist() wrapper. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    if (navigator.storage.persisted && (await navigator.storage.persisted())) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
