/**
 * OWNER: agent "timeline" (Phase 1).
 * Default settings, background presets list ids, and project factories.
 */
import type {
  AspectRatio,
  AudioSettings,
  Background,
  CameraSettings,
  Clip,
  FrameStyle,
  GradientStop,
  MediaKind,
  MediaRef,
  Point,
  Project,
  ProjectKind,
  ProjectSettings,
  ProjectSummary,
  Rect,
  Seconds,
  WebcamCorner,
  WebcamShape,
  WebcamStyle,
  WindowChrome,
  ZoomEasing,
} from './types';
import { clamp, uid } from './ids';
import { getPreset } from './render/backgrounds';
import { getOutputDuration, normalizeClips, normalizeOverlays, normalizeZooms } from './timeline';

// ---------------------------------------------------------------------------
// Background
// ---------------------------------------------------------------------------

/** Id of the background preset used by new projects: the calm neutral "studio" backdrop. */
export const DEFAULT_BACKGROUND_PRESET_ID = 'studio';

/** Soft neutral grey (the studio tones as a plain gradient) used when the preset list is unavailable. */
export const FALLBACK_BACKGROUND: Background = {
  type: 'gradient',
  presetId: DEFAULT_BACKGROUND_PRESET_ID,
  angle: 180,
  stops: [
    { color: '#d9d9d6', pos: 0 },
    { color: '#c9cacc', pos: 1 },
  ],
};

/** A fresh (deep-copied) default background, so callers can never mutate the preset table. */
export function defaultBackground(): Background {
  let preset: Background | undefined;
  try {
    preset = getPreset(DEFAULT_BACKGROUND_PRESET_ID)?.background;
  } catch {
    preset = undefined; // presets module unavailable/broken → fall back silently
  }
  return cloneBackground(preset ?? FALLBACK_BACKGROUND);
}

function cloneBackground(bg: Background): Background {
  switch (bg.type) {
    case 'gradient':
      return { ...bg, stops: bg.stops.map((s) => ({ ...s })) };
    case 'mesh':
      return { ...bg, colors: bg.colors.slice() };
    default:
      return { ...bg };
  }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/**
 * Default look for new projects: calm studio backdrop, generous padding, a small radius and a soft
 * shadow — the recording is the subject, the frame stays quiet.
 */
export function defaultSettings(kind: 'video' | 'image'): ProjectSettings {
  const image = kind === 'image';
  return {
    aspect: 'auto',
    background: defaultBackground(),
    frame: {
      // Screenshots sit a little deeper in the frame with a softer, larger shadow: they are static,
      // so the extra breathing room reads as "presentation" rather than wasted space.
      padding: image ? 0.1 : 0.08,
      radius: image ? 0.014 : 0.012,
      shadow: image ? 0.4 : 0.35,
      borderWidth: 0,
      borderColor: 'rgba(255,255,255,0.18)',
      chrome: 'none',
    },
    crop: null,
    webcam: {
      enabled: true,
      shape: 'circle',
      size: 0.22,
      corner: 'bottom-right',
      customPosition: null,
      margin: 0.04,
      borderWidth: 0.004,
      borderColor: '#ffffff',
      shadow: 0.5,
      mirror: true,
      shrinkOnZoom: true,
      syncOffset: 0,
    },
    camera: { easing: 'smooth', transition: 0.8, motionBlur: false },
    audio: { volume: 1, muted: false, muteSpedUp: true },
    watermark: true,
  };
}

/**
 * Single clip covering the whole source. Empty when the duration is unknown/invalid (non-finite or
 * <= 0): a clip must satisfy sourceEnd > sourceStart, and normalizeClips() will add the full-source
 * clip once the real duration is known.
 */
export function defaultClips(duration: Seconds): Clip[] {
  if (!(typeof duration === 'number' && Number.isFinite(duration) && duration > 0)) return [];
  return [{ id: uid('c'), sourceStart: 0, sourceEnd: duration, speed: 1 }];
}

// ---------------------------------------------------------------------------
// Project factories
// ---------------------------------------------------------------------------

export interface CreateProjectInput {
  name?: string;
  screen: MediaRef;
  webcam?: MediaRef | null;
  thumbnail?: string;
}

/** Create a brand-new project (video or image determined by screen.kind). */
export function createProject(input: CreateProjectInput): Project {
  const kind: ProjectKind = input.screen.kind === 'image' ? 'image' : 'video';
  const now = Date.now();
  // Webcam recordings only exist for video projects (see Project.webcam).
  const webcam = kind === 'video' ? (input.webcam ?? null) : null;
  const settings = defaultSettings(kind);
  settings.webcam.enabled = !!webcam;
  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : defaultProjectName(kind, new Date(now));

  const project: Project = {
    id: uid('p'),
    version: 1,
    kind,
    name,
    createdAt: now,
    updatedAt: now,
    screen: input.screen,
    webcam,
    assets: [],
    clips: kind === 'video' ? defaultClips(input.screen.duration) : [],
    zooms: [],
    overlays: [],
    settings,
  };
  if (input.thumbnail) project.thumbnail = input.thumbnail;
  return project;
}

/** Localized "Recording"/"Screenshot" words for the languages Glint ships (falls back to English). */
const NAME_PREFIX: Record<string, { video: string; image: string }> = {
  en: { video: 'Recording', image: 'Screenshot' },
  ru: { video: 'Запись', image: 'Скриншот' },
};

const DATE_FORMAT: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

function dateFormatter(locale?: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(locale, DATE_FORMAT);
  } catch {
    return new Intl.DateTimeFormat('en-US', DATE_FORMAT); // invalid locale tag
  }
}

/** "Recording · Nov 29, 14:05" style default names (locale aware via Intl). */
export function defaultProjectName(kind: 'video' | 'image', date?: Date, locale?: string): string {
  const d = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
  const fmt = dateFormatter(locale);
  const lang = fmt.resolvedOptions().locale.split('-')[0].toLowerCase();
  const words = NAME_PREFIX[lang] ?? NAME_PREFIX.en;
  return `${kind === 'image' ? words.image : words.video} · ${fmt.format(d)}`;
}

/** Library listing entry for a project. */
export function projectSummary(p: Project): ProjectSummary {
  const summary: ProjectSummary = {
    id: p.id,
    name: p.name,
    kind: p.kind,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    duration: p.kind === 'video' ? getOutputDuration(p.clips) : 0,
    width: p.screen.width,
    height: p.screen.height,
  };
  if (p.thumbnail) summary.thumbnail = p.thumbnail;
  return summary;
}

// ---------------------------------------------------------------------------
// normalizeProject: repair/migrate projects loaded from storage
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const num = (v: unknown, fallback: number, min: number, max: number): number => (isNum(v) ? clamp(v, min, max) : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const str = (v: unknown, fallback: string): string => (typeof v === 'string' && v.trim() !== '' ? v : fallback);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const objOrEmpty = (v: unknown): Obj => (isObj(v) ? v : {});

const ASPECTS: readonly AspectRatio[] = ['auto', '16:9', '9:16', '1:1', '4:5', '4:3'];
const CHROMES: readonly WindowChrome[] = ['none', 'macos-light', 'macos-dark', 'browser-light', 'browser-dark'];
const SHAPES: readonly WebcamShape[] = ['circle', 'rounded', 'square'];
const CORNERS: readonly WebcamCorner[] = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];
const EASINGS: readonly ZoomEasing[] = ['smooth', 'snappy', 'cinematic', 'linear'];
const MEDIA_KINDS: readonly MediaKind[] = ['video', 'image'];

function sanitizeBackground(v: unknown, fallback: Background): Background {
  const bg = sanitizeBackgroundShape(v, fallback);
  // `presetId` is optional on gradient/mesh only; drop junk values carried over by the spread.
  if ('presetId' in bg && typeof bg.presetId !== 'string') delete bg.presetId;
  return bg;
}

function sanitizeBackgroundShape(v: unknown, fallback: Background): Background {
  if (!isObj(v)) return fallback;
  switch (v.type) {
    case 'gradient': {
      const stops: GradientStop[] = (Array.isArray(v.stops) ? v.stops : [])
        .filter((s): s is Obj => isObj(s) && typeof s.color === 'string' && s.color !== '')
        .map((s) => ({ ...s, color: s.color as string, pos: num(s.pos, 0, 0, 1) }))
        .sort((a, b) => a.pos - b.pos);
      if (stops.length < 2) return fallback;
      const angle = isNum(v.angle) ? ((v.angle % 360) + 360) % 360 : 135;
      return { ...v, type: 'gradient', angle, stops };
    }
    case 'mesh': {
      const colors = (Array.isArray(v.colors) ? v.colors : []).filter((c): c is string => typeof c === 'string' && c !== '');
      if (colors.length < 1) return fallback;
      return { ...v, type: 'mesh', colors };
    }
    case 'solid':
      return typeof v.color === 'string' && v.color ? { ...v, type: 'solid', color: v.color } : fallback;
    case 'image':
      if (typeof v.mediaId !== 'string' || !v.mediaId) return fallback;
      return { ...v, type: 'image', mediaId: v.mediaId, blur: isNum(v.blur) && v.blur > 0 ? v.blur : 0, dim: num(v.dim, 0, 0, 1) };
    case 'transparent':
      return { ...v, type: 'transparent' };
    default:
      return fallback;
  }
}

function sanitizeFrame(v: unknown, d: FrameStyle): FrameStyle {
  const f = objOrEmpty(v);
  const frame: FrameStyle = {
    ...d,
    ...f,
    padding: num(f.padding, d.padding, 0, 0.35),
    radius: num(f.radius, d.radius, 0, 0.08),
    shadow: num(f.shadow, d.shadow, 0, 1),
    borderWidth: num(f.borderWidth, d.borderWidth, 0, 0.05),
    borderColor: str(f.borderColor, d.borderColor),
    chrome: oneOf(f.chrome, CHROMES, d.chrome),
  };
  if (typeof frame.chromeTitle !== 'string') delete frame.chromeTitle;
  return frame;
}

function sanitizePointOrNull(v: unknown): Point | null {
  if (!isObj(v) || !isNum(v.x) || !isNum(v.y)) return null;
  return { x: clamp(v.x, 0, 1), y: clamp(v.y, 0, 1) };
}

function sanitizeWebcam(v: unknown, d: WebcamStyle): WebcamStyle {
  const w = objOrEmpty(v);
  return {
    ...d,
    ...w,
    enabled: bool(w.enabled, d.enabled),
    shape: oneOf(w.shape, SHAPES, d.shape),
    size: num(w.size, d.size, 0.1, 0.5),
    corner: oneOf(w.corner, CORNERS, d.corner),
    customPosition: sanitizePointOrNull(w.customPosition),
    margin: num(w.margin, d.margin, 0, 0.25),
    borderWidth: num(w.borderWidth, d.borderWidth, 0, 0.05),
    borderColor: str(w.borderColor, d.borderColor),
    shadow: num(w.shadow, d.shadow, 0, 1),
    mirror: bool(w.mirror, d.mirror),
    shrinkOnZoom: bool(w.shrinkOnZoom, d.shrinkOnZoom),
    syncOffset: num(w.syncOffset, d.syncOffset, -60, 60),
  };
}

function sanitizeCamera(v: unknown, d: CameraSettings): CameraSettings {
  const c = objOrEmpty(v);
  return {
    ...d,
    ...c,
    easing: oneOf(c.easing, EASINGS, d.easing),
    transition: num(c.transition, d.transition, 0.15, 2),
    motionBlur: bool(c.motionBlur, d.motionBlur),
  };
}

function sanitizeAudio(v: unknown, d: AudioSettings): AudioSettings {
  const a = objOrEmpty(v);
  return { ...d, ...a, volume: num(a.volume, d.volume, 0, 2), muted: bool(a.muted, d.muted), muteSpedUp: bool(a.muteSpedUp, d.muteSpedUp) };
}

/** Normalized crop rect inside [0,1]²; null when absent or degenerate (< 1% of either side). */
function sanitizeCrop(v: unknown): Rect | null {
  if (!isObj(v) || !isNum(v.x) || !isNum(v.y) || !isNum(v.w) || !isNum(v.h)) return null;
  const x = clamp(v.x, 0, 1);
  const y = clamp(v.y, 0, 1);
  const w = clamp(v.w, 0, 1 - x);
  const h = clamp(v.h, 0, 1 - y);
  return w < 0.01 || h < 0.01 ? null : { x, y, w, h };
}

function sanitizeSettings(v: unknown, kind: ProjectKind, hasWebcam: boolean): ProjectSettings {
  const d = defaultSettings(kind);
  // Old saves without webcam settings: show the bubble only if there is a webcam recording.
  d.webcam.enabled = hasWebcam;
  const s = objOrEmpty(v);
  return {
    ...d,
    ...s,
    aspect: oneOf(s.aspect, ASPECTS, d.aspect),
    background: sanitizeBackground(s.background, d.background),
    frame: sanitizeFrame(s.frame, d.frame),
    crop: sanitizeCrop(s.crop),
    webcam: sanitizeWebcam(s.webcam, d.webcam),
    camera: sanitizeCamera(s.camera, d.camera),
    audio: sanitizeAudio(s.audio, d.audio),
    watermark: bool(s.watermark, d.watermark),
  };
}

function sanitizeMedia(v: unknown, kindFallback: MediaKind): MediaRef | null {
  if (!isObj(v) || typeof v.id !== 'string' || v.id === '') return null;
  const ref: MediaRef = {
    ...v,
    id: v.id,
    kind: oneOf(v.kind, MEDIA_KINDS, kindFallback),
    mimeType: typeof v.mimeType === 'string' ? v.mimeType : '',
    width: num(v.width, 0, 0, Number.MAX_SAFE_INTEGER),
    height: num(v.height, 0, 0, Number.MAX_SAFE_INTEGER),
    duration: num(v.duration, 0, 0, Number.MAX_SAFE_INTEGER),
    hasAudio: bool(v.hasAudio, false),
    size: num(v.size, 0, 0, Number.MAX_SAFE_INTEGER),
  };
  if (!(isNum(ref.fps) && ref.fps > 0)) delete ref.fps;
  return ref;
}

/**
 * Migrate/repair a project loaded from storage (fill missing fields with defaults).
 * Never throws: missing/invalid settings are deep-filled from defaultSettings(kind), numeric ranges
 * are clamped, enums validated, clips/zooms/overlays normalized, arrays guaranteed. Unknown extra
 * fields (future optional fields) are preserved.
 */
export function normalizeProject(p: Project): Project {
  const raw: Obj = isObj(p) ? (p as unknown as Obj) : {};
  const rawScreen = objOrEmpty(raw.screen);
  const kind: ProjectKind = oneOf(raw.kind, ['video', 'image'] as const, oneOf(rawScreen.kind, MEDIA_KINDS, 'video'));

  const screen: MediaRef = sanitizeMedia(raw.screen, kind) ?? {
    id: '',
    kind,
    mimeType: '',
    width: 0,
    height: 0,
    duration: 0,
    hasAudio: false,
    size: 0,
  };
  const assets = (Array.isArray(raw.assets) ? raw.assets : [])
    .map((a) => sanitizeMedia(a, 'image'))
    .filter((a): a is MediaRef => a !== null);

  const now = Date.now();
  const createdAt = isNum(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : now;
  const updatedAt = isNum(raw.updatedAt) && raw.updatedAt > 0 ? raw.updatedAt : createdAt;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name : defaultProjectName(kind, new Date(createdAt));

  const clips = kind === 'video' ? normalizeClips(raw.clips as Clip[], screen.duration) : [];
  const zooms = normalizeZooms(raw.zooms as Project['zooms'], kind === 'video' ? screen.duration : 0);
  const overlays = normalizeOverlays(raw.overlays as Project['overlays'], kind === 'video' ? getOutputDuration(clips) : 0);

  const webcam = sanitizeMedia(raw.webcam, 'video');
  const project: Project = {
    ...(raw as Partial<Project>),
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid('p'),
    version: 1,
    kind,
    name,
    createdAt,
    updatedAt,
    screen,
    webcam,
    assets,
    clips,
    zooms,
    overlays,
    settings: sanitizeSettings(raw.settings, kind, webcam !== null),
  };
  if (typeof project.thumbnail !== 'string' || !project.thumbnail) delete project.thumbnail;
  if (typeof project.autoZoomDone !== 'boolean') delete project.autoZoomDone;
  return project;
}
