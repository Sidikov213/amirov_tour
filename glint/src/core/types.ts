/**
 * Glint — core data contract.
 *
 * THIS FILE IS THE SHARED CONTRACT BETWEEN ALL MODULES. Do not change existing
 * fields or semantics. If a module needs extra data, add an OPTIONAL field and
 * document it here.
 *
 * Time conventions
 * ----------------
 * - "source time"  = seconds into the recorded/imported screen video file.
 * - "output time"  = seconds into the final edited video (after cuts + speed).
 * - Clips map output time <-> source time (see core/timeline.ts).
 * - Zoom segments are anchored to SOURCE time so they stick to the content when
 *   the user cuts or speeds things up.
 * - Text overlays are anchored to OUTPUT time (they are an editorial layer).
 *
 * Space conventions
 * -----------------
 * - "content space" = normalized [0..1]x[0..1] coordinates of the screen source
 *   AFTER crop is applied. (0,0) top-left, (1,1) bottom-right.
 * - "output space"  = pixels of the rendered output canvas.
 */

export type Seconds = number;

export interface Size {
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Axis-aligned rectangle. Units depend on context (normalized or pixels). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------

export type MediaKind = 'video' | 'image';

/** Reference to a binary blob stored in IndexedDB (see storage/db.ts). */
export interface MediaRef {
  /** Key of the blob in the media store. */
  id: string;
  kind: MediaKind;
  mimeType: string;
  /** Display width/height in pixels (rotation already applied). */
  width: number;
  height: number;
  /** Duration in seconds. 0 for images. */
  duration: Seconds;
  hasAudio: boolean;
  /** Average frame rate if known. */
  fps?: number;
  /** Byte size of the blob. */
  size: number;
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

/**
 * A kept piece of the source video. The output video is the concatenation of
 * all clips in array order. Clips never overlap in source time and are always
 * kept in increasing source order (we do not support re-ordering).
 */
export interface Clip {
  id: string;
  /** Inclusive start, in source seconds. */
  sourceStart: Seconds;
  /** Exclusive end, in source seconds. Always > sourceStart. */
  sourceEnd: Seconds;
  /** Playback speed multiplier. 1 = normal. Allowed range [0.25, 16]. */
  speed: number;
  /** When true the clip's audio is silenced in preview and export. */
  muted?: boolean;
}

/** A point of a focus path, used by "follow" zooms. */
export interface FocusKey {
  /** Source time. */
  t: Seconds;
  /** Content-space normalized coordinates. */
  x: number;
  y: number;
}

export type ZoomMode = 'fixed' | 'follow';

/**
 * A camera zoom-in on part of the screen. Anchored in SOURCE time.
 * The camera eases in at `start`, holds, and eases out at `end`.
 */
export interface ZoomSegment {
  id: string;
  start: Seconds;
  end: Seconds;
  /** Zoom factor. 1 = no zoom. Allowed range [1, 5]. */
  scale: number;
  /** Center of attention in content space (0..1). */
  focus: Point;
  /**
   * 'fixed'  → camera holds on `focus`.
   * 'follow' → camera pans smoothly along `track` (falls back to `focus`).
   */
  mode: ZoomMode;
  track?: FocusKey[];
  /** True when created by auto-zoom (UI shows a sparkle badge). */
  auto?: boolean;
}

export type OverlayStyle = 'pill' | 'caption' | 'title' | 'plain';

/** A text callout drawn on top of everything. Anchored in OUTPUT time. */
export interface TextOverlay {
  id: string;
  start: Seconds;
  end: Seconds;
  text: string;
  style: OverlayStyle;
  /** Center position in output space, normalized 0..1. */
  position: Point;
  /** Font size relative to output height (e.g. 0.05 = 5% of height). */
  size: number;
  color: string;
  /** Background color for 'pill' / 'caption' styles. */
  background: string;
}

// ---------------------------------------------------------------------------
// Look & feel
// ---------------------------------------------------------------------------

export type AspectRatio = 'auto' | '16:9' | '9:16' | '1:1' | '4:5' | '4:3';

export interface GradientStop {
  color: string;
  /** 0..1 */
  pos: number;
}

export type Background =
  | { type: 'gradient'; presetId?: string; angle: number; stops: GradientStop[] }
  /** Soft multi-blob "mesh" gradient. `colors[0]` is the base. */
  | { type: 'mesh'; presetId?: string; colors: string[] }
  | { type: 'solid'; color: string }
  /** User image (stored as a MediaRef in `Project.assets`). */
  | { type: 'image'; mediaId: string; blur: number; dim: number }
  /** Only meaningful for image export (PNG/WebP). Video export renders it as black. */
  | { type: 'transparent' };

export type WindowChrome = 'none' | 'macos-light' | 'macos-dark' | 'browser-light' | 'browser-dark';

export interface FrameStyle {
  /** Space around the screen card as a fraction of the output's shorter side. Range [0, 0.35]. */
  padding: number;
  /** Corner radius as a fraction of the output's shorter side. Range [0, 0.08]. */
  radius: number;
  /** Drop shadow intensity [0..1]. */
  shadow: number;
  /** Border width as a fraction of the output's shorter side. 0 = none. */
  borderWidth: number;
  borderColor: string;
  chrome: WindowChrome;
  /** Optional title text shown in browser chrome's address bar / mac title. */
  chromeTitle?: string;
}

export type WebcamShape = 'circle' | 'rounded' | 'square';
export type WebcamCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export interface WebcamStyle {
  /** Ignored when the project has no webcam media. */
  enabled: boolean;
  shape: WebcamShape;
  /** Diameter/side as a fraction of the output's shorter side. Range [0.1, 0.5]. */
  size: number;
  corner: WebcamCorner;
  /**
   * Custom center in output space (0..1). When set it overrides `corner`
   * (set by dragging the bubble in the preview).
   */
  customPosition?: Point | null;
  /** Distance from the edges as a fraction of the output's shorter side. */
  margin: number;
  borderWidth: number;
  borderColor: string;
  shadow: number;
  mirror: boolean;
  /** Shrink the bubble to 65% while the camera is zoomed in. */
  shrinkOnZoom: boolean;
  /** webcamTime = sourceTime + syncOffset. */
  syncOffset: Seconds;
}

export type ZoomEasing = 'smooth' | 'snappy' | 'cinematic' | 'linear';

export interface CameraSettings {
  easing: ZoomEasing;
  /** Duration of zoom-in / zoom-out transitions, seconds. Range [0.15, 2]. */
  transition: Seconds;
  /** Subtle motion blur while the camera moves (renderer may approximate). */
  motionBlur: boolean;
}

export interface AudioSettings {
  /** Linear gain applied to the source audio [0..2]. */
  volume: number;
  muted: boolean;
  /** Mute audio inside clips with speed != 1 (avoids chipmunk voices). */
  muteSpedUp: boolean;
}

export interface ProjectSettings {
  aspect: AspectRatio;
  background: Background;
  frame: FrameStyle;
  /** Crop of the screen source in normalized source coordinates. null = full frame. */
  crop: Rect | null;
  webcam: WebcamStyle;
  camera: CameraSettings;
  audio: AudioSettings;
  /** "Made with Glint" badge in the corner. Free to turn off. */
  watermark: boolean;
}

// ---------------------------------------------------------------------------
// Project
// ---------------------------------------------------------------------------

export type ProjectKind = 'video' | 'image';

export interface Project {
  id: string;
  /** Schema version for future migrations. */
  version: 1;
  kind: ProjectKind;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Main media: the screen recording (video) or screenshot (image). */
  screen: MediaRef;
  /** Separate webcam recording, if any (video projects only). */
  webcam: MediaRef | null;
  /** Extra assets such as background images, keyed by MediaRef.id. */
  assets: MediaRef[];
  /** Video projects: at least one clip. Image projects: empty. */
  clips: Clip[];
  zooms: ZoomSegment[];
  overlays: TextOverlay[];
  settings: ProjectSettings;
  /** Small JPEG data URL used in the library. */
  thumbnail?: string;
  /** Whether auto-zoom analysis already ran (so we don't re-run on open). */
  autoZoomDone?: boolean;
}

/** Lightweight listing entry for the project library. */
export interface ProjectSummary {
  id: string;
  name: string;
  kind: ProjectKind;
  createdAt: number;
  updatedAt: number;
  /** Output duration in seconds (0 for images). */
  duration: Seconds;
  width: number;
  height: number;
  thumbnail?: string;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/** Camera state at an instant. */
export interface CameraState {
  /** Zoom factor >= 1. */
  scale: number;
  /** Center of the viewport in content space (0..1), already clamped so the viewport stays inside the content. */
  center: Point;
  /** 0..1 — how "in motion" the camera is right now (used for motion blur / webcam shrink). */
  velocity: number;
  /** 0..1 — 0 when fully zoomed out, 1 when at the active segment's full zoom (used to shrink webcam). */
  zoomAmount: number;
}

/** An overlay that is visible at the current instant with its animation progress. */
export interface ActiveOverlay {
  overlay: TextOverlay;
  /** 0..1 fade/slide-in amount (1 = fully visible). */
  appear: number;
}

/** Anything drawable with ctx.drawImage. */
export type FrameImage = CanvasImageSource;

export interface RenderSources {
  /** Current screen frame (video element, canvas, ImageBitmap, VideoFrame...). null = draw placeholder. */
  screen: FrameImage | null;
  /** Intrinsic pixel size of `screen` (full frame, before crop). */
  screenSize: Size;
  webcam?: FrameImage | null;
  webcamSize?: Size;
  /** Decoded background image when settings.background.type === 'image'. */
  backgroundImage?: FrameImage | null;
  backgroundImageSize?: Size;
}

export interface RenderState {
  camera: CameraState;
  overlays: ActiveOverlay[];
  /** Output time; used only for subtle time-based effects. */
  time: Seconds;
}

/** Where things land on the output canvas (pixels). */
export interface Layout {
  output: Size;
  /** The screen card rectangle (includes window chrome bar if any). */
  card: Rect;
  /** The area inside the card where the video content is drawn. */
  content: Rect;
  /** Height of the chrome bar in pixels (0 when chrome = 'none'). */
  chromeHeight: number;
  /** Card corner radius in pixels. */
  radius: number;
  /** Pixel size of the cropped source region (source pixels). */
  sourceCrop: Rect;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export type ExportFormat = 'mp4' | 'webm' | 'gif';
export type ExportResolution = '720p' | '1080p' | '1440p' | '2160p';
export type ExportQuality = 'low' | 'medium' | 'high' | 'very-high';
export type ImageExportFormat = 'png' | 'jpeg' | 'webp';

export interface ExportOptions {
  format: ExportFormat;
  /** Target size of the output's SHORTER side: 720/1080/1440/2160. GIF uses gifWidth instead. */
  resolution: ExportResolution;
  fps: 24 | 30 | 60;
  quality: ExportQuality;
  /** GIF only: output width in px (height follows aspect). */
  gifWidth?: number;
  /** GIF only: frames per second (default 15). */
  gifFps?: number;
}

export interface ImageExportOptions {
  format: ImageExportFormat;
  /** Multiplier of the base output size (base = source size or aspect-fitted). */
  scale: 1 | 2 | 3;
  /** JPEG/WebP quality 0..1. */
  quality?: number;
}

export type ExportStage = 'preparing' | 'rendering' | 'audio' | 'finalizing' | 'done';

export interface ExportProgress {
  stage: ExportStage;
  /** Overall progress 0..1. */
  progress: number;
  /** Frames rendered so far / total. */
  frame?: number;
  totalFrames?: number;
  /** Rendering speed in frames per second. */
  fps?: number;
  /** Estimated seconds remaining. */
  eta?: number;
}

export interface ExportResult {
  blob: Blob;
  mimeType: string;
  fileName: string;
  /** Human readable codec summary, e.g. "H.264 + AAC". */
  codecs: string;
}

/** Binary inputs needed for rendering/exporting a project. */
export interface ProjectMedia {
  screen: Blob;
  webcam?: Blob | null;
  /** Background image blobs keyed by MediaRef.id. */
  assets?: Record<string, Blob>;
}

// ---------------------------------------------------------------------------
// Motion analysis (auto-zoom)
// ---------------------------------------------------------------------------

/** Per-sample activity measured by frame differencing. */
export interface ActivitySample {
  /** Source time of the sample. */
  t: Seconds;
  /** Fraction of pixels that changed vs. the previous sample [0..1]. */
  changed: number;
  /** Bounding box of changed pixels in content space (normalized), null if nothing changed. */
  bbox: Rect | null;
  /** Weighted centroid of change in content space, null if nothing changed. */
  centroid: Point | null;
}

export interface AutoZoomOptions {
  /** Default zoom factor for detected segments. */
  scale?: number;
  /** Minimum segment duration in seconds (default 1.2). */
  minDuration?: Seconds;
  /** Max number of segments per minute of video (default 6). */
  maxPerMinute?: number;
  /** Sensitivity 0..1 (default 0.5). Higher = more zooms. */
  sensitivity?: number;
}
