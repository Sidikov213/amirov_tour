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
 *
 * Every write of a project record is announced to the app's other tabs on the "glint-projects"
 * BroadcastChannel and to this tab's own listeners (see onProjectsChanged), so an editor notices a
 * delete/rename made elsewhere and a library reflects the editor's last save.
 */
import type { Project, ProjectSummary } from '../core/types';
import { projectSummary } from '../core/defaults';
import { uid } from '../core/ids';
import { usedAssetIds } from '../core/assets';

const DB_NAME = 'glint';
const DB_VERSION = 1;
const PROJECTS = 'projects';
const MEDIA = 'media';

let dbPromise: Promise<IDBDatabase> | null = null;

// ---------------------------------------------------------------------------
// Cross-tab change notifications
// ---------------------------------------------------------------------------

/** A project record was written or deleted (after its transaction committed). */
export interface ProjectsChange {
  type: 'saved' | 'deleted';
  id: string;
  /** True when this tab made the change; absent for changes heard from another tab. */
  local?: boolean;
}

const CHANNEL_NAME = 'glint-projects';
let channel: BroadcastChannel | null | undefined;
const changeListeners = new Set<(c: ProjectsChange) => void>();

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = null;
  try {
    if (typeof BroadcastChannel === 'function') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      (ch as { unref?: () => void }).unref?.(); // Node (tests): never keep the process alive
      ch.onmessage = (e: MessageEvent) => {
        const d = e.data as Partial<ProjectsChange> | null;
        if (!d || (d.type !== 'saved' && d.type !== 'deleted') || typeof d.id !== 'string') return;
        deliver({ type: d.type, id: d.id });
      };
      channel = ch;
    }
  } catch {
    /* no BroadcastChannel (old Safari, sandboxed frames): tabs simply don't hear about each other */
  }
  return channel;
}

function deliver(change: ProjectsChange): void {
  for (const cb of Array.from(changeListeners)) {
    try {
      cb(change);
    } catch (err) {
      console.error('Glint: projects change listener failed', err);
    }
  }
}

/** Announce a committed write: to other tabs (BroadcastChannel) and to this tab's listeners (`local: true`). */
function notify(change: ProjectsChange): void {
  try {
    getChannel()?.postMessage({ type: change.type, id: change.id });
  } catch {
    /* best effort */
  }
  deliver({ type: change.type, id: change.id, local: true });
}

/**
 * Subscribe to project writes/deletes: this tab's own (`change.local === true`, delivered right after
 * the write commits) and those of other tabs of the app. Returns an unsubscribe function.
 */
export function onProjectsChanged(cb: (change: ProjectsChange) => void): () => void {
  changeListeners.add(cb);
  getChannel();
  return () => {
    changeListeners.delete(cb);
  };
}

/** Thrown by updateProject when the record no longer exists (deleted, e.g. in another tab). */
export class ProjectDeletedError extends Error {
  constructor() {
    super('This project could not be found. It was deleted, possibly in another tab.');
    this.name = 'ProjectDeletedError';
  }
}

export function isProjectDeletedError(e: unknown): boolean {
  return e instanceof ProjectDeletedError || (e as { name?: unknown } | null)?.name === 'ProjectDeletedError';
}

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

/**
 * Ask the transaction to commit now instead of after the next round trip to this page. Matters while
 * the page unloads: a write issued from beforeunload/pagehide then completes even if the page's event
 * loop never runs again.
 */
function commitNow(tx: IDBTransaction): void {
  try {
    tx.commit?.();
  } catch {
    /* already committing / finished */
  }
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

/** Insert or replace (bumps updatedAt unless `keepTimestamp`). Resolves with the record as written. */
export async function saveProject(p: Project, keepTimestamp?: boolean): Promise<Project> {
  const record: Project = keepTimestamp ? p : { ...p, updatedAt: Date.now() };
  await withTx([PROJECTS], 'readwrite', (tx) => {
    const r = tx.objectStore(PROJECTS).put(record);
    commitNow(tx);
    return req(r);
  });
  notify({ type: 'saved', id: record.id });
  return record;
}

/** What an editor last read from / wrote to storage (see updateProject). */
export interface SaveBase {
  updatedAt: number;
  name: string;
}

/**
 * Autosave of an open project: check and write in ONE transaction so another tab's changes survive.
 * - The record is gone (deleted elsewhere) → nothing is written; rejects with ProjectDeletedError.
 * - The record changed since `base` (another tab wrote it) → fields the editor did not change keep the
 *   stored value. Only `name` is edited outside the editor (library rename); the rest is the editor's.
 * Bumps updatedAt. Resolves with the record as written.
 */
export async function updateProject(p: Project, base: SaveBase): Promise<Project> {
  const record = await withTx([PROJECTS], 'readwrite', async (tx) => {
    const store = tx.objectStore(PROJECTS);
    const stored = (await req(store.get(p.id) as IDBRequest<Project | undefined>)) ?? null;
    if (!stored) throw new ProjectDeletedError();
    let next: Project = { ...p, updatedAt: Math.max(Date.now(), (stored.updatedAt ?? 0) + 1) };
    if (stored.updatedAt !== base.updatedAt && stored.name !== base.name && p.name === base.name) {
      next = { ...next, name: stored.name };
    }
    const r = store.put(next);
    commitNow(tx);
    await req(r);
    return next;
  });
  notify({ type: 'saved', id: record.id });
  return record;
}

/**
 * Replace a project's library thumbnail, keeping updatedAt (a new thumbnail is not an edit). Written only
 * while the record is still the version the thumbnail was rendered from (`updatedAt`), so a newer edit
 * (another tab, a reopened editor) never gets a stale picture. Resolves true when written.
 */
export async function setProjectThumbnail(id: string, thumbnail: string, updatedAt: number): Promise<boolean> {
  const written = await withTx([PROJECTS], 'readwrite', async (tx) => {
    const store = tx.objectStore(PROJECTS);
    const stored = (await req(store.get(id) as IDBRequest<Project | undefined>)) ?? null;
    if (!stored || stored.updatedAt !== updatedAt || stored.thumbnail === thumbnail) return false;
    const r = store.put({ ...stored, thumbnail });
    commitNow(tx);
    await req(r);
    return true;
  });
  if (written) notify({ type: 'saved', id });
  return written;
}

/**
 * Free storage a project no longer needs: assets its record lists but does not use (replaced background
 * images) leave the record, and their blobs are deleted, as are `extraIds` (blobs stored during an
 * editing session that the project may no longer reference) — except blobs some project still uses.
 * Call it when no undo history can bring them back (opening/closing the project). Works for a project
 * that is gone too (then only `extraIds` are considered). Resolves with the record (null if it is gone).
 */
export async function pruneProjectAssets(id: string, extraIds: readonly string[] = []): Promise<Project | null> {
  let changed = false;
  const result = await withTx([PROJECTS, MEDIA], 'readwrite', async (tx) => {
    const projects = tx.objectStore(PROJECTS);
    const all = await req(projects.getAll() as IDBRequest<Project[]>);
    const target = all.find((p) => p.id === id) ?? null;
    const candidates = new Set(extraIds);
    let next = target;
    if (target) {
      const assets = Array.isArray(target.assets) ? target.assets : [];
      const used = usedAssetIds(target);
      const keep = assets.filter((a) => a && used.has(a.id));
      if (keep.length !== assets.length) {
        for (const a of assets) if (a?.id && !used.has(a.id)) candidates.add(a.id);
        next = { ...target, assets: keep };
        projects.put(next);
        changed = true;
      }
    }
    if (candidates.size > 0) {
      const inUse = new Set<string>();
      for (const p of all) for (const m of mediaIdsOf(p === target && next ? next : p)) inUse.add(m);
      const media = tx.objectStore(MEDIA);
      for (const m of candidates) if (!inUse.has(m)) media.delete(m);
    }
    return next;
  });
  if (changed) notify({ type: 'saved', id });
  return result;
}

/** Delete the project and all media it references, unless another project still uses the same media id. */
export async function deleteProject(id: string): Promise<void> {
  const deleted = await withTx([PROJECTS, MEDIA], 'readwrite', async (tx) => {
    const projects = tx.objectStore(PROJECTS);
    const target = (await req(projects.get(id) as IDBRequest<Project | undefined>)) ?? null;
    if (!target) return false;
    const others = (await req(projects.getAll() as IDBRequest<Project[]>)).filter((p) => p.id !== id);
    const inUse = new Set<string>();
    for (const o of others) for (const m of mediaIdsOf(o)) inUse.add(m);
    projects.delete(id);
    const media = tx.objectStore(MEDIA);
    for (const m of mediaIdsOf(target)) if (!inUse.has(m)) media.delete(m);
    return true;
  });
  if (deleted) notify({ type: 'deleted', id });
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
