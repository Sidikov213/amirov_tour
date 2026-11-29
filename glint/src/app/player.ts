/**
 * Player bridge. The EditorScreen owns the PlaybackEngine and registers it here so that other
 * components (timeline, inspector, shortcuts) can control playback without prop drilling.
 * When no engine is registered, seek() falls back to moving the store playhead.
 */
import { useEditor } from '../state/editorStore';
import type { Seconds } from '../core/types';

export interface PlayerApi {
  seek(t: Seconds): void;
  play(): void;
  pause(): void;
  toggle(): void;
  /** Current output time according to the engine. */
  currentTime(): Seconds;
}

let api: PlayerApi | null = null;

export function registerPlayer(p: PlayerApi | null): void {
  api = p;
}

export const player = {
  seek(t: Seconds): void {
    if (api) api.seek(t);
    else useEditor.getState().setPlayhead(t);
  },
  play(): void {
    api?.play();
  },
  pause(): void {
    api?.pause();
  },
  toggle(): void {
    api?.toggle();
  },
  currentTime(): Seconds {
    return api ? api.currentTime() : useEditor.getState().playhead;
  },
  /** Seek relative to the current time. */
  nudge(delta: Seconds): void {
    const s = useEditor.getState();
    const t = Math.min(Math.max(0, player.currentTime() + delta), s.duration);
    player.seek(t);
  },
};
