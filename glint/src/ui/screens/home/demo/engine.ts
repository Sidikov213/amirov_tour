/**
 * Hero demo engine: the REAL Glint compositor + camera rendering a synthetic recording in a loop.
 * Framework-free; HeroDemo.tsx owns the DOM wiring (resize, visibility, reduced motion, locale).
 *
 * Per frame: blit the cached app base + paint its moving parts → cameraAt() →
 * Compositor.render(). At each loop boundary the background preset changes (calm presets only) and the
 * last frame of the previous loop cross-fades out (a snapshot drawn on top with decreasing alpha).
 * After every drawn frame `onFrame` reports the loop time and the camera zoom, so the page can show a
 * truthful timecode / zoom readout under the canvas.
 *
 * Cost control (a marketing animation must stay cheap, also without GPU raster): frames are drawn at
 * most 30 times a second, the backing store is capped at 1.5× DPR, and the fake app is painted only as
 * sharp as the strongest zoom needs at the current output size. When frames still take long to draw
 * (software canvas, low-end devices) the engine drops to 24 fps at 1× DPR.
 */
import type { ActiveOverlay, ProjectSettings, TextOverlay, ZoomSegment } from '../../../../core/types';
import { cameraAt, IDENTITY_CAMERA } from '../../../../core/camera';
import { activeOverlaysInto, createOverlayAt } from '../../../../core/timeline';
import { Compositor, computeLayout, preloadRenderFonts } from '../../../../core/render/compositor';
import { BACKGROUND_PRESETS, getPreset } from '../../../../core/render/backgrounds';
import { defaultSettings } from '../../../../core/defaults';
import {
  APP_H,
  APP_W,
  drawBase,
  drawFrame,
  drawNewRowSprite,
  drawRowsSprite,
  FOCUS,
  loadSceneFonts,
  LOOP,
  newRowSpriteSize,
  rowsSpriteSize,
  SS,
  type DemoTexts,
} from './scene';

/** Background presets shown, one per loop: quiet, low-saturation looks only (DESIGN.md §6). */
const CALM_PRESETS = ['studio', 'fog', 'sage', 'dune', 'slate'];
export const DEMO_PRESETS: string[] = (() => {
  const ids = CALM_PRESETS.filter((id) => BACKGROUND_PRESETS.some((p) => p.id === id));
  return ids.length ? ids : BACKGROUND_PRESETS.slice(0, 1).map((p) => p.id);
})();
const FIRST_PRESET = DEMO_PRESETS[0] ?? 'studio';

/** What the monitor bar under the canvas shows for the frame that was just drawn. */
export interface DemoFrameInfo {
  /** Loop time, seconds. */
  t: number;
  /** Camera zoom factor (1 = no zoom). */
  zoom: number;
  /** Frames per second the engine is drawing at (30, or 24 in low-power mode). */
  fps: number;
}

export interface DemoCopy {
  app: DemoTexts;
  chromeTitle: string;
  callouts: [string, string];
}

export interface DemoEngineOptions {
  onPresetChange?: (presetId: string) => void;
  /** Called after every drawn frame (also for the reduced-motion still). Keep it cheap. */
  onFrame?: (info: DemoFrameInfo) => void;
}

/**
 * The loop opens and ends on the unzoomed overview (the framed recording on its background), and zooms
 * stay moderate (at most 1.6×) so a zoomed view still reads as a screen, not a blown-up crop. Each focus
 * keeps the crop edges in the app's margins (see scene.ts FOCUS).
 */
const ZOOMS: ZoomSegment[] = [
  { id: 'z1', start: 2.6, end: 6.3, scale: 1.6, focus: FOCUS.input, mode: 'fixed', auto: true },
  { id: 'z2', start: 6.4, end: 9.1, scale: 1.5, focus: FOCUS.add, mode: 'fixed', auto: true },
  { id: 'z3', start: 9.4, end: 11.5, scale: 1.6, focus: FOCUS.total, mode: 'fixed', auto: true },
];

/** Frame shown for prefers-reduced-motion (the new line is in, camera at rest). */
const STATIC_T = 8.4;
const FADE = 0.9;
const MAX_DPR = 1.5;
const FPS = 30;
/** Low-power mode (frames are expensive to draw here). */
const LOW_FPS = 24;
const LOW_DPR = 1;
/** Average draw time (ms) above which the engine switches to low-power mode... */
const SLOW_DRAW_MS = 9;
/** ...measured over this many frames. */
const COST_FRAMES = 40;
/** Strongest zoom of the demo: the source must be this sharp at that zoom. */
const MAX_ZOOM = Math.max(...ZOOMS.map((z) => z.scale));
const MIN_SS = 0.5;

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function demoSettings(presetId: string, chromeTitle: string): ProjectSettings {
  const s = defaultSettings('video');
  const preset = getPreset(presetId) ?? BACKGROUND_PRESETS[0];
  s.aspect = '16:9';
  if (preset) s.background = preset.background;
  s.frame = { ...s.frame, padding: 0.075, radius: 0.014, shadow: 0.35, borderWidth: 0, chrome: 'none', chromeTitle };
  // No camera bubble here: a drawn presenter would be an illustration, and the hero shows only real output.
  s.webcam = { ...s.webcam, enabled: false };
  s.camera = { easing: 'smooth', transition: 0.8, motionBlur: false };
  s.watermark = false;
  return s;
}

export class DemoEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly compositor = new Compositor({ quality: 'preview' });
  /** Supersampling of the fake app (source canvas px per app px). */
  private ss = SS;
  private readonly src = makeCanvas(APP_W * SS, APP_H * SS);
  private readonly srcCtx: CanvasRenderingContext2D;
  private readonly base = makeCanvas(APP_W * SS, APP_H * SS);
  private readonly rows = makeCanvas(rowsSpriteSize(SS).w, rowsSpriteSize(SS).h);
  private readonly newRow = makeCanvas(newRowSpriteSize(SS).w, newRowSpriteSize(SS).h);
  private fade: HTMLCanvasElement | null = null;
  private fadeStart = -1;

  private copy: DemoCopy;
  private overlays: TextOverlay[] = [];
  private readonly active: ActiveOverlay[] = [];
  private presetIndex = 0;
  private settings: ProjectSettings;
  private layout: ReturnType<typeof computeLayout> | null = null;

  private t = 0;
  /** Time of the last drawn frame (rAF clock). */
  private last = 0;
  private raf = 0;
  private cssSize = { w: 0, h: 0, dpr: 1 };
  private lowPower = false;
  private costSum = 0;
  private costFrames = 0;
  /** First frames build caches (fonts, background, sprites): not measured. */
  private warmup = 12;
  private visible = true;
  private paused = false;
  private reduced = false;
  private disposed = false;
  private readonly onPresetChange?: (id: string) => void;
  private readonly onFrame?: (info: DemoFrameInfo) => void;
  private readonly info: DemoFrameInfo = { t: 0, zoom: 1, fps: FPS };

  /** Throws when Canvas2D is unavailable (caller hides the demo). */
  constructor(canvas: HTMLCanvasElement, copy: DemoCopy, opts: DemoEngineOptions = {}) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const srcCtx = this.src.getContext('2d', { alpha: false });
    if (!ctx || !srcCtx) throw new Error('Canvas 2D is not available');
    this.canvas = canvas;
    this.ctx = ctx;
    this.srcCtx = srcCtx;
    this.copy = copy;
    this.onPresetChange = opts.onPresetChange;
    this.onFrame = opts.onFrame;
    this.settings = demoSettings(FIRST_PRESET, copy.chromeTitle);
    this.rebuildContent();
    // The UI font may still be loading: redraw the cached text layers (and overlay sprites) once it is in.
    void Promise.all([preloadRenderFonts(), loadSceneFonts()]).then(() => {
      if (!this.disposed) {
        this.rebuildContent();
        this.renderNow();
      }
    });
  }

  /** CSS size of the canvas → backing store (device px, capped) + source sharpness + layout. */
  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssSize = { w: cssW, h: cssH, dpr };
    this.applySize();
  }

  /** Low-power mode is on (diagnostics / tests). */
  get lowPowerMode(): boolean {
    return this.lowPower;
  }

  private applySize(): void {
    const { w: cssW, h: cssH, dpr } = this.cssSize;
    const k = Math.min(this.lowPower ? LOW_DPR : MAX_DPR, Math.max(1, dpr || 1));
    const w = Math.max(16, Math.round(cssW * k));
    const h = Math.max(9, Math.round(cssH * k));
    if (w === this.canvas.width && h === this.canvas.height && this.layout) return;
    this.canvas.width = w;
    this.canvas.height = h;
    // Paint the app just sharp enough for the strongest zoom at this size (in 1/8 steps, so small
    // resizes don't repaint the cached layers).
    const content = computeLayout(this.settings, { w: APP_W, h: APP_H }, { w, h }).content.w;
    const ss = Math.min(SS, Math.max(MIN_SS, Math.ceil(((content * MAX_ZOOM) / APP_W) * 8) / 8));
    if (ss !== this.ss) {
      this.ss = ss;
      this.src.width = Math.round(APP_W * ss);
      this.src.height = Math.round(APP_H * ss);
      this.base.width = this.src.width;
      this.base.height = this.src.height;
      const rows = rowsSpriteSize(ss);
      const newRow = newRowSpriteSize(ss);
      this.rows.width = rows.w;
      this.rows.height = rows.h;
      this.newRow.width = newRow.w;
      this.newRow.height = newRow.h;
      this.rebuildContent();
    }
    this.layout = computeLayout(this.settings, { w: this.src.width, h: this.src.height }, { w, h });
    this.fade = null;
    this.fadeStart = -1;
    this.renderNow();
  }

  setCopy(copy: DemoCopy): void {
    this.copy = copy;
    this.settings = demoSettings(DEMO_PRESETS[this.presetIndex] ?? FIRST_PRESET, copy.chromeTitle);
    this.rebuildContent();
    this.renderNow();
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.sync();
  }

  setPaused(p: boolean): void {
    this.paused = p;
    this.sync();
  }

  setReducedMotion(r: boolean): void {
    this.reduced = r;
    this.sync();
    this.renderNow();
  }

  get presetId(): string {
    return DEMO_PRESETS[this.presetIndex] ?? FIRST_PRESET;
  }

  /** Frames per second the engine draws at right now. */
  get fps(): number {
    return this.lowPower ? LOW_FPS : FPS;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.compositor.dispose();
  }

  // -------------------------------------------------------------------------

  private rebuildContent(): void {
    const b = this.base.getContext('2d');
    const r = this.rows.getContext('2d');
    const n = this.newRow.getContext('2d');
    if (b) drawBase(b, this.copy.app);
    if (r) drawRowsSprite(r, this.copy.app);
    if (n) drawNewRowSprite(n, this.copy.app);
    // New overlay objects → the compositor builds fresh text sprites (its cache is keyed by identity).
    // Plain dark captions (the compositor's 'caption' style), the way most people annotate a demo.
    const callout = (start: number, end: number, text: string) => {
      const o = createOverlayAt(start, LOOP, text);
      o.start = start;
      o.end = end;
      o.style = 'caption';
      o.color = '#ffffff';
      o.background = '#18191b';
      o.position = { x: 0.5, y: 0.885 };
      o.size = 0.032;
      return o;
    };
    this.overlays = [callout(3.1, 6.1, this.copy.callouts[0]), callout(9.9, 11.4, this.copy.callouts[1])];
  }

  private running(): boolean {
    return this.visible && !this.paused && !this.reduced && !this.disposed;
  }

  private sync(): void {
    if (this.running()) {
      if (!this.raf) {
        this.last = performance.now();
        this.raf = requestAnimationFrame(this.tick);
      }
    } else if (this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    if (!this.running()) return;
    // Frame cap: skip display frames until the next 1/30 s (1/24 s in low-power mode) is due.
    const interval = 1000 / (this.lowPower ? LOW_FPS : FPS);
    if (now - this.last < interval - 2) {
      this.raf = requestAnimationFrame(this.tick);
      return;
    }
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    let t = this.t + dt;
    if (t >= LOOP) {
      t -= LOOP;
      this.snapshotForFade(now);
      this.presetIndex = (this.presetIndex + 1) % Math.max(1, DEMO_PRESETS.length);
      this.settings = demoSettings(this.presetId, this.copy.chromeTitle);
      this.onPresetChange?.(this.presetId);
    }
    this.t = t;
    const t0 = performance.now();
    this.draw(t, now, false);
    this.measure(performance.now() - t0);
    this.raf = requestAnimationFrame(this.tick);
  };

  /** Switch to low-power mode once when frames are consistently expensive to draw. */
  private measure(ms: number): void {
    if (this.lowPower) return;
    if (this.warmup > 0) {
      this.warmup--;
      return;
    }
    this.costSum += ms;
    if (++this.costFrames < COST_FRAMES) return;
    const avg = this.costSum / this.costFrames;
    this.costSum = 0;
    this.costFrames = 0;
    if (avg > SLOW_DRAW_MS) {
      this.lowPower = true;
      this.applySize();
    }
  }

  private snapshotForFade(now: number): void {
    const { width: w, height: h } = this.canvas;
    if (!this.fade || this.fade.width !== w || this.fade.height !== h) this.fade = makeCanvas(w, h);
    const f = this.fade.getContext('2d');
    if (!f) return;
    f.drawImage(this.canvas, 0, 0);
    this.fadeStart = now;
  }

  private renderNow(): void {
    if (this.disposed || !this.layout) return;
    if (this.reduced) this.draw(STATIC_T, performance.now(), true);
    else this.draw(this.t, performance.now(), false);
  }

  private draw(t: number, now: number, still: boolean): void {
    const layout = this.layout;
    if (!layout) return;
    drawFrame(this.srcCtx, t, this.copy.app, { base: this.base, rows: this.rows, newRow: this.newRow });
    const camera = still ? IDENTITY_CAMERA : cameraAt(ZOOMS, t, this.settings.camera);
    let overlays: ActiveOverlay[];
    if (still) {
      this.active.length = 0;
      this.active.push({ overlay: this.overlays[1], appear: 1 });
      overlays = this.active;
    } else {
      overlays = activeOverlaysInto(this.overlays, t, this.active);
    }
    this.compositor.render(
      this.ctx,
      this.settings,
      {
        screen: this.src,
        screenSize: { w: this.src.width, h: this.src.height },
      },
      { camera, overlays, time: t },
      layout,
    );
    if (this.onFrame) {
      this.info.t = t;
      this.info.zoom = camera.scale;
      this.info.fps = this.fps;
      this.onFrame(this.info);
    }
    if (this.fade && this.fadeStart >= 0 && !still) {
      const k = (now - this.fadeStart) / 1000 / FADE;
      if (k < 1) {
        this.ctx.globalAlpha = 1 - k * k * (3 - 2 * k);
        this.ctx.drawImage(this.fade, 0, 0);
        this.ctx.globalAlpha = 1;
      } else {
        this.fadeStart = -1;
      }
    }
  }
}
