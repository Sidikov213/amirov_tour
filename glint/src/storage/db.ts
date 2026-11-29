/**
 * OWNER: agent "state" (Phase 1).
 * IndexedDB persistence (projects + media blobs). Everything stays on the user's device.
 */
import type { Project, ProjectSummary } from '../core/types';

export async function listProjects(): Promise<ProjectSummary[]> { throw new Error('TODO'); }
export async function getProject(id: string): Promise<Project | null> { void id; throw new Error('TODO'); }
/** Insert or replace (bumps updatedAt unless `keepTimestamp`). */
export async function saveProject(p: Project, keepTimestamp?: boolean): Promise<void> { void p; void keepTimestamp; throw new Error('TODO'); }
/** Delete the project and all media it references (screen, webcam, assets). */
export async function deleteProject(id: string): Promise<void> { void id; throw new Error('TODO'); }
/** Copy project (media blobs are shared by reference-counting OR copied — implementation's choice, but deleting one must not break the other). */
export async function duplicateProject(id: string, newName: string): Promise<Project> { void id; void newName; throw new Error('TODO'); }
export async function putMedia(id: string, blob: Blob): Promise<void> { void id; void blob; throw new Error('TODO'); }
export async function getMedia(id: string): Promise<Blob | null> { void id; throw new Error('TODO'); }
export async function deleteMedia(id: string): Promise<void> { void id; throw new Error('TODO'); }
export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> { throw new Error('TODO'); }
/** navigator.storage.persist() wrapper. */
export async function requestPersistence(): Promise<boolean> { throw new Error('TODO'); }
