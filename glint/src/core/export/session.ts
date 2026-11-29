/**
 * RenderSession: everything needed to render output frame i of a video project offline, shared by
 * the MP4/WebM and GIF exporters. Frame i is at output time t = i / fps; its source time comes from
 * core/timeline, the camera from core/camera and the pixels from core/render — exactly what the
 * preview uses, so what you see is what you export.
 */
import type { Input, InputVideoTrack } from 'mediabunny';
import { cameraAt } from '../camera';
import { loadImageBitmap } from '../media/media';
import { Compositor, computeLayout } from '../render/compositor';
import { createCanvas, releaseCanvas, type Ctx2D, type Surface } from '../render/canvas';
import { activeOverlaysInto, clampSpeed, clipIndexAtOutput, getOutputDuration, outputToSourceTime } from '../timeline';
import type { ActiveOverlay, Layout, Project, ProjectMedia, RenderSources, RenderState, Size } from '../types';
import { ExportError, throwIfCanceled } from './errors';
import { decodableVideoTrack, openInput, VideoFrameStream } from './frames';
import { frameCount } from './sizing';

export interface RenderSessionOptions {
  project: Project;
  media: ProjectMedia;
  /** Output pixel size (even). */
  size: Size;
  fps: number;
  signal?: AbortSignal;
}

/** Background image of the project, decoded once (null when not used / missing / undecodable). */
export async function decodeBackgroundImage(project: Project, media: ProjectMedia): Promise<ImageBitmap | null> {
  const bg = project.settings.background;
  if (bg.type !== 'image') return null;
  const blob = media.assets?.[bg.mediaId];
  if (!blob) return null;
  try {
    return await loadImageBitmap(blob);
  } catch (e) {
    console.warn('[export] background image could not be decoded; using the fallback background', e);
    return null;
  }
}

export class RenderSession {
  readonly canvas: Surface;
  readonly ctx: Ctx2D;
  readonly size: Size;
  readonly fps: number;
  readonly totalFrames: number;
  readonly duration: number;
  /** The screen recording's Input (reused by the audio exporter). */
  readonly screenInput: Input;

  private readonly project: Project;
  private readonly sourceTimes: Float64Array;
  private readonly speeds: Float32Array;
  private readonly compositor = new Compositor({ quality: 'export' });
  private readonly overlayScratch: ActiveOverlay[] = [];
  private readonly sources: RenderSources;
  private readonly state: RenderState;
  private readonly transparent: boolean;
  private screen: VideoFrameStream | null = null;
  private webcam: VideoFrameStream | null = null;
  private webcamInput: Input | null = null;
  private backgroundImage: ImageBitmap | null = null;
  private layout: Layout | null = null;
  private layoutW = 0;
  private layoutH = 0;
  private disposed = false;

  private constructor(o: RenderSessionOptions, canvas: Surface, ctx: Ctx2D, screenInput: Input) {
    this.project = o.project;
    this.size = { w: o.size.w, h: o.size.h };
    this.fps = o.fps;
    this.canvas = canvas;
    this.ctx = ctx;
    this.screenInput = screenInput;
    this.duration = getOutputDuration(o.project.clips);
    this.totalFrames = frameCount(this.duration, o.fps);
    this.transparent = o.project.settings.background.type === 'transparent';

    // Source time + clip speed of every output frame (non-decreasing source times: see frames.ts).
    const n = this.totalFrames;
    this.sourceTimes = new Float64Array(n);
    this.speeds = new Float32Array(n);
    const clips = o.project.clips;
    for (let i = 0; i < n; i++) {
      const t = i / o.fps;
      this.sourceTimes[i] = outputToSourceTime(clips, t);
      this.speeds[i] = clampSpeed(clips[clipIndexAtOutput(clips, t)]?.speed ?? 1);
    }

    const screen = o.project.screen;
    this.sources = {
      screen: null,
      screenSize: { w: screen.width, h: screen.height },
      webcam: null,
      webcamSize: { w: o.project.webcam?.width ?? 0, h: o.project.webcam?.height ?? 0 },
      backgroundImage: null,
      backgroundImageSize: { w: 0, h: 0 },
    };
    this.state = { camera: { scale: 1, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 0 }, overlays: this.overlayScratch, time: 0 };
  }

  static async open(o: RenderSessionOptions): Promise<RenderSession> {
    if (o.project.kind !== 'video' || !o.project.clips?.length || !(getOutputDuration(o.project.clips) > 0)) {
      throw new ExportError('empty');
    }
    if (!o.media?.screen) throw new ExportError('empty');
    const canvas = createCanvas(o.size.w, o.size.h);
    // alpha:false lets the browser skip blending/premultiplication; video has no alpha anyway.
    const ctx = canvas ? (canvas.getContext('2d', { alpha: false }) as Ctx2D | null) : null;
    if (!canvas || !ctx) throw new ExportError('environment');

    const session = new RenderSession(o, canvas, ctx, openInput(o.media.screen));
    try {
      await session.init(o);
      return session;
    } catch (e) {
      session.dispose();
      throw e;
    }
  }

  private async init(o: RenderSessionOptions): Promise<void> {
    const track = await decodableVideoTrack(this.screenInput);
    throwIfCanceled(o.signal);
    this.screen = await VideoFrameStream.open(track, this.sourceTimes);

    const p = o.project;
    if (p.webcam && p.settings.webcam.enabled && o.media.webcam) {
      this.webcam = await this.openWebcam(o.media.webcam, p.settings.webcam.syncOffset);
    }
    throwIfCanceled(o.signal);
    this.backgroundImage = await decodeBackgroundImage(p, o.media);
    if (this.backgroundImage) {
      this.sources.backgroundImage = this.backgroundImage;
      this.sources.backgroundImageSize = { w: this.backgroundImage.width, h: this.backgroundImage.height };
    }
  }

  /** Webcam is an optional layer: if it can't be decoded the export continues without the bubble. */
  private async openWebcam(blob: Blob, syncOffset: number): Promise<VideoFrameStream | null> {
    const offset = Number.isFinite(syncOffset) ? syncOffset : 0;
    const times = new Float64Array(this.totalFrames);
    for (let i = 0; i < times.length; i++) times[i] = Math.max(0, this.sourceTimes[i] + offset);
    try {
      this.webcamInput = openInput(blob);
      const track: InputVideoTrack = await decodableVideoTrack(this.webcamInput);
      return await VideoFrameStream.open(track, times);
    } catch (e) {
      console.warn('[export] webcam recording could not be decoded; exporting without the webcam bubble', e);
      this.webcamInput?.dispose();
      this.webcamInput = null;
      return null;
    }
  }

  /** Decode the sources for frame `i` and draw it onto `canvas`. Frames must be rendered in order. */
  async renderFrame(i: number): Promise<void> {
    const screen = this.screen;
    if (!screen || this.disposed) return;
    if (this.webcam) await Promise.all([screen.next(), this.webcam.next()]);
    else await screen.next();
    if (this.disposed) return;
    this.draw(i);
  }

  private draw(i: number): void {
    const p = this.project;
    const settings = p.settings;
    const t = i / this.fps;
    const cam = cameraAt(p.zooms, this.sourceTimes[i], settings.camera, p.clips);
    // CameraState.velocity is per SOURCE second; on screen a 2x clip moves twice as fast.
    cam.velocity = Math.min(1, cam.velocity * this.speeds[i]);
    this.state.camera = cam;
    this.state.time = t;
    activeOverlaysInto(p.overlays, t, this.overlayScratch);

    const screen = this.screen!;
    const src = this.sources;
    if (screen.hasFrame) {
      src.screenSize.w = screen.size.w;
      src.screenSize.h = screen.size.h;
    }
    const layout = this.layoutFor(src.screenSize);
    if (this.webcam?.hasFrame) {
      src.webcamSize!.w = this.webcam.size.w;
      src.webcamSize!.h = this.webcam.size.h;
    }

    const ctx = this.ctx;
    if (this.transparent) {
      // Video has no alpha: 'transparent' renders on black.
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, this.size.w, this.size.h);
    }
    // image() must be taken right before drawing (VideoFrames are only valid synchronously).
    src.screen = screen.image();
    src.webcam = this.webcam ? this.webcam.image() : null;
    this.compositor.render(ctx, settings, src, this.state, layout);
    src.screen = null;
    src.webcam = null;
  }

  private layoutFor(screenSize: Size): Layout {
    if (!this.layout || this.layoutW !== screenSize.w || this.layoutH !== screenSize.h) {
      this.layout = computeLayout(this.project.settings, screenSize, this.size);
      this.layoutW = screenSize.w;
      this.layoutH = screenSize.h;
    }
    return this.layout;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.screen?.dispose();
    this.webcam?.dispose();
    this.screen = this.webcam = null;
    this.compositor.dispose();
    this.backgroundImage?.close();
    this.backgroundImage = null;
    try {
      this.webcamInput?.dispose();
      this.screenInput.dispose();
    } catch {
      /* already disposed */
    }
    releaseCanvas(this.canvas);
  }
}
