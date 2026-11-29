/**
 * Still image export: screenshot projects, or one frame of a video project at output time `atTime`.
 * Rendered by the same compositor at scale × the base size (content ~1:1 with the source pixels)
 * and encoded with canvas.convertToBlob / toBlob. PNG and WebP keep a transparent background.
 */
import type { Input } from 'mediabunny';
import { cameraAt, IDENTITY_CAMERA } from '../camera';
import { loadImageBitmap } from '../media/media';
import { Compositor, computeLayout, preloadRenderFonts } from '../render/compositor';
import { createCanvas, releaseCanvas, type Ctx2D, type Surface } from '../render/canvas';
import { activeOverlays, getOutputDuration, outputToSourceTime } from '../timeline';
import type { ActiveOverlay, CameraState, ExportResult, FrameImage, ImageExportFormat, ImageExportOptions, Project, ProjectMedia, Size } from '../types';
import { asExportError, ExportError } from './errors';
import { decodableVideoTrack, frameCanvasAt, openInput } from './frames';
import { fileNameFor } from './naming';
import { decodeBackgroundImage } from './session';
import { imageExportSize } from './sizing';
import { getOutputSize } from '../render/layout';

const MIME: Record<ImageExportFormat, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
const EXT_FOR_MIME: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

interface StillSources {
  screen: FrameImage | null;
  screenSize: Size;
  webcam: FrameImage | null;
  webcamSize: Size;
  camera: CameraState;
  overlays: ActiveOverlay[];
  time: number;
  /** Things to release once rendered. */
  release: Array<() => void>;
}

const sizeOf = (img: { width: number; height: number } | null | undefined, fallback: Size): Size =>
  img && img.width > 0 && img.height > 0 ? { w: img.width, h: img.height } : fallback;

/** Screenshot projects: the decoded image, identity camera, every overlay fully visible. */
async function imageProjectSources(project: Project, media: ProjectMedia): Promise<StillSources> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await loadImageBitmap(media.screen);
  } catch (e) {
    throw new ExportError('decode', undefined, { cause: e });
  }
  return {
    screen: bitmap,
    screenSize: sizeOf(bitmap, { w: project.screen.width, h: project.screen.height }),
    webcam: null,
    webcamSize: { w: 0, h: 0 },
    camera: IDENTITY_CAMERA,
    // Image projects have no timeline: overlays are always shown, fully (appear = 1).
    overlays: (project.overlays ?? []).map((overlay) => ({ overlay, appear: 1 })),
    time: 0,
    release: [() => bitmap.close()],
  };
}

/** Video projects: the frame (and webcam frame) at output time `atTime`, camera at rest. */
async function videoFrameSources(project: Project, media: ProjectMedia, atTime: number): Promise<StillSources> {
  const duration = getOutputDuration(project.clips);
  const t = Math.min(Math.max(Number.isFinite(atTime) ? atTime : 0, 0), Math.max(0, duration));
  const src = outputToSourceTime(project.clips, t);
  const sourceTime = Number.isFinite(src) ? src : 0;
  const inputs: Input[] = [];
  const release = [(): void => inputs.forEach((i) => i.dispose())];
  try {
    const screenInput = openInput(media.screen);
    inputs.push(screenInput);
    const screen = await frameCanvasAt(await decodableVideoTrack(screenInput), sourceTime);
    let webcam: HTMLCanvasElement | OffscreenCanvas | null = null;
    if (project.webcam && project.settings.webcam.enabled && media.webcam) {
      try {
        const webcamInput = openInput(media.webcam);
        inputs.push(webcamInput);
        const offset = Number.isFinite(project.settings.webcam.syncOffset) ? project.settings.webcam.syncOffset : 0;
        webcam = await frameCanvasAt(await decodableVideoTrack(webcamInput), Math.max(0, sourceTime + offset));
      } catch (e) {
        console.warn('[export] webcam frame unavailable for the still', e);
      }
    }
    const camera = cameraAt(project.zooms, sourceTime, project.settings.camera, project.clips);
    camera.velocity = 0; // a still has no motion blur
    return {
      screen,
      screenSize: sizeOf(screen, { w: project.screen.width, h: project.screen.height }),
      webcam,
      webcamSize: sizeOf(webcam, { w: project.webcam?.width ?? 0, h: project.webcam?.height ?? 0 }),
      camera,
      overlays: activeOverlays(project.overlays ?? [], t),
      time: t,
      release,
    };
  } catch (e) {
    release[0]();
    throw e;
  }
}

/** Encode a surface (OffscreenCanvas.convertToBlob, or HTMLCanvasElement.toBlob on old Safari). */
async function surfaceToBlob(c: Surface, type: string, quality: number | undefined): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type, quality });
  return new Promise<Blob>((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new ExportError('encode'))), type, quality);
  });
}

/**
 * Render the still described by `sources` into `ctx` (size×size). `opaque`: formats without alpha (JPEG) get
 * transparent backgrounds on white, as design tools do, instead of black.
 */
function paintStill(
  ctx: Ctx2D,
  compositor: Compositor,
  project: Project,
  sources: StillSources,
  background: ImageBitmap | null,
  size: Size,
  opaque: boolean,
): void {
  const settings = project.settings;
  const layout = computeLayout(settings, sources.screenSize, size);
  compositor.render(
    ctx,
    settings,
    {
      screen: sources.screen,
      screenSize: sources.screenSize,
      webcam: sources.webcam,
      webcamSize: sources.webcamSize,
      backgroundImage: background,
      backgroundImageSize: background ? { w: background.width, h: background.height } : undefined,
    },
    { camera: sources.camera, overlays: sources.overlays, time: sources.time },
    layout,
  );
  if (opaque && settings.background.type === 'transparent') {
    // Painted behind the render, because the compositor clears the canvas for transparent backgrounds.
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.w, size.h);
    ctx.restore();
  }
}

export async function encodeImage(project: Project, media: ProjectMedia, opts: ImageExportOptions, atTime?: number): Promise<ExportResult> {
  if (!media?.screen) throw new ExportError('empty');
  const format: ImageExportFormat = opts.format === 'jpeg' || opts.format === 'webp' ? opts.format : 'png';
  const quality = typeof opts.quality === 'number' && Number.isFinite(opts.quality) ? Math.min(1, Math.max(0, opts.quality)) : 0.92;
  await preloadRenderFonts();

  const sources = project.kind === 'image' ? await imageProjectSources(project, media) : await videoFrameSources(project, media, atTime ?? 0);
  const background = await decodeBackgroundImage(project, media);
  const size = imageExportSize(project.settings, sources.screenSize, opts.scale);
  const canvas = createCanvas(size.w, size.h);
  const compositor = new Compositor({ quality: 'export' });
  try {
    if (!canvas || canvas.width !== size.w || canvas.height !== size.h) throw new ExportError('too-large');
    const ctx = canvas.getContext('2d', { alpha: true }) as Ctx2D | null;
    if (!ctx) throw new ExportError('environment');
    paintStill(ctx, compositor, project, sources, background, size, format === 'jpeg');
    const blob = await surfaceToBlob(canvas, MIME[format], format === 'png' ? undefined : quality);
    // Browsers that can't encode the type (e.g. WebP on old Safari) silently return PNG: name it accordingly.
    const mimeType = blob.type || MIME[format];
    const ext = EXT_FOR_MIME[mimeType] ?? format;
    return { blob, mimeType, fileName: fileNameFor(project.name, ext), codecs: ext.toUpperCase() };
  } catch (e) {
    throw asExportError(e, 'encode');
  } finally {
    compositor.dispose();
    background?.close();
    for (const r of sources.release) r();
    releaseCanvas(canvas);
  }
}

/** Longest side of library thumbnails (px). Cards are ~320 CSS px wide: 480 stays sharp on 1.5× screens. */
export const THUMBNAIL_LONG_SIDE = 480;

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    r.readAsDataURL(blob);
  });

/**
 * Library thumbnail of the edited look (background, card, chrome, webcam, text): a small JPEG data URL of
 * the frame at output time `atTime` (screenshots: the image), with the camera at rest so the styling shows
 * rather than a zoomed-in detail. Rendered at 2× and downscaled once with high-quality smoothing so UI
 * text in the recording does not alias.
 */
export async function renderThumbnail(project: Project, media: ProjectMedia, atTime = 0, longSide = THUMBNAIL_LONG_SIDE): Promise<string> {
  if (!media?.screen) throw new ExportError('empty');
  await preloadRenderFonts();
  const sources = project.kind === 'image' ? await imageProjectSources(project, media) : await videoFrameSources(project, media, atTime);
  sources.camera = IDENTITY_CAMERA;
  const background = await decodeBackgroundImage(project, media);
  const compositor = new Compositor({ quality: 'export' });
  let canvas: Surface | null = null;
  let out: Surface | null = null;
  try {
    const probe = getOutputSize(project.settings, sources.screenSize, 1000);
    const ratio = probe.w / Math.max(1, probe.h);
    const long = Math.max(16, Math.round(longSide));
    // getOutputSize takes the SHORT side.
    const shortFor = (l: number) => Math.max(2, Math.round(ratio >= 1 ? l / ratio : l * ratio));
    const size = getOutputSize(project.settings, sources.screenSize, shortFor(long * 2));
    canvas = createCanvas(size.w, size.h);
    const ctx = canvas?.getContext('2d', { alpha: true }) as Ctx2D | null | undefined;
    if (!canvas || !ctx) throw new ExportError('environment');
    paintStill(ctx, compositor, project, sources, background, size, true);
    const scale = long / Math.max(size.w, size.h);
    const tw = Math.max(1, Math.round(size.w * scale));
    const th = Math.max(1, Math.round(size.h * scale));
    out = createCanvas(tw, th);
    const octx = out?.getContext('2d', { alpha: false }) as Ctx2D | null | undefined;
    if (!out || !octx) throw new ExportError('environment');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(canvas as CanvasImageSource, 0, 0, tw, th);
    if ('toDataURL' in out) return out.toDataURL('image/jpeg', 0.82);
    return await blobToDataUrl(await surfaceToBlob(out, 'image/jpeg', 0.82));
  } finally {
    compositor.dispose();
    background?.close();
    for (const r of sources.release) r();
    if (canvas) releaseCanvas(canvas);
    if (out) releaseCanvas(out);
  }
}
