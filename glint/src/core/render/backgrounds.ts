/**
 * OWNER: agent "compositor" (Phase 1).
 * Curated background presets (gradients + mesh). Must look premium; ~24 presets.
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
  /** English display name (UI may translate by id). */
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
 * Ordered for the picker: signature + vivid meshes first, then gradients, then neutrals.
 * Mesh: colors[0] is the base, the rest are blobs (drawn in order, later on top).
 */
export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: 'glint', name: 'Glint', background: m('glint', ['#ffd3bf', '#ff9a6b', '#ff6f8e', '#a77bff', '#ffc59a', '#ff8fa3']) },
  { id: 'aurora', name: 'Aurora', background: m('aurora', ['#050a20', '#14c8c4', '#3b6cf6', '#8b5cf6', '#10b981']) },
  { id: 'midnight', name: 'Midnight', background: m('midnight', ['#06061a', '#3730a3', '#6d28d9', '#1d4ed8', '#0b0a2e']) },
  { id: 'dusk', name: 'Dusk', background: m('dusk', ['#1a1240', '#7b4dd6', '#ff6f8e', '#ffad69', '#3b2f86']) },
  { id: 'neon', name: 'Neon', background: m('neon', ['#0b0424', '#ff2bd6', '#6d28ff', '#00d9ff', '#2b6bff']) },
  { id: 'candy', name: 'Candy', background: m('candy', ['#ffe6f3', '#ff9bd2', '#c3a2ff', '#9ddcff', '#ffcdb8']) },
  { id: 'lavender', name: 'Lavender', background: m('lavender', ['#efe9ff', '#c6b3ff', '#f0c9ff', '#a9c1ff', '#ffd9ef']) },
  { id: 'mint', name: 'Mint', background: m('mint', ['#e4fbf2', '#97f0cb', '#7cdde6', '#b6efff', '#d4f7a8']) },
  { id: 'sky', name: 'Sky', background: m('sky', ['#dcefff', '#8fc5ff', '#c4e3ff', '#7ea8ff', '#ecd9ff']) },
  { id: 'rose', name: 'Rose', background: m('rose', ['#ffe3e8', '#ff9db3', '#ffc3cf', '#f088b2', '#ffd5c6']) },
  { id: 'berry', name: 'Berry', background: m('berry', ['#22062a', '#ff5c8a', '#7b1fa2', '#c2185b', '#4a148c']) },
  { id: 'citrus', name: 'Citrus', background: m('citrus', ['#fff4cc', '#ff9f1c', '#ffd93d', '#ff7b54', '#ffe98a']) },

  { id: 'sunset', name: 'Sunset', background: g('sunset', 160, [['#2d1b57', 0], ['#a8327a', 0.42], ['#f2625a', 0.74], ['#ffbd7a', 1]]) },
  { id: 'ocean', name: 'Ocean', background: g('ocean', 145, [['#0c2a66', 0], ['#1b66d2', 0.5], ['#35cbe6', 1]]) },
  { id: 'peach', name: 'Peach', background: g('peach', 135, [['#fff1e2', 0], ['#ffc8a6', 0.5], ['#ff9c8f', 1]]) },
  { id: 'forest', name: 'Forest', background: g('forest', 160, [['#042a23', 0], ['#0a6a4f', 0.55], ['#2fbf8a', 1]]) },
  { id: 'ember', name: 'Ember', background: g('ember', 135, [['#3a0716', 0], ['#c0262d', 0.5], ['#ff7a1a', 0.85], ['#ffae4a', 1]]) },
  { id: 'cobalt', name: 'Cobalt', background: g('cobalt', 135, [['#0a1866', 0], ['#1d3fd8', 0.55], ['#5b93ff', 1]]) },
  { id: 'lime', name: 'Lime', background: g('lime', 135, [['#eaff8f', 0], ['#a9ef6c', 0.5], ['#3ccf91', 1]]) },
  { id: 'sand', name: 'Sand', background: g('sand', 135, [['#fbf2e4', 0], ['#f0dcbd', 0.55], ['#e3c197', 1]]) },
  { id: 'graphite', name: 'Graphite', background: g('graphite', 160, [['#3b3e47', 0], ['#1c1d22', 1]]) },
  { id: 'snow', name: 'Snow', background: g('snow', 180, [['#fdfdff', 0], ['#e7ebf2', 1]]) },
  { id: 'mono-light', name: 'Mono light', background: g('mono-light', 180, [['#f5f5f6', 0], ['#e6e6e9', 1]]) },
  { id: 'mono-dark', name: 'Mono dark', background: g('mono-dark', 180, [['#1a1a1d', 0], ['#0c0c0e', 1]]) },
];

const PRESET_INDEX = new Map(BACKGROUND_PRESETS.map((p) => [p.id, p]));

/** Preset by id. */
export function getPreset(id: string): BackgroundPreset | undefined {
  return PRESET_INDEX.get(id) ?? BACKGROUND_PRESETS.find((p) => p.id === id);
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
 * Hand-tuned layouts for the presets (index = blob index): every mesh preset is curated so that
 * only analogous colours overlap — sRGB blending of complementary colours (orange over cyan, lime
 * over orange…) turns grey/brown, the "muddy" look we never want. Custom meshes use the procedural
 * layout. Values are normalized: x/y centre, rx relative to the width, ry to the height.
 */
type Geom = [x: number, y: number, rx: number, ry: number, opacity: number];
const CORNERS4: Geom[] = [
  [0.1, 0.12, 0.62, 0.72, 0.95],
  [0.92, 0.1, 0.6, 0.72, 0.9],
  [0.9, 0.95, 0.62, 0.74, 0.9],
  [0.08, 0.92, 0.58, 0.7, 0.9],
];
const CURATED_RAW: Record<string, Geom[]> = {
  glint: [
    [0.08, 0.12, 0.62, 0.78, 0.95], // coral glow top-left
    [0.95, 0.2, 0.6, 0.8, 0.9], // pink top-right
    [0.82, 1.02, 0.66, 0.85, 0.85], // violet bottom-right
    [0.18, 0.95, 0.55, 0.7, 0.9], // light peach bottom-left
    [0.5, 0.5, 0.36, 0.46, 0.35], // soft rose centre ties it together
  ],
  aurora: [
    [0.14, 0.22, 0.58, 0.66, 0.9], // teal
    [0.88, 0.12, 0.6, 0.72, 0.85], // blue
    [0.84, 0.98, 0.62, 0.66, 0.8], // violet
    [0.38, 0.02, 0.46, 0.42, 0.75], // emerald ribbon along the top
  ],
  midnight: [
    [0.12, 0.1, 0.62, 0.7, 0.85],
    [0.95, 0.55, 0.55, 0.85, 0.8],
    [0.1, 1.0, 0.55, 0.6, 0.55],
    [0.5, 0.55, 0.4, 0.45, 0.6], // deep core keeps the centre dark and calm
  ],
  dusk: [
    [0.12, 0.08, 0.66, 0.74, 0.9], // purple sky top-left
    [0.72, 0.5, 0.58, 0.66, 0.85], // pink glow
    [0.98, 1.02, 0.52, 0.6, 0.95], // amber sun bottom-right (only meets pink)
    [0.02, 0.95, 0.5, 0.62, 0.85], // indigo bottom-left
  ],
  neon: [
    [0.92, 0.06, 0.58, 0.68, 0.9], // magenta
    [0.08, 0.15, 0.6, 0.7, 0.9], // violet
    [0.12, 1.0, 0.55, 0.62, 0.85], // cyan
    [0.82, 0.98, 0.55, 0.64, 0.8], // blue
  ],
  candy: CORNERS4,
  lavender: CORNERS4,
  mint: CORNERS4,
  sky: [
    [0.1, 0.1, 0.65, 0.75, 0.95],
    [0.9, 0.12, 0.6, 0.72, 0.85],
    [0.85, 0.95, 0.65, 0.75, 0.9],
    [0.12, 0.95, 0.5, 0.6, 0.8],
  ],
  rose: CORNERS4,
  berry: [
    [0.1, 0.1, 0.6, 0.7, 0.85], // pink
    [0.9, 0.18, 0.62, 0.74, 0.9], // purple
    [0.2, 0.98, 0.6, 0.7, 0.85], // raspberry
    [0.88, 0.98, 0.55, 0.62, 0.8], // deep violet
  ],
  citrus: [
    [0.08, 0.1, 0.62, 0.72, 0.95], // orange
    [0.92, 0.1, 0.6, 0.72, 0.9], // gold
    [0.9, 0.96, 0.6, 0.7, 0.85], // grapefruit
    [0.12, 0.95, 0.56, 0.66, 0.9], // pale lemon
  ],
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
const IMAGE_SWATCH = 'linear-gradient(135deg, #4a4e5a 0%, #23252c 100%)';
/** Checkerboard for "transparent". */
const TRANSPARENT_SWATCH = 'repeating-conic-gradient(#d9d9de 0% 25%, #f7f7f8 0% 50%) 50% / 16px 16px';

/** CSS `background` value approximating a Background (for swatches in the UI). */
export function backgroundToCss(bg: Background): string {
  if (!bg || typeof bg !== 'object') return '#888';
  switch (bg.type) {
    case 'gradient':
      return gradientCss(bg.angle, Array.isArray(bg.stops) ? bg.stops : []);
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
