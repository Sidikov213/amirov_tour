/**
 * Window chrome bars ('macos-*', 'browser-*'), drawn with vector ops in LAYOUT coordinates under
 * the camera transform, so they stay razor sharp at any zoom. Expected to run inside the card clip.
 *
 * Proportions are relative to the bar height h (itself ≈ 4.2 % of the card width): traffic lights
 * are 0.27 h wide (a bit chunkier than real macOS so they read in a video), spaced 1.6 diameters.
 */
import type { Rect, WindowChrome } from '../types';
import type { Ctx2D } from './canvas';
import { cornerInset, roundRectPath } from './shapes';
import { fontString, fitText } from './text';

interface ChromePalette {
  bar: string;
  /** Hairline under the bar. */
  separator: string;
  /** 1 px highlight along the top edge (dark themes). */
  highlight: string | null;
  title: string;
  icon: string;
  pill: string;
  pillBorder: string;
  pillText: string;
  /** Hairline drawn around the whole window (definition against the background). */
  outline: string;
}

const LIGHT: ChromePalette = {
  bar: '#f2f2f5',
  separator: 'rgba(0,0,0,0.085)',
  highlight: null,
  title: 'rgba(28,28,34,0.66)',
  icon: 'rgba(28,28,34,0.36)',
  pill: '#ffffff',
  pillBorder: 'rgba(0,0,0,0.07)',
  pillText: 'rgba(28,28,34,0.64)',
  outline: 'rgba(0,0,0,0.10)',
};

const DARK: ChromePalette = {
  bar: '#2a2a2f',
  separator: 'rgba(0,0,0,0.55)',
  highlight: 'rgba(255,255,255,0.07)',
  title: 'rgba(255,255,255,0.68)',
  icon: 'rgba(255,255,255,0.38)',
  pill: '#3a3a41',
  pillBorder: 'rgba(255,255,255,0.05)',
  pillText: 'rgba(255,255,255,0.7)',
  outline: 'rgba(255,255,255,0.13)',
};

/** macOS traffic light colours: fill + slightly darker rim. */
const LIGHTS: ReadonlyArray<readonly [string, string]> = [
  ['#ff5f57', 'rgba(190,40,30,0.45)'],
  ['#febc2e', 'rgba(185,120,10,0.45)'],
  ['#28c840', 'rgba(20,140,40,0.45)'],
];

export const DEFAULT_BROWSER_TITLE = 'glint.video';

export function chromePalette(chrome: WindowChrome): ChromePalette {
  return chrome.endsWith('dark') ? DARK : LIGHT;
}

/** Draw the three lights; returns the x of the right edge of the last one. */
function drawTrafficLights(ctx: Ctx2D, x: number, cy: number, h: number, radius: number, top: number): number {
  const r = 0.135 * h;
  const gap = 2 * r * 1.6;
  // Keep clear of big card radii: the first light must sit inside the rounded corner.
  const inset = Math.max(0.5 * h, cornerInset(radius, cy - top - r) + r + 0.2 * h);
  let cx = x + inset;
  ctx.lineWidth = Math.max(0.5, r * 0.09);
  for (const [fill, rim] of LIGHTS) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.stroke();
    cx += gap;
  }
  return cx - gap + r;
}

/** ‹ › ⟳ navigation icons of the browser bar; returns the right edge. */
function drawNavIcons(ctx: Ctx2D, x: number, cy: number, h: number, color: string): number {
  const u = 0.26 * h; // icon box
  const step = 0.62 * h;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.75, 0.085 * h);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let cx = x + 0.55 * h;
  // Back
  ctx.beginPath();
  ctx.moveTo(cx + u * 0.18, cy - u * 0.42);
  ctx.lineTo(cx - u * 0.24, cy);
  ctx.lineTo(cx + u * 0.18, cy + u * 0.42);
  ctx.stroke();
  // Forward (dimmer: there is no forward history)
  cx += step;
  ctx.globalAlpha *= 0.55;
  ctx.beginPath();
  ctx.moveTo(cx - u * 0.18, cy - u * 0.42);
  ctx.lineTo(cx + u * 0.24, cy);
  ctx.lineTo(cx - u * 0.18, cy + u * 0.42);
  ctx.stroke();
  ctx.globalAlpha /= 0.55;
  // Reload: 300° arc with an arrow head.
  cx += step;
  const rr = u * 0.44;
  const a0 = -Math.PI * 0.35;
  const a1 = a0 + Math.PI * 1.65;
  ctx.beginPath();
  ctx.arc(cx, cy, rr, a0, a1);
  ctx.stroke();
  const hx = cx + Math.cos(a0) * rr;
  const hy = cy + Math.sin(a0) * rr;
  ctx.beginPath();
  ctx.moveTo(hx - u * 0.3, hy - u * 0.12);
  ctx.lineTo(hx + u * 0.02, hy - u * 0.02);
  ctx.lineTo(hx - u * 0.06, hy + u * 0.3);
  ctx.stroke();
  return cx + rr;
}

/** Small padlock (address bar). (x, cy) = left edge / vertical centre, u = font size. */
function drawLock(ctx: Ctx2D, x: number, cy: number, u: number, color: string): number {
  const bw = 0.56 * u;
  const bh = 0.46 * u;
  const by = cy - bh / 2 + 0.16 * u;
  ctx.fillStyle = color;
  ctx.beginPath();
  roundRectPath(ctx, x, by, bw, bh, 0.1 * u);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(0.6, 0.1 * u);
  ctx.beginPath();
  const sr = 0.17 * u;
  ctx.arc(x + bw / 2, by, sr, Math.PI, 0);
  ctx.lineTo(x + bw / 2 + sr, by + 0.02 * u);
  ctx.moveTo(x + bw / 2 - sr, by);
  ctx.lineTo(x + bw / 2 - sr, by + 0.02 * u);
  ctx.stroke();
  return x + bw;
}

/**
 * Draw a chrome bar across the top `h` px of `card` (layout coordinates, current transform).
 * `radius` is the card corner radius (to keep the traffic lights inside the corner).
 * `overlap` (layout px, ≈ one device pixel) extends the bar over the content's first row: the bar
 * bottom and the content top sit on the same fractional y, and two anti-aliased edges meeting
 * there would let the background bleed through as a hairline.
 */
export function drawChromeBar(
  ctx: Ctx2D,
  chrome: WindowChrome,
  title: string | undefined,
  card: Rect,
  h: number,
  radius: number,
  overlap = 0,
): void {
  if (chrome === 'none' || !(h > 0) || !(card.w > 0)) return;
  const pal = chromePalette(chrome);
  const { x, y, w } = card;
  const cy = y + h / 2;
  const hair = Math.max(0.5, h * 0.016);

  const ov = Math.max(0, overlap);
  ctx.fillStyle = pal.bar;
  ctx.fillRect(x, y, w, h + ov);
  ctx.fillStyle = pal.separator;
  ctx.fillRect(x, y + h - hair, w, hair + ov);
  if (pal.highlight) {
    ctx.fillStyle = pal.highlight;
    ctx.fillRect(x, y, w, hair);
  }

  const lightsEnd = drawTrafficLights(ctx, x, cy, h, radius, y);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  if (chrome.startsWith('macos')) {
    const text = title?.trim();
    if (!text) return;
    const px = 0.29 * h;
    ctx.font = fontString(600, px);
    // Centered on the window, but never over the lights.
    const room = w - 2 * (lightsEnd - x + 0.5 * h);
    if (room < px * 2) return;
    const fit = fitText(ctx, text, room);
    ctx.fillStyle = pal.title;
    ctx.fillText(fit.text, x + (w - fit.width) / 2, cy + px * 0.04);
    return;
  }

  // Browser: nav icons + centred address pill with a padlock and the title/URL.
  const navEnd = drawNavIcons(ctx, lightsEnd, cy, h, pal.icon);
  const pillH = 0.58 * h;
  const desired = Math.max(8 * h, 0.44 * w);
  let pillX = x + (w - desired) / 2;
  pillX = Math.max(pillX, navEnd + 0.45 * h);
  const pillW = Math.min(desired, x + w - 0.6 * h - pillX);
  if (pillW < 2.5 * h) return;
  const pillY = cy - pillH / 2;
  ctx.beginPath();
  roundRectPath(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = pal.pill;
  ctx.fill();
  ctx.lineWidth = hair;
  ctx.strokeStyle = pal.pillBorder;
  ctx.stroke();

  const px = 0.27 * h;
  ctx.font = fontString(500, px);
  const lockW = 0.56 * px;
  const gap = 0.45 * px;
  const room = pillW - pillH - lockW - gap;
  if (room < px) return;
  const fit = fitText(ctx, title?.trim() || DEFAULT_BROWSER_TITLE, room);
  const label = fit.text;
  const gx = pillX + (pillW - (lockW + gap + fit.width)) / 2;
  drawLock(ctx, gx, cy, px, pal.icon);
  ctx.fillStyle = pal.pillText;
  ctx.fillText(label, gx + lockW + gap, cy + px * 0.04);
}

/** Thin outline around the whole window, inside its edge (macOS-style definition). */
export function chromeOutlineColor(chrome: WindowChrome): string | null {
  return chrome === 'none' ? null : chromePalette(chrome).outline;
}
