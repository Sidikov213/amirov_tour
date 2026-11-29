/**
 * OWNER: agent "playback" (Phase 1).
 * Real-time preview player: plays the edited timeline (cuts + speed) using hidden <video> elements and
 * draws every frame through the Compositor onto a visible canvas.
 *
 * How it plays the edited timeline
 * --------------------------------
 * - The screen <video> is the master clock: it plays at playbackRate = clip.speed (pitch preserved)
 *   and every animation frame we read its currentTime (source time) and map it into the clip to get
 *   the output time. Chrome interpolates currentTime per frame from the audio clock, so camera moves
 *   and overlay fades stay smooth at display rate even for 30 fps recordings.
 * - Clip boundaries: a boundary is "reached" one display frame early (and immediately when
 *   requestVideoFrameCallback reports that the presented frame is already past the clip end), so a
 *   frame that was cut out is never drawn.
 *     · contiguous clips (a split for a speed change): only playbackRate / mute change, no seek;
 *     · real cuts: a second, muted "standby" <video> is pre-seeked to the next cut's source start, so
 *       at the boundary we just swap elements (gapless). If the standby is not ready we hold the last
 *       frame briefly, then fall back to seeking the active element.
 * - The webcam <video> follows sourceTime + syncOffset (see follower.ts).
 *
 * Seeking: "latest wins" (coalesce.ts) — one seek in flight, newer requests replace queued ones, every
 * completed intermediate seek is shown while scrubbing. Every wait has a timeout: never deadlocks.
 *
 * Rendering: one Compositor (quality 'preview') per engine; layout cached per (settings, sizes);
 * zero allocations per frame on the engine side except the CameraState returned by cameraAt().
 * While playing, frames identical to the last one (no new video frame, camera at rest, overlays
 * static) are skipped, which halves the work for 30 fps recordings on 60 Hz screens.
 */
import { cameraAt } from '../camera';
import { Compositor, computeLayout, getOutputSize, preloadRenderFonts } from '../render/compositor';
import { activeOverlaysInto, clampSpeed, clipIndexAtOutput, getOutputDuration, outputToSource, outputToSourceTime } from '../timeline';
import type { ActiveOverlay, CameraState, Clip, Layout, Project, ProjectMedia, ProjectSettings, RenderSources, RenderState, Seconds, Size, TextOverlay } from '../types';
import {
  boundaryLookahead,
  clampOutputTime,
  clipAudioMuted,
  clipSourceToOutput,
  clipStartsInto,
  elementVolume,
  fitSize,
  isContiguous,
  locateSource,
  nextDiscontinuity,
  type SourceLookup,
} from './clock';
import { LatestOnlyRunner } from './coalesce';
import { MediaFollower } from './follower';
import { FrameHold, FrameWatcher } from './frames';
import { createHiddenVideo, decodeImage, disposeVideo, HAVE_CURRENT_DATA, isPlayRefusal, mediaError, seekVideo, tryPlay, waitForFirstFrame } from './media';

export interface PlaybackEngineOptions {
  canvas: HTMLCanvasElement;
  /** Called ~every animation frame while playing, and after seeks. Output time. */
  onTime?: (t: Seconds) => void;
  onPlayingChange?: (playing: boolean) => void;
  /** Called when playback reaches the end. */
  onEnded?: () => void;
  /**
   * Called when media failed to load/decode. load() failures are reported here AND by load()'s
   * rejection (same Error); runtime failures (decode error while playing) only here.
   */
  onError?: (err: Error) => void;
  /**
   * Called whenever the canvas backing store changes size (viewport resize, aspect/crop change),
   * with the new size in device pixels. The UI sizes the canvas element (CSS) from this.
   */
  onCanvasSize?: (size: Size) => void;
  /**
   * Resolves a background-image asset that was not in the ProjectMedia given to load() (e.g. one the
   * user picked later): typically `getMedia` from storage/db. Optional; see also addAsset().
   */
  resolveAsset?: (id: string) => Promise<Blob | null | undefined>;
  /** Cap for the shorter side of the backing store in device px (default 2160). */
  maxRenderShortSide?: number;
}

/** Live performance numbers (for a debug HUD / tests). */
export interface PlaybackStats {
  /** Compositor renders per second over the last measurement window (≈1 s while playing). */
  fps: number;
  /** Animation-frame ticks per second while playing (rendered + skipped identical frames). */
  tickFps: number;
  /** Video frames presented per second by the screen element (requestVideoFrameCallback). */
  videoFps: number;
  /** Mean CPU time of one compositor render (ms) over the last window. */
  renderMs: number;
  rendered: number;
  /** Frames skipped because they would have been identical to the previous one. */
  skipped: number;
  seeks: number;
  /** Cuts crossed by swapping to the pre-seeked standby element. */
  gaplessCuts: number;
  /** Cuts that needed a blocking seek (standby unavailable / not ready in time). */
  blockingCuts: number;
  canvas: Size;
}

const IDENTITY: CameraState = { scale: 1, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 0 };
/** Assumed viewport until setViewportSize() is called. */
const DEFAULT_VIEWPORT: Size = { w: 1280, h: 720 };
const DEFAULT_MAX_SHORT = 2160;
/** How long we hold the last frame at a cut waiting for the standby element before seeking instead. */
const STANDBY_WAIT_MS = 1000;
/** requestVideoFrameCallback is considered alive when it fired within this window. */
const RVFC_ALIVE_MS = 250;
/** Reference short side for output aspect computations. */
const ASPECT_SHORT_SIDE = 1080;

interface DecodedAsset {
  bitmap: ImageBitmap;
  size: Size;
}

export class PlaybackEngine {
  private readonly opts: PlaybackEngineOptions;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly compositor = new Compositor({ quality: 'preview' });
  private readonly maxShort: number;

  private project: Project | null = null;
  private destroyed = false;
  private loaded = false;
  private loadToken = 0;

  // ---- media ----
  private urls: string[] = [];
  /** Every <video> this engine created (incl. ones still loading), so teardown can release them all. */
  private videos: HTMLVideoElement[] = [];
  private screenUrl: string | null = null;
  private active: HTMLVideoElement | null = null;
  private standby: HTMLVideoElement | null = null;
  private standbyLoaded: Promise<void> | null = null;
  private standbyFailed = false;
  private standbyUnlocked = false;
  private webcam: HTMLVideoElement | null = null;
  private follower: MediaFollower | null = null;
  private image: ImageBitmap | null = null;
  private readonly screenSize: Size = { w: 0, h: 0 };
  private readonly webcamSize: Size = { w: 0, h: 0 };
  private readonly screenHold = new FrameHold();
  private readonly webcamHold = new FrameHold();
  private readonly screenFrames = new FrameWatcher();
  private readonly webcamFrames = new FrameWatcher();
  private assetBlobs = new Map<string, Blob>();
  private readonly assets = new Map<string, DecodedAsset>();
  private readonly decoding = new Map<string, Promise<boolean>>();
  private readonly failedAssets = new Set<string>();
  /** Bumped by addAsset(): results of decode jobs started for an older blob are discarded. */
  private readonly assetGen = new Map<string, number>();
  private unlisten: Array<() => void> = [];

  // ---- timeline ----
  private clips: Clip[] = [];
  private readonly starts: number[] = [];
  private _duration = 0;
  private _time = 0;
  private _playing = false;
  private playClip = 0;
  private playToken = 0;
  private playCall = 0;
  private playPending = false;
  private readonly lookup: SourceLookup = { index: -1, inside: false };

  // ---- standby element / cuts ----
  private standbyClip = -1;
  private standbyTarget = NaN;
  private standbyReady = false;
  private standbyToken = 0;
  private waitingForStandby = false;
  private standbyDeadline = 0;

  // ---- loop ----
  private rafId = 0;

  // ---- rendering ----
  private viewport: Size = { w: DEFAULT_VIEWPORT.w, h: DEFAULT_VIEWPORT.h };
  private readonly backing: Size = { w: 0, h: 0 };
  private layout: Layout | null = null;
  private layoutSettings: ProjectSettings | null = null;
  private layoutSW = 0;
  private layoutSH = 0;
  private layoutCW = 0;
  private layoutCH = 0;
  private sizedFor: ProjectSettings | null = null;
  private lastCamera: CameraState | null = null;
  private renderedOnce = false;
  private readonly overlayScratch: ActiveOverlay[] = [];
  private staticOverlays: ActiveOverlay[] = [];
  private staticOverlaysFor: TextOverlay[] | null = null;
  private readonly sources: RenderSources = {
    screen: null,
    screenSize: this.screenSize,
    webcam: null,
    webcamSize: this.webcamSize,
    backgroundImage: null,
    backgroundImageSize: undefined,
  };
  private readonly renderState: RenderState = { camera: IDENTITY, overlays: [], time: 0 };
  private previewVolume = 1;

  // identical-frame skipping
  private lastScreenSerial = -1;
  private lastWebcamSerial = -1;
  private lastScale = NaN;
  private lastCx = NaN;
  private lastCy = NaN;
  private lastVelocity = NaN;
  private lastOverlaySig = NaN;

  // stats
  private statWindowStart = 0;
  private statRenders = 0;
  private statTicks = 0;
  private statRenderMs = 0;
  private readonly stats: PlaybackStats = {
    fps: 0,
    tickFps: 0,
    videoFps: 0,
    renderMs: 0,
    rendered: 0,
    skipped: 0,
    seeks: 0,
    gaplessCuts: 0,
    blockingCuts: 0,
    canvas: { w: 0, h: 0 },
  };

  private readonly seeker: LatestOnlyRunner<Seconds>;

  constructor(opts: PlaybackEngineOptions) {
    this.opts = opts;
    this.canvas = opts.canvas;
    this.ctx = opts.canvas.getContext('2d');
    const max = opts.maxRenderShortSide;
    this.maxShort = typeof max === 'number' && Number.isFinite(max) && max >= 2 ? max : DEFAULT_MAX_SHORT;
    this.seeker = new LatestOnlyRunner<Seconds>(
      (t, isLatest) => this.runSeek(t, isLatest),
      (err) => this.reportError(err),
    );
  }

  // ===========================================================================
  // Public API
  // ===========================================================================

  /** Load media (object URLs + hidden video elements / decoded image). Resolves when the first frame is drawn. */
  async load(project: Project, media: ProjectMedia): Promise<void> {
    if (this.destroyed) throw new Error('The player was closed.');
    const token = ++this.loadToken;
    if (this.teardownMedia()) this.opts.onPlayingChange?.(false);
    this.project = project;
    this.assetBlobs = new Map(Object.entries(media?.assets ?? {}));
    this.applyTimeline(project);
    this._time = 0;
    this.playClip = 0;
    this.resetStats();
    try {
      if (!media?.screen) throw new Error('No media to play.');
      if (!this.ctx) throw new Error('Canvas 2D is not available in this browser.');
      const fonts = preloadRenderFonts().catch(() => undefined);
      if (project.kind === 'image') await this.loadImage(media.screen, token);
      else await this.loadVideos(project, media, token);
      if (token !== this.loadToken) return;
      await fonts;
      // The project may have been updated while we were loading: from here on use this.project.
      const p = this.project ?? project;
      this.applyTimeline(p);
      if (p.settings.background.type === 'image') await this.ensureAsset(p.settings.background.mediaId);
      if (token !== this.loadToken) return;
      this.listen(document, 'visibilitychange', this.onVisibility);
      this.loaded = true;
      this.resizeCanvas();
      if (p.kind === 'video') await this.showFirstFrame(token);
      if (token !== this.loadToken) return;
      this.renderCurrent();
      this.opts.onTime?.(this._time);
    } catch (err) {
      if (token !== this.loadToken) return;
      const e = toError(err);
      this.opts.onError?.(e);
      throw e;
    }
  }

  /** Project changed (settings, clips, zooms, overlays...). Re-renders the current frame; keeps playing if playing. */
  update(project: Project): void {
    if (this.destroyed || !project) return;
    const prev = this.project;
    this.project = project;
    if (!prev || !this.loaded) {
      this.applyTimeline(project);
      return;
    }
    const clipsChanged = project.clips !== prev.clips || project.kind !== prev.kind;
    const settingsChanged = project.settings !== prev.settings;
    if (clipsChanged) this.applyTimeline(project);
    if (settingsChanged) {
      this.resizeCanvas();
      const bg = project.settings.background;
      if (bg.type === 'image') {
        // A newly chosen background gets a fresh attempt (its blob may have been stored meanwhile).
        if (bg !== prev.settings.background) this.failedAssets.delete(bg.mediaId);
        this.requestAsset(bg.mediaId);
      }
    }
    this.applyClipPlayback();
    if (project.kind === 'image' || !this.active) {
      this.renderCurrent();
      return;
    }
    if (clipsChanged) this.onClipsChanged();
    else this.renderCurrent();
  }

  play(): void {
    const p = this.project;
    const el = this.active;
    if (this.destroyed || !this.loaded || !p || p.kind === 'image' || !el) return;
    if (this._playing || !(this._duration > 0)) return;
    if (this._time >= this._duration - 1e-3) this._time = 0; // replay from the start
    const pos = outputToSource(this.clips, this._time);
    if (!pos) return;
    this._playing = true;
    this.playToken++;
    this.waitingForStandby = false;
    this.playClip = pos.clipIndex;
    this.applyClipPlayback();
    // A queued/in-flight seek positions the element itself (runSeek knows we are playing now).
    if (!this.seeker.busy && Math.abs(el.currentTime - pos.sourceTime) > 1e-3) this.seekActiveElement(pos.sourceTime);
    this.startElement(el);
    this.syncWebcam(pos.sourceTime, true);
    this.prepareStandby();
    this.unlockStandby();
    this.resetStatsWindow();
    this.opts.onPlayingChange?.(true);
    this.startLoop();
  }

  pause(): void {
    if (!this._playing) return;
    this._playing = false;
    this.playToken++;
    this.stopLoop();
    this.waitingForStandby = false;
    const el = this.active;
    el?.pause();
    this.follower?.pause();
    if (el && !el.seeking && !this.seeker.busy) {
      const clip = this.clips[this.playClip];
      if (clip) {
        const t = clipSourceToOutput(clip, this.starts[this.playClip], el.currentTime);
        this._time = t < this._duration ? t : this._duration;
      }
    }
    this.renderCurrent();
    this.opts.onTime?.(this._time);
    this.opts.onPlayingChange?.(false);
  }

  toggle(): void {
    if (this._playing) this.pause();
    else this.play();
  }

  /** Seek to output time; resolves after the exact frame is rendered. */
  async seek(t: Seconds): Promise<void> {
    if (this.destroyed || !this.project) return;
    const target = clampOutputTime(t, this._duration);
    this._time = target;
    if (!this.loaded) return; // load() shows the frame at the latest requested time
    if (this.project.kind === 'image' || !this.active) {
      this.renderCurrent();
      this.opts.onTime?.(this._time);
      return;
    }
    return this.seeker.request(target);
  }

  get currentTime(): Seconds {
    return this._time;
  }

  get duration(): Seconds {
    return this._duration;
  }

  get playing(): boolean {
    return this._playing;
  }

  /** Size of the canvas backing store in device pixels (call on resize). The engine renders at this size. */
  setViewportSize(size: Size): void {
    if (this.destroyed) return;
    const w = Math.max(0, Math.floor(Number.isFinite(size?.w) ? size.w : 0));
    const h = Math.max(0, Math.floor(Number.isFinite(size?.h) ? size.h : 0));
    if (w === this.viewport.w && h === this.viewport.h) return;
    this.viewport = { w, h };
    if (this.project && this.resizeCanvas(true)) this.renderCurrent();
  }

  /** Current canvas backing-store size (device px): the viewport-fitted output aspect. */
  getCanvasSize(): Size {
    return { w: this.backing.w, h: this.backing.h };
  }

  /** Layout used for the last rendered frame (canvas pixels) — for hit-testing in the UI. */
  getLayout(): Layout | null {
    return this.renderedOnce ? this.layout : null;
  }

  /** Camera used for the last rendered frame. */
  getCamera(): CameraState | null {
    return this.lastCamera;
  }

  /** Force re-render of the current frame. */
  renderNow(): void {
    if (this.destroyed) return;
    this.renderCurrent();
  }

  /** Volume 0..1 for preview playback (multiplied by project audio volume). */
  setPreviewVolume(v: number): void {
    this.previewVolume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
    this.applyClipPlayback();
  }

  /** Provide (or replace) the blob of an asset, e.g. a background image added after load(). */
  addAsset(id: string, blob: Blob): void {
    if (this.destroyed || !id || !blob) return;
    this.assetBlobs.set(id, blob);
    this.failedAssets.delete(id);
    this.assetGen.set(id, (this.assetGen.get(id) ?? 0) + 1);
    this.decoding.delete(id); // an in-flight job for the old blob no longer blocks a new one
    const old = this.assets.get(id);
    if (old) {
      old.bitmap.close();
      this.assets.delete(id);
    }
    const bg = this.project?.settings.background;
    if (this.loaded && bg?.type === 'image' && bg.mediaId === id) this.requestAsset(id);
  }

  /** Performance counters (copy). */
  getStats(): PlaybackStats {
    this.stats.canvas = { w: this.backing.w, h: this.backing.h };
    return { ...this.stats };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.loadToken++;
    this.teardownMedia();
    this.seeker.dispose();
    this.compositor.dispose();
    this.screenHold.dispose();
    this.webcamHold.dispose();
    this.project = null;
  }

  // ===========================================================================
  // Loading / teardown
  // ===========================================================================

  private async loadImage(blob: Blob, token: number): Promise<void> {
    const bmp = await decodeImage(blob);
    if (token !== this.loadToken) {
      bmp.close();
      return;
    }
    this.image = bmp;
    this.screenSize.w = bmp.width;
    this.screenSize.h = bmp.height;
  }

  private async loadVideos(project: Project, media: ProjectMedia, token: number): Promise<void> {
    const url = this.track(URL.createObjectURL(media.screen));
    this.screenUrl = url;
    const screen = this.createVideo(url, false);
    this.active = screen;
    this.bindScreenEvents(screen);

    let webcamLoad: Promise<void> = Promise.resolve();
    if (media.webcam && project.webcam) {
      const wurl = this.track(URL.createObjectURL(media.webcam));
      const cam = this.createVideo(wurl, true);
      webcamLoad = waitForFirstFrame(cam).then(
        () => {
          if (token !== this.loadToken) disposeVideo(cam); // superseded by a newer load()
          else this.attachWebcam(cam);
        },
        (err: unknown) => {
          // A broken webcam track must not prevent editing the screen recording.
          if (token === this.loadToken) console.warn('[glint] webcam video could not be loaded:', err);
          disposeVideo(cam);
        },
      );
    }
    await Promise.all([waitForFirstFrame(screen), webcamLoad]);
    if (token !== this.loadToken) return;
    this.updateScreenSize();
    this.screenFrames.watch(screen);
  }

  private attachWebcam(cam: HTMLVideoElement): void {
    this.webcam = cam;
    this.webcamSize.w = cam.videoWidth || this.project?.webcam?.width || 0;
    this.webcamSize.h = cam.videoHeight || this.project?.webcam?.height || 0;
    this.follower = new MediaFollower(cam, undefined, () => this.webcamHold.capture(cam));
    this.webcamFrames.watch(cam);
    this.listen(cam, 'seeked', () => {
      this.follower?.notifySeeked();
      if (!this._playing && !this.seeker.busy && this.loaded) this.renderCurrent();
    });
    this.listen(cam, 'resize', () => {
      this.webcamSize.w = cam.videoWidth;
      this.webcamSize.h = cam.videoHeight;
    });
    this.listen(cam, 'error', () => {
      if (this.webcam !== cam) return;
      console.warn('[glint] webcam video failed:', mediaError(cam).message);
      this.webcamFrames.stop();
      this.webcam = null;
      this.follower = null;
      disposeVideo(cam);
      this.renderCurrent();
    });
  }

  /** Position the element(s) on the frame for the current output time and wait until decoded. */
  private async showFirstFrame(token: number): Promise<void> {
    const el = this.active;
    if (!el) return;
    this._time = clampOutputTime(this._time, this._duration);
    const src = this.sourceAt(this._time);
    await Promise.all([seekVideo(el, src), this.seekWebcamTo(src)]);
    if (token !== this.loadToken) return;
    this.updateScreenSize();
  }

  /** Stop everything and release media. Returns whether playback was running. */
  private teardownMedia(): boolean {
    const wasPlaying = this._playing;
    this.stopLoop();
    this._playing = false;
    this.playToken++;
    this.playPending = false;
    this.waitingForStandby = false;
    this.invalidateStandby();
    this.seeker.cancel();
    this.screenFrames.stop();
    this.webcamFrames.stop();
    for (const off of this.unlisten) off();
    this.unlisten = [];
    // Release decoders before revoking the URLs they read from.
    for (const v of this.videos) disposeVideo(v);
    this.videos = [];
    this.active = null;
    this.standby = null;
    this.standbyLoaded = null;
    this.standbyFailed = false;
    this.standbyUnlocked = false;
    this.webcam = null;
    this.follower = null;
    this.screenUrl = null;
    this.image?.close();
    this.image = null;
    for (const a of this.assets.values()) a.bitmap.close();
    this.assets.clear();
    this.decoding.clear();
    this.failedAssets.clear();
    this.assetGen.clear();
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
    this.screenHold.invalidate();
    this.webcamHold.invalidate();
    this.screenSize.w = this.screenSize.h = 0;
    this.webcamSize.w = this.webcamSize.h = 0;
    this.loaded = false;
    this.layout = null;
    this.sizedFor = null;
    this.lastCamera = null;
    this.renderedOnce = false;
    return wasPlaying;
  }

  private createVideo(url: string, muted: boolean): HTMLVideoElement {
    const v = createHiddenVideo(url, muted);
    this.videos.push(v);
    return v;
  }

  private track(url: string): string {
    this.urls.push(url);
    return url;
  }

  private listen(target: EventTarget, type: string, fn: () => void): void {
    target.addEventListener(type, fn);
    this.unlisten.push(() => target.removeEventListener(type, fn));
  }

  private bindScreenEvents(el: HTMLVideoElement): void {
    this.listen(el, 'seeked', () => {
      // A seek we did not await (cut fallback, clip edit) finished while paused: show its frame.
      if (el === this.active && !this._playing && !this.seeker.busy && this.loaded) this.renderCurrent();
    });
    this.listen(el, 'resize', () => {
      if (el !== this.active) return;
      this.updateScreenSize();
      if (this.loaded && this.resizeCanvas(true)) this.renderCurrent();
    });
    this.listen(el, 'play', () => {
      // Started from outside (media keys / OS media controls): adopt it.
      if (el === this.active && !this._playing && !el.paused && this.loaded) this.play();
    });
    this.listen(el, 'error', () => {
      if (!this.loaded) return; // load() reports its own failure
      if (el === this.active) {
        this.pause();
        this.reportError(mediaError(el));
      } else if (el === this.standby) {
        this.dropStandby();
      }
    });
  }

  private readonly onVisibility = (): void => {
    // Hidden tabs get no animation frames, so cuts could not be honoured: pause instead of playing
    // through cut-out footage.
    if (document.visibilityState === 'hidden' && this._playing) this.pause();
  };

  private updateScreenSize(): void {
    const el = this.active;
    const ref = this.project?.screen;
    this.screenSize.w = el?.videoWidth || ref?.width || 0;
    this.screenSize.h = el?.videoHeight || ref?.height || 0;
  }

  // ===========================================================================
  // Timeline helpers
  // ===========================================================================

  private applyTimeline(p: Project): void {
    this.clips = p.kind === 'video' && Array.isArray(p.clips) ? p.clips : [];
    clipStartsInto(this.clips, this.starts);
    const d = getOutputDuration(this.clips);
    this._duration = Number.isFinite(d) && d > 0 ? d : 0;
  }

  /** Source time shown at output time t (0 for an empty timeline). */
  private sourceAt(t: Seconds): Seconds {
    const s = outputToSourceTime(this.clips, t);
    return Number.isFinite(s) ? s : 0;
  }

  private speedAt(t: Seconds): number {
    const i = clipIndexAtOutput(this.clips, t);
    return i >= 0 ? clampSpeed(this.clips[i].speed) : 1;
  }

  /** Clips were edited: keep playing from the same source position, or keep the paused playhead. */
  private onClipsChanged(): void {
    const el = this.active;
    if (!el) return;
    this.invalidateStandby();
    if (this._playing) {
      this.waitingForStandby = false;
      const src = el.seeking ? this.sourceAt(this._time) : el.currentTime;
      const loc = locateSource(this.clips, src, this.lookup);
      if (loc.index < 0) {
        this.finish();
        return;
      }
      this.playClip = loc.index;
      this.applyClipPlayback();
      const clip = this.clips[loc.index];
      if (!loc.inside) this.cutTo(loc.index, clip.sourceStart, false); // we are inside a part that was just cut
      else if (el.paused) this.startElement(el);
      this._time = Math.min(this._duration, clipSourceToOutput(clip, this.starts[loc.index], src));
      this.prepareStandby();
      this.renderCurrent();
      this.opts.onTime?.(this._time);
      return;
    }
    const t = clampOutputTime(this._time, this._duration);
    const moved = t !== this._time;
    this._time = t;
    this.renderCurrent(); // instant feedback with the frame we have
    if (this.seeker.busy || Math.abs(el.currentTime - this.sourceAt(t)) > 1e-3) void this.seeker.request(t);
    if (moved) this.opts.onTime?.(t);
  }

  // ===========================================================================
  // Playback loop
  // ===========================================================================

  private startLoop(): void {
    if (this.rafId === 0) this.rafId = requestAnimationFrame(this.tick);
  }

  private stopLoop(): void {
    if (this.rafId !== 0) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  private readonly tick = (now: number): void => {
    this.rafId = 0;
    if (!this._playing || this.destroyed) return;
    this.rafId = requestAnimationFrame(this.tick);
    this.statTicks++;
    this.step(now);
    this.updateStats(now);
  };

  /** One animation frame of playback. */
  private step(now: number): void {
    const el = this.active;
    if (!el) return;
    if (this.waitingForStandby) {
      if (now > this.standbyDeadline) this.standbyTimedOut();
      return;
    }
    const clip = this.clips[this.playClip];
    if (!clip) {
      this.finish();
      return;
    }
    if (el.seeking) return; // a cut / seek is completing: keep the last drawn frame
    if (el.paused && !el.ended && !this.playPending) {
      this.pause(); // paused from outside (OS media controls, headphones unplugged...)
      return;
    }
    const src = el.currentTime;
    if (this.reachedClipEnd(el, clip, src)) {
      this.crossBoundary(src);
      return;
    }
    this.drawPlaying(clip, src);
  }

  private drawPlaying(clip: Clip, src: Seconds, force = false): void {
    const t = clipSourceToOutput(clip, this.starts[this.playClip], src);
    this._time = t < this._duration ? t : this._duration;
    const speed = clampSpeed(clip.speed);
    this.draw(this._time, src, speed, force);
    this.syncWebcam(src, true);
    this.opts.onTime?.(this._time);
  }

  private reachedClipEnd(el: HTMLVideoElement, clip: Clip, src: Seconds): boolean {
    if (el.ended) return true;
    const end = clip.sourceEnd;
    if (src >= end - boundaryLookahead(clip.speed)) return true;
    // The presented frame is already past the end although currentTime lags behind it. The extra
    // proximity checks reject a stale mediaTime from before a seek.
    const mt = this.screenFrames.mediaTime;
    return mt >= end - 1e-4 && mt < end + 1 && src > end - 0.25;
  }

  private crossBoundary(src: Seconds): void {
    const cur = this.playClip;
    const next = cur + 1;
    if (next >= this.clips.length) {
      this.finish();
      return;
    }
    if (isContiguous(this.clips, cur)) {
      // Same source position (split for a speed change): just switch rate / mute.
      this.playClip = next;
      this.applyClipPlayback();
      this.drawPlaying(this.clips[next], Math.max(src, this.clips[next].sourceStart), true);
      return;
    }
    if (this.standby && this.standbyClip === next) {
      if (this.standbyReady) {
        this.swapTo(next);
        return;
      }
      // Standby still seeking: hold the last frame (and silence) for a moment rather than seeking twice.
      this.active?.pause();
      this.waitingForStandby = true;
      this.standbyDeadline = performance.now() + STANDBY_WAIT_MS;
      return;
    }
    this.cutTo(next, this.clips[next].sourceStart, true);
  }

  /** Gapless cut: the pre-seeked standby element becomes the active one. */
  private swapTo(next: number): void {
    const old = this.active;
    const nu = this.standby;
    if (!old || !nu) return;
    this.active = nu;
    this.standby = old;
    this.playClip = next;
    this.waitingForStandby = false;
    this.invalidateStandby();
    old.pause();
    old.muted = true;
    this.screenFrames.watch(nu);
    this.applyClipPlayback();
    this.startElement(nu);
    this.stats.gaplessCuts++;
    const clip = this.clips[next];
    this.drawPlaying(clip, Math.max(nu.currentTime, clip.sourceStart), true);
    this.prepareStandby();
  }

  /** Blocking cut: seek the active element to `src` (it keeps playing once the seek completes). */
  private cutTo(next: number, src: Seconds, count: boolean): void {
    const el = this.active;
    if (!el) return;
    this.playClip = next;
    this.applyClipPlayback();
    this.seekActiveElement(src);
    if (el.paused && this._playing) this.startElement(el);
    if (count) this.stats.blockingCuts++;
    this.prepareStandby();
  }

  private standbyTimedOut(): void {
    this.waitingForStandby = false;
    const next = this.playClip + 1;
    if (next >= this.clips.length) {
      this.finish();
      return;
    }
    if (this.standbyClip === next && this.standbyReady) {
      this.swapTo(next);
      return;
    }
    this.invalidateStandby();
    this.cutTo(next, this.clips[next].sourceStart, true);
  }

  /** Reached the end of the last clip. */
  private finish(): void {
    const wasPlaying = this._playing;
    this.stopLoop();
    this._playing = false;
    this.playToken++;
    this.waitingForStandby = false;
    const el = this.active;
    el?.pause();
    this.follower?.pause();
    this._time = this._duration;
    this.renderCurrent();
    // If the presented frame already belongs to cut-out footage, settle on the clip's last frame.
    const last = this.clips[this.clips.length - 1];
    if (el && last && (this.screenFrames.mediaTime >= last.sourceEnd - 1e-4 || el.currentTime >= last.sourceEnd)) {
      void this.seeker.request(this._duration);
    }
    this.opts.onTime?.(this._time);
    if (wasPlaying) this.opts.onPlayingChange?.(false);
    this.opts.onEnded?.();
  }

  /** play() the element; a refusal (autoplay policy) or failure stops the engine. */
  private startElement(el: HTMLVideoElement): void {
    const token = this.playToken;
    const call = ++this.playCall;
    this.playPending = true;
    void tryPlay(el).then(({ ok, error }) => {
      if (call === this.playCall) this.playPending = false;
      if (ok || token !== this.playToken || el !== this.active || !this._playing) return;
      if (isPlayRefusal(error) || el.paused) {
        if (isPlayRefusal(error)) console.warn('[glint] playback was blocked by the browser:', error);
        this.pause();
      }
    });
  }

  /** Mirror the current clip's speed and the audio settings onto the active element. */
  private applyClipPlayback(): void {
    const el = this.active;
    const p = this.project;
    if (!el || !p) return;
    const clip = this.clips[this.playClip];
    const rate = clip ? clampSpeed(clip.speed) : 1;
    if (el.playbackRate !== rate) el.playbackRate = rate;
    if (el.defaultPlaybackRate !== rate) el.defaultPlaybackRate = rate;
    if (!el.preservesPitch) el.preservesPitch = true;
    const muted = clipAudioMuted(clip, p.settings.audio) || p.screen?.hasAudio === false;
    if (el.muted !== muted) el.muted = muted;
    const vol = elementVolume(p.settings.audio, this.previewVolume);
    if (Math.abs(el.volume - vol) > 1e-4) el.volume = vol;
  }

  /** Seek the visible element without awaiting it, keeping a copy of its frame for renders meanwhile. */
  private seekActiveElement(src: Seconds): void {
    const el = this.active;
    if (!el) return;
    this.screenHold.capture(el);
    this.screenFrames.mediaTime = -1;
    this.stats.seeks++;
    try {
      el.currentTime = src;
    } catch {
      /* element torn down */
    }
  }

  // ===========================================================================
  // Standby element (gapless cuts)
  // ===========================================================================

  /** Pre-seek the standby element to the next cut after the current clip. */
  private prepareStandby(): void {
    if (!this.active || this.destroyed || this.project?.kind !== 'video') return;
    const next = nextDiscontinuity(this.clips, this.playClip);
    if (next < 0) {
      this.invalidateStandby();
      return;
    }
    const target = this.clips[next].sourceStart;
    if (this.standbyClip === next && this.standbyTarget === target) return; // already prepared / preparing
    const sb = this.ensureStandbyElement();
    if (!sb) return;
    const token = ++this.standbyToken;
    this.standbyClip = next;
    this.standbyTarget = target;
    this.standbyReady = false;
    if (!sb.paused) sb.pause();
    sb.muted = true;
    const loaded = this.standbyLoaded ?? Promise.resolve();
    void loaded
      .then(() => (token === this.standbyToken && this.standby === sb ? seekVideo(sb, target) : false))
      .then((ok) => {
        if (token !== this.standbyToken || this.standby !== sb || this.destroyed) return;
        this.standbyReady = ok || sb.readyState >= HAVE_CURRENT_DATA;
        if (this.standbyReady && this.waitingForStandby && this.standbyClip === this.playClip + 1) this.swapTo(this.standbyClip);
      });
  }

  private ensureStandbyElement(): HTMLVideoElement | null {
    if (this.standby) return this.standby;
    if (this.standbyFailed || !this.screenUrl) return null;
    const v = this.createVideo(this.screenUrl, true);
    this.bindScreenEvents(v);
    this.standby = v;
    this.standbyLoaded = waitForFirstFrame(v).catch((err: unknown) => {
      console.warn('[glint] second video element unavailable, cuts will seek:', err);
      if (this.standby === v) this.dropStandby();
    });
    return v;
  }

  private dropStandby(): void {
    const v = this.standby;
    this.standby = null;
    this.standbyLoaded = null;
    this.standbyFailed = true;
    this.invalidateStandby();
    if (v && v !== this.active) disposeVideo(v);
  }

  private invalidateStandby(): void {
    this.standbyToken++;
    this.standbyClip = -1;
    this.standbyTarget = NaN;
    this.standbyReady = false;
  }

  /**
   * Safari only lets an element play with sound if play() was first called on it during a user
   * gesture. play() runs inside the gesture, so bless the standby element there once.
   */
  private unlockStandby(): void {
    const sb = this.standby;
    if (!sb || this.standbyUnlocked) return;
    this.standbyUnlocked = true;
    try {
      sb.muted = false;
      void sb.play().catch(() => undefined);
      sb.pause();
    } catch {
      /* ignore */
    } finally {
      sb.muted = true;
    }
  }

  // ===========================================================================
  // Seeking
  // ===========================================================================

  private async runSeek(t: Seconds, isLatest: () => boolean): Promise<void> {
    const el = this.active;
    if (!el || this.destroyed) return;
    const pos = outputToSource(this.clips, t);
    const src = pos ? pos.sourceTime : 0;
    const playing = this._playing;
    if (playing && pos) {
      this.waitingForStandby = false;
      this.playClip = pos.clipIndex;
      this.applyClipPlayback();
      if (el.paused) this.startElement(el);
    }
    this.screenHold.capture(el);
    this.screenFrames.mediaTime = -1;
    this.stats.seeks++;
    await Promise.all([seekVideo(el, src), playing ? Promise.resolve(true) : this.seekWebcamTo(src)]);
    if (this.destroyed || el !== this.active) return;
    if (this._playing) {
      // The animation loop draws from here on; re-target the standby for the new position.
      if (playing) {
        this.invalidateStandby();
        this.prepareStandby();
      }
      return;
    }
    if (!isLatest()) {
      // Scrubbing: show this intermediate frame (progressive feedback) but don't move the playhead.
      this.draw(t, src, pos ? clampSpeed(pos.clip.speed) : 1, true);
      return;
    }
    this.renderCurrent();
    this.opts.onTime?.(this._time);
  }

  /** Paused: position the webcam for source time `src` and wait for its frame. */
  private seekWebcamTo(src: Seconds): Promise<boolean> {
    const cam = this.webcam;
    const f = this.follower;
    const p = this.project;
    if (!cam || !f || !p) return Promise.resolve(true);
    const target = f.clampTime(src + (p.settings.webcam?.syncOffset || 0));
    f.markHeld(target);
    if (!cam.paused) cam.pause();
    if (!cam.seeking && Math.abs(cam.currentTime - target) < 1e-3) return Promise.resolve(true);
    this.webcamHold.capture(cam);
    return seekVideo(cam, target);
  }

  private syncWebcam(src: Seconds, playing: boolean): void {
    const f = this.follower;
    const p = this.project;
    if (!f || !p) return;
    const clip = this.clips[this.playClip];
    const rate = clip ? clampSpeed(clip.speed) : 1;
    f.follow(src + (p.settings.webcam?.syncOffset || 0), rate, playing);
  }

  // ===========================================================================
  // Rendering
  // ===========================================================================

  /** Fit the output aspect into the viewport and size the backing store. Returns true when it changed. */
  private resizeCanvas(force = false): boolean {
    const p = this.project;
    if (!p) return false;
    if (!force && this.sizedFor === p.settings && this.backing.w > 0) return false;
    this.sizedFor = p.settings;
    const screen: Size =
      this.screenSize.w > 0 && this.screenSize.h > 0 ? this.screenSize : { w: p.screen?.width || 1920, h: p.screen?.height || 1080 };
    const out = getOutputSize(p.settings, screen, ASPECT_SHORT_SIDE);
    const fit = fitSize(this.viewport, out, this.maxShort);
    if (fit.w === this.backing.w && fit.h === this.backing.h) return false;
    this.backing.w = fit.w;
    this.backing.h = fit.h;
    this.canvas.width = fit.w;
    this.canvas.height = fit.h;
    this.layout = null;
    this.opts.onCanvasSize?.({ w: fit.w, h: fit.h });
    return true;
  }

  private ensureLayout(settings: ProjectSettings): Layout {
    const s = this.screenSize;
    const c = this.backing;
    if (
      this.layout &&
      this.layoutSettings === settings &&
      this.layoutSW === s.w &&
      this.layoutSH === s.h &&
      this.layoutCW === c.w &&
      this.layoutCH === c.h
    ) {
      return this.layout;
    }
    this.layout = computeLayout(settings, s, c);
    this.layoutSettings = settings;
    this.layoutSW = s.w;
    this.layoutSH = s.h;
    this.layoutCW = c.w;
    this.layoutCH = c.h;
    return this.layout;
  }

  /** Re-render what should be on screen right now (paused frame, or the playing frame). */
  private renderCurrent(): void {
    const p = this.project;
    if (!p || !this.loaded || this.destroyed) return;
    if (p.kind === 'image') {
      this.draw(0, 0, 1, true);
      return;
    }
    const el = this.active;
    if (this._playing && el && !el.seeking && !this.waitingForStandby) {
      const clip = this.clips[this.playClip];
      if (clip) {
        const src = el.currentTime;
        this.draw(this._time, src, clampSpeed(clip.speed), true);
        return;
      }
    }
    const src = this.sourceAt(this._time);
    this.draw(this._time, src, this.speedAt(this._time), true);
    if (!this._playing && !this.seeker.busy) this.syncWebcam(src, false);
  }

  /** Draw one frame for output time `t` / source time `src` through the compositor. */
  private draw(t: Seconds, src: Seconds, speed: number, force: boolean): void {
    const p = this.project;
    const ctx = this.ctx;
    if (!p || !ctx || this.destroyed || !this.loaded) return;
    if (this.backing.w === 0) this.resizeCanvas(true);
    const settings = p.settings;
    const layout = this.ensureLayout(settings);
    const isImage = p.kind === 'image';

    let camera: CameraState = IDENTITY;
    if (!isImage && p.zooms && p.zooms.length > 0) {
      camera = cameraAt(p.zooms, src, settings.camera, p.clips);
      // Camera velocity is per source second; on screen it moves `speed` times faster.
      if (speed !== 1 && camera.velocity > 0) {
        const v = camera.velocity * speed;
        camera = { scale: camera.scale, center: camera.center, velocity: v < 1 ? v : 1, zoomAmount: camera.zoomAmount };
      }
    }
    // Image projects have no timeline: overlays are always fully shown.
    const overlays = isImage ? this.imageOverlays(p.overlays) : activeOverlaysInto(p.overlays, t, this.overlayScratch);

    const s = this.sources;
    s.screen = isImage ? this.image : this.screenHold.frameFor(this.active);
    const showWebcam = !isImage && this.webcam !== null && settings.webcam?.enabled === true;
    s.webcam = showWebcam ? this.webcamHold.frameFor(this.webcam) : null;
    const bg = settings.background;
    const asset = bg.type === 'image' ? this.assets.get(bg.mediaId) : undefined;
    s.backgroundImage = asset ? asset.bitmap : null;
    s.backgroundImageSize = asset ? asset.size : undefined;
    if (bg.type === 'image' && !asset) this.requestAsset(bg.mediaId);

    if (!force && this.isRepeatFrame(camera, overlays, showWebcam)) {
      this.stats.skipped++;
      return;
    }

    const st = this.renderState;
    st.camera = camera;
    st.overlays = overlays;
    st.time = t;
    const t0 = performance.now();
    this.compositor.render(ctx, settings, s, st, layout);
    this.statRenderMs += performance.now() - t0;
    this.statRenders++;
    this.stats.rendered++;
    this.renderedOnce = true;
    this.lastCamera = camera;
    this.rememberFrame(camera, overlays);
  }

  /**
   * While playing: true when this frame would be pixel-identical to the last one — no new screen or
   * webcam frame was presented (requestVideoFrameCallback must be alive to know), the camera is at
   * the same pose and overlays have the same fade state.
   */
  private isRepeatFrame(camera: CameraState, overlays: ActiveOverlay[], webcam: boolean): boolean {
    if (!this._playing) return false;
    const now = performance.now();
    if (!this.screenFrames.alive(now, RVFC_ALIVE_MS) || this.screenFrames.serial !== this.lastScreenSerial) return false;
    if (webcam && (!this.webcamFrames.alive(now, RVFC_ALIVE_MS) || this.webcamFrames.serial !== this.lastWebcamSerial)) return false;
    return (
      camera.scale === this.lastScale &&
      camera.center.x === this.lastCx &&
      camera.center.y === this.lastCy &&
      camera.velocity === this.lastVelocity &&
      overlaySignature(overlays) === this.lastOverlaySig
    );
  }

  private rememberFrame(camera: CameraState, overlays: ActiveOverlay[]): void {
    this.lastScreenSerial = this.screenFrames.serial;
    this.lastWebcamSerial = this.webcamFrames.serial;
    this.lastScale = camera.scale;
    this.lastCx = camera.center.x;
    this.lastCy = camera.center.y;
    this.lastVelocity = camera.velocity;
    this.lastOverlaySig = overlaySignature(overlays);
  }

  private imageOverlays(list: TextOverlay[]): ActiveOverlay[] {
    if (list !== this.staticOverlaysFor) {
      this.staticOverlaysFor = list;
      this.staticOverlays = (list ?? []).map((overlay) => ({ overlay, appear: 1 }));
    }
    return this.staticOverlays;
  }

  // ===========================================================================
  // Background image assets
  // ===========================================================================

  /** Start decoding asset `id` if needed; re-renders when it becomes available. */
  private requestAsset(id: string): void {
    if (!id || this.assets.has(id) || this.decoding.has(id) || this.failedAssets.has(id)) return;
    void this.ensureAsset(id).then((ok) => {
      if (ok && this.loaded && !this.destroyed) this.renderCurrent();
    });
  }

  /** Decode asset `id` (deduped). Resolves false when it is unavailable. Never rejects. */
  private ensureAsset(id: string): Promise<boolean> {
    if (this.assets.has(id)) return Promise.resolve(true);
    if (this.failedAssets.has(id)) return Promise.resolve(false);
    const pending = this.decoding.get(id);
    if (pending) return pending;
    // Register the job before it can settle: `.finally` always runs asynchronously, after set().
    const job: Promise<boolean> = this.decodeAsset(id, this.loadToken).finally(() => {
      if (this.decoding.get(id) === job) this.decoding.delete(id);
    });
    this.decoding.set(id, job);
    return job;
  }

  private async decodeAsset(id: string, token: number): Promise<boolean> {
    const gen = this.assetGen.get(id) ?? 0;
    const stale = (): boolean => token !== this.loadToken || this.destroyed || gen !== (this.assetGen.get(id) ?? 0);
    try {
      let blob = this.assetBlobs.get(id) ?? null;
      if (!blob && this.opts.resolveAsset) blob = (await this.opts.resolveAsset(id)) ?? null;
      if (!blob) throw new Error(`Background image ${id} is missing.`);
      const bitmap = await decodeImage(blob);
      if (stale()) {
        bitmap.close();
        return false;
      }
      this.assets.set(id, { bitmap, size: { w: bitmap.width, h: bitmap.height } });
      return true;
    } catch (err) {
      if (!stale()) {
        this.failedAssets.add(id);
        console.warn('[glint] background image unavailable:', err);
      }
      return false;
    }
  }

  // ===========================================================================
  // Misc
  // ===========================================================================

  private reportError(err: unknown): void {
    if (this.destroyed) return;
    const e = toError(err);
    if (this.opts.onError) this.opts.onError(e);
    else console.error('[glint] playback error:', e);
  }

  private resetStats(): void {
    const st = this.stats;
    st.fps = st.tickFps = st.videoFps = st.renderMs = 0;
    st.rendered = st.skipped = st.seeks = st.gaplessCuts = st.blockingCuts = 0;
    this.resetStatsWindow();
  }

  private resetStatsWindow(): void {
    this.statWindowStart = performance.now();
    this.statRenders = 0;
    this.statTicks = 0;
    this.statRenderMs = 0;
    this.screenFrames.counted = 0;
  }

  private updateStats(now: number): void {
    const dt = now - this.statWindowStart;
    if (dt < 1000) return;
    const st = this.stats;
    st.fps = (this.statRenders * 1000) / dt;
    st.tickFps = (this.statTicks * 1000) / dt;
    st.videoFps = (this.screenFrames.counted * 1000) / dt;
    st.renderMs = this.statRenders > 0 ? this.statRenderMs / this.statRenders : 0;
    this.statWindowStart = now;
    this.statRenders = 0;
    this.statTicks = 0;
    this.statRenderMs = 0;
    this.screenFrames.counted = 0;
  }
}

/** Cheap fingerprint of the overlay fade state (count + appear values). */
function overlaySignature(list: ActiveOverlay[]): number {
  let sig = list.length;
  for (let i = 0; i < list.length; i++) sig += list[i].appear * (i + 2) * 1.618;
  return sig;
}

function toError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(typeof err === 'string' ? err : 'Playback failed.');
}
