/**
 * Curated background presets: calm, low-saturation studio backdrops (soft tonal gradients, quiet
 * "light pool" meshes and solids). No neon, no multi-hue meshes: the recording is the subject, the
 * backdrop only frames it.
 *
 * Mesh backgrounds are soft colour blobs on a base colour. Blob geometry is a pure function of the
 * preset id (or of the colours for custom meshes), so the canvas renderer (bgPaint.ts) and the CSS
 * swatch (backgroundToCss) draw the very same picture, and every render is deterministic.
 * This module is DOM-free so the UI can import it cheaply.
 */
import type { Background, GradientStop } from '../types';
import { hashString, mulberry32 } from './canvas';
import { parseColor, type RGBA } from './color';

export interface BackgroundPreset {
  id: string;
  /** English display name (UI translates by id: 'inspector.bg.preset.<id>'). */
  name: string;
  background: Background;
}

const g = (id: string, angle: number, colors: Array<[string, number]>): Background => ({
  type: 'gradient',
  presetId: id,
  angle,
  stops: colors.map(([color, pos]) => ({ color, pos })),
});
const m = (id: string, colors: string[]): Background => ({ type: 'mesh', presetId: id, colors });
/**
 * Solid preset. Stored as a two-stop gradient of one colour so it keeps its `presetId` (the
 * 'solid' Background has none) and the picker can show it as selected. Painted without grain.
 */
const s = (id: string, color: string): Background => g(id, 180, [[color, 0], [color, 1]]);

/** Diagonal tonal gradient (lighter top-left → darker bottom-right), the house angle. */
const TONAL = 165;

/**
 * Ordered for the picker: light neutrals → warm/cool tints → mid tones → deep tones.
 * Mesh: colors[0] is the base, the rest are blobs (drawn in order, later on top).
 */
export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  // Default: a photo-studio sweep — a soft pool of light at the top falling off to cool grey.
  { id: 'studio', name: 'Studio', background: m('studio', ['#c8c9cb', '#dcdcd9', '#d3d3d1']) },
  { id: 'paper', name: 'Paper', background: s('paper', '#f1efea') },
  { id: 'sand-light', name: 'Light sand', background: s('sand-light', '#f3ece1') },
  { id: 'white', name: 'White', background: s('white', '#ffffff') },
  { id: 'mist', name: 'Mist', background: m('mist', ['#d2d8de', '#e4e8ec', '#c4ccd5']) },
  { id: 'fog', name: 'Fog', background: g('fog', TONAL, [['#dce3ea', 0], ['#c7d0da', 1]]) },
  { id: 'sage', name: 'Sage', background: g('sage', TONAL, [['#d5ddd1', 0], ['#b9c6b4', 1]]) },
  { id: 'linen', name: 'Linen', background: m('linen', ['#e2d9cc', '#eee8df', '#d4c7b6']) },
  { id: 'dune', name: 'Dune', background: g('dune', TONAL, [['#e8dccb', 0], ['#d6c4aa', 1]]) },
  { id: 'clay', name: 'Clay', background: g('clay', TONAL, [['#d9b8a6', 0], ['#c49a86', 1]]) },
  { id: 'stone', name: 'Stone', background: g('stone', TONAL, [['#bdb8b0', 0], ['#a39e95', 1]]) },
  { id: 'dusk-muted', name: 'Dusk', background: g('dusk-muted', TONAL, [['#6e6a80', 0], ['#4a4659', 1]]) },
  { id: 'slate', name: 'Slate', background: g('slate', TONAL, [['#4a5563', 0], ['#2e3640', 1]]) },
  { id: 'ocean-deep', name: 'Deep ocean', background: g('ocean-deep', TONAL, [['#2a3f55', 0], ['#17222f', 1]]) },
  { id: 'forest-deep', name: 'Deep forest', background: g('forest-deep', TONAL, [['#2f3e35', 0], ['#1d2621', 1]]) },
  // The dark twin of `studio`: the same light pool on near-black.
  { id: 'ink', name: 'Ink', background: m('ink', ['#111317', '#22252c', '#191b21']) },
  { id: 'charcoal', name: 'Charcoal', background: s('charcoal', '#2a2a2d') },
  { id: 'black', name: 'Black', background: s('black', '#0e0e10') },
];

const PRESET_INDEX = new Map(BACKGROUND_PRESETS.map((p) => [p.id, p]));

/** Preset by id. */
export function getPreset(id: string): BackgroundPreset | undefined {
  return PRESET_INDEX.get(id) ?? BACKGROUND_PRESETS.find((p) => p.id === id);
}

/** True for a gradient whose stops are all the same colour (solid presets): painted without grain. */
export function isFlatGradient(stops: readonly GradientStop[]): boolean {
  if (!Array.isArray(stops) || stops.length === 0) return false;
  const first = String(stops[0]?.color ?? '').trim().toLowerCase();
  return first !== '' && stops.every((st) => String(st?.color ?? '').trim().toLowerCase() === first);
}

// ---------------------------------------------------------------------------
// Mesh geometry (shared by canvas + CSS)
// ---------------------------------------------------------------------------

/** One soft blob: an ellipse centred at (x, y) with radii (rx·W, ry·H), all normalized to the canvas. */
export interface MeshBlob {
  x: number;
  y: number;
  rx: number;
  ry: number;
  color: RGBA;
  opacity: number;
}

/**
 * Radial falloff of a blob, alpha(t) = (1 - t²)², t = distance / radius. Smooth at the centre AND
 * at the rim (zero slope at t = 1), so overlapping blobs blend without visible edges — close to a
 * Gaussian but reaching exactly 0 at the radius (CSS gradients have to end somewhere).
 */
export const MESH_FALLOFF: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [0.25, 0.8789],
  [0.5, 0.5625],
  [0.75, 0.1914],
  [1, 0],
];

interface BlobGeom {
  x: number;
  y: number;
  rx: number;
  ry: number;
  opacity: number;
}

/**
 * Hand-tuned layouts for the mesh presets (index = blob index). They are all single-hue tonal
 * blends, so nothing can turn muddy; the shapes imitate real light: a wide pool from above
 * ("sweep") or a soft diagonal fall-off ("tonal"). Values are normalized: x/y centre, rx relative
 * to the width, ry to the height. Custom meshes use the procedural layout.
 */
type Geom = [x: number, y: number, rx: number, ry: number, opacity: number];
/** Light pool above the frame + a faint lift in the middle (studio backdrop). */
const SWEEP: Geom[] = [
  [0.5, 0.04, 1.0, 1.12, 1],
  [0.5, 0.62, 0.62, 0.5, 0.45],
];
/** Light from the top-left corner, shade pooling bottom-right. */
const TONAL_MESH: Geom[] = [
  [0.08, 0.02, 1.0, 1.1, 1],
  [0.96, 1.04, 0.95, 1.05, 0.8],
];
/**
 * Layouts of the retired v1 mesh presets. Saved projects keep their inline colours and presetId,
 * so these keep them rendering exactly as they were authored (the presets are no longer offered).
 */
const LEGACY_CORNERS: Geom[] = [
  [0.1, 0.12, 0.62, 0.72, 0.95],
  [0.92, 0.1, 0.6, 0.72, 0.9],
  [0.9, 0.95, 0.62, 0.74, 0.9],
  [0.08, 0.92, 0.58, 0.7, 0.9],
];
const LEGACY_RAW: Record<string, Geom[]> = {
  glint: [[0.08, 0.12, 0.62, 0.78, 0.95], [0.95, 0.2, 0.6, 0.8, 0.9], [0.82, 1.02, 0.66, 0.85, 0.85], [0.18, 0.95, 0.55, 0.7, 0.9], [0.5, 0.5, 0.36, 0.46, 0.35]],
  aurora: [[0.14, 0.22, 0.58, 0.66, 0.9], [0.88, 0.12, 0.6, 0.72, 0.85], [0.84, 0.98, 0.62, 0.66, 0.8], [0.38, 0.02, 0.46, 0.42, 0.75]],
  midnight: [[0.12, 0.1, 0.62, 0.7, 0.85], [0.95, 0.55, 0.55, 0.85, 0.8], [0.1, 1.0, 0.55, 0.6, 0.55], [0.5, 0.55, 0.4, 0.45, 0.6]],
  dusk: [[0.12, 0.08, 0.66, 0.74, 0.9], [0.72, 0.5, 0.58, 0.66, 0.85], [0.98, 1.02, 0.52, 0.6, 0.95], [0.02, 0.95, 0.5, 0.62, 0.85]],
  neon: [[0.92, 0.06, 0.58, 0.68, 0.9], [0.08, 0.15, 0.6, 0.7, 0.9], [0.12, 1.0, 0.55, 0.62, 0.85], [0.82, 0.98, 0.55, 0.64, 0.8]],
  candy: LEGACY_CORNERS,
  lavender: LEGACY_CORNERS,
  mint: LEGACY_CORNERS,
  sky: [[0.1, 0.1, 0.65, 0.75, 0.95], [0.9, 0.12, 0.6, 0.72, 0.85], [0.85, 0.95, 0.65, 0.75, 0.9], [0.12, 0.95, 0.5, 0.6, 0.8]],
  rose: LEGACY_CORNERS,
  berry: [[0.1, 0.1, 0.6, 0.7, 0.85], [0.9, 0.18, 0.62, 0.74, 0.9], [0.2, 0.98, 0.6, 0.7, 0.85], [0.88, 0.98, 0.55, 0.62, 0.8]],
  citrus: [[0.08, 0.1, 0.62, 0.72, 0.95], [0.92, 0.1, 0.6, 0.72, 0.9], [0.9, 0.96, 0.6, 0.7, 0.85], [0.12, 0.95, 0.56, 0.66, 0.9]],
};
const CURATED_RAW: Record<string, Geom[]> = {
  ...LEGACY_RAW,
  studio: SWEEP,
  ink: SWEEP,
  mist: TONAL_MESH,
  linen: TONAL_MESH,
};
const CURATED: Record<string, BlobGeom[]> = Object.fromEntries(
  Object.entries(CURATED_RAW).map(([id, list]) => [id, list.map(([x, y, rx, ry, opacity]) => ({ x, y, rx, ry, opacity }))]),
);

/**
 * Procedural layout: blobs evenly spread around an ellipse (with seeded jitter) so they always
 * frame the canvas instead of clumping, plus a softer focal blob near the centre when there are
 * 4+ blobs. Big radii (55–80 % of the canvas) keep the result dreamy rather than spotty.
 */
function proceduralLayout(seed: string, n: number): BlobGeom[] {
  const rnd = mulberry32(hashString(seed));
  const ring = n >= 4 ? n - 1 : n;
  const phi0 = rnd() * Math.PI * 2;
  const out: BlobGeom[] = [];
  for (let i = 0; i < ring; i++) {
    const angle = phi0 + (i * Math.PI * 2) / ring + (rnd() - 0.5) * (Math.PI / ring) * 0.7;
    const dist = 0.4 + rnd() * 0.16;
    const rx = 0.55 + rnd() * 0.25;
    out.push({
      x: 0.5 + Math.cos(angle) * dist,
      y: 0.5 + Math.sin(angle) * dist,
      rx,
      ry: rx * (0.9 + rnd() * 0.35),
      opacity: 0.92,
    });
  }
  if (n >= 4) {
    const rx = 0.36 + rnd() * 0.12;
    out.push({ x: 0.5 + (rnd() - 0.5) * 0.3, y: 0.5 + (rnd() - 0.5) * 0.3, rx, ry: rx * (0.95 + rnd() * 0.25), opacity: 0.6 });
  }
  return out;
}

const blobCache = new Map<string, MeshBlob[]>();

/** Blobs of a mesh background (memoised; do not mutate the result). Unparsable colours are skipped. */
export function meshBlobs(bg: { presetId?: string; colors: string[] }): MeshBlob[] {
  const colors = Array.isArray(bg.colors) ? bg.colors : [];
  const key = `${bg.presetId ?? ''}|${colors.join(',')}`;
  const hit = blobCache.get(key);
  if (hit) return hit;
  const n = Math.max(0, colors.length - 1);
  const curated = bg.presetId ? CURATED[bg.presetId] : undefined;
  const geoms = curated && curated.length >= n ? curated : proceduralLayout(bg.presetId || colors.join(','), n);
  const blobs: MeshBlob[] = [];
  for (let i = 0; i < n; i++) {
    const color = parseColor(colors[i + 1]);
    if (!color) continue;
    blobs.push({ ...geoms[i], color });
  }
  if (blobCache.size > 256) blobCache.clear();
  blobCache.set(key, blobs);
  return blobs;
}

// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------

const pct = (v: number): string => `${Math.round(v * 10000) / 100}%`;
const cssRgba = (c: RGBA, a: number): string =>
  `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${Math.round(Math.max(0, Math.min(1, c.a * a)) * 1000) / 1000})`;

function gradientCss(angle: number, stops: GradientStop[]): string {
  const list = stops
    .filter((s) => typeof s.color === 'string' && s.color)
    .slice()
    .sort((a, b) => a.pos - b.pos)
    .map((s) => `${s.color} ${pct(Math.max(0, Math.min(1, Number.isFinite(s.pos) ? s.pos : 0)))}`);
  if (list.length === 0) return '#888';
  if (list.length === 1) list.push(list[0]);
  return `linear-gradient(${Number.isFinite(angle) ? angle : 135}deg, ${list.join(', ')})`;
}

function meshCss(bg: { presetId?: string; colors: string[] }): string {
  const base = bg.colors?.[0] ?? '#888';
  const layers: string[] = [];
  const blobs = meshBlobs(bg);
  // CSS paints the FIRST layer on top, the canvas paints later blobs on top → reverse.
  for (let i = blobs.length - 1; i >= 0; i--) {
    const b = blobs[i];
    const stops = MESH_FALLOFF.map(([t, a]) => `${cssRgba(b.color, a * b.opacity)} ${pct(t)}`).join(', ');
    layers.push(`radial-gradient(ellipse ${pct(b.rx)} ${pct(b.ry)} at ${pct(b.x)} ${pct(b.y)}, ${stops})`);
  }
  layers.push(base);
  return layers.join(', ');
}

/** Neutral stand-in for image backgrounds (the UI shows the actual thumbnail itself). */
const IMAGE_SWATCH = 'linear-gradient(165deg, #3a3a3f 0%, #232326 100%)';
/** Checkerboard for "transparent". */
const TRANSPARENT_SWATCH = 'repeating-conic-gradient(#d9d9de 0% 25%, #f7f7f8 0% 50%) 50% / 16px 16px';

/** CSS `background` value approximating a Background (for swatches in the UI). */
export function backgroundToCss(bg: Background): string {
  if (!bg || typeof bg !== 'object') return '#888';
  switch (bg.type) {
    case 'gradient': {
      const stops = Array.isArray(bg.stops) ? bg.stops : [];
      return isFlatGradient(stops) ? stops[0].color : gradientCss(bg.angle, stops);
    }
    case 'mesh':
      return meshCss(bg);
    case 'solid':
      return bg.color || '#888';
    case 'image':
      return IMAGE_SWATCH;
    case 'transparent':
      return TRANSPARENT_SWATCH;
    default:
      return '#888';
  }
}
