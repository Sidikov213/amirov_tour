/**
 * OWNER: agent "playback" (Phase 1).
 * Real-time preview player: plays the edited timeline (cuts + speed) using hidden <video> elements and
 * draws every frame through the Compositor onto a visible canvas.
 */
import type { CameraState, Layout, Project, ProjectMedia, Seconds, Size } from '../types';

export interface PlaybackEngineOptions {
  canvas: HTMLCanvasElement;
  /** Called ~every animation frame while playing, and after seeks. Output time. */
  onTime?: (t: Seconds) => void;
  onPlayingChange?: (playing: boolean) => void;
  /** Called when playback reaches the end. */
  onEnded?: () => void;
  /** Called when media failed to load/decode. */
  onError?: (err: Error) => void;
}

export class PlaybackEngine {
  constructor(opts: PlaybackEngineOptions) { void opts; }
  /** Load media (object URLs + hidden video elements / decoded image). Resolves when the first frame is drawn. */
  async load(project: Project, media: ProjectMedia): Promise<void> { void project; void media; throw new Error('TODO'); }
  /** Project changed (settings, clips, zooms, overlays...). Re-renders the current frame; keeps playing if playing. */
  update(project: Project): void { void project; throw new Error('TODO'); }
  play(): void { throw new Error('TODO'); }
  pause(): void { throw new Error('TODO'); }
  toggle(): void { throw new Error('TODO'); }
  /** Seek to output time; resolves after the exact frame is rendered. */
  async seek(t: Seconds): Promise<void> { void t; throw new Error('TODO'); }
  get currentTime(): Seconds { return 0; }
  get duration(): Seconds { return 0; }
  get playing(): boolean { return false; }
  /** Size of the canvas backing store in device pixels (call on resize). The engine renders at this size. */
  setViewportSize(size: Size): void { void size; throw new Error('TODO'); }
  /** Layout used for the last rendered frame (canvas pixels) — for hit-testing in the UI. */
  getLayout(): Layout | null { return null; }
  /** Camera used for the last rendered frame. */
  getCamera(): CameraState | null { return null; }
  /** Force re-render of the current frame. */
  renderNow(): void { throw new Error('TODO'); }
  /** Volume 0..1 for preview playback (multiplied by project audio volume). */
  setPreviewVolume(v: number): void { void v; }
  destroy(): void {}
}
