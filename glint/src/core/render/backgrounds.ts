/**
 * OWNER: agent "compositor" (Phase 1).
 * Curated background presets (gradients + mesh). Must look premium; ~24 presets.
 */
import type { Background } from '../types';

export interface BackgroundPreset {
  id: string;
  /** English display name (UI may translate by id). */
  name: string;
  background: Background;
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [];

/** CSS `background` value approximating a Background (for swatches in the UI). */
export function backgroundToCss(bg: Background): string { void bg; throw new Error('TODO'); }

/** Preset by id. */
export function getPreset(id: string): BackgroundPreset | undefined { return BACKGROUND_PRESETS.find((p) => p.id === id); }
