/**
 * OWNER: agent "timeline" (Phase 1).
 * Default settings, background presets list ids, and project factories.
 */
import type { Clip, MediaRef, Project, ProjectSettings, Seconds } from './types';

/** Default look for new video projects (pleasant out of the box: gradient bg, padding, radius, shadow). */
export function defaultSettings(kind: 'video' | 'image'): ProjectSettings {
  void kind;
  throw new Error('TODO defaultSettings');
}

/** Single clip covering the whole source. */
export function defaultClips(duration: Seconds): Clip[] {
  void duration;
  throw new Error('TODO defaultClips');
}

export interface CreateProjectInput {
  name?: string;
  screen: MediaRef;
  webcam?: MediaRef | null;
  thumbnail?: string;
}

/** Create a brand-new project (video or image determined by screen.kind). */
export function createProject(input: CreateProjectInput): Project {
  void input;
  throw new Error('TODO createProject');
}

/** "Recording – Nov 29, 14:05" style default names (locale aware via Intl). */
export function defaultProjectName(kind: 'video' | 'image', date?: Date, locale?: string): string {
  void kind; void date; void locale;
  throw new Error('TODO defaultProjectName');
}

/** Migrate/repair a project loaded from storage (fill missing fields with defaults). */
export function normalizeProject(p: Project): Project {
  return p;
}
