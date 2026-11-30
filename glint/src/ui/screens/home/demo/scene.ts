/**
 * Synthetic "screen recording" for the hero demo: a fictional SaaS app ("Orbit") drawn with Canvas2D,
 * plus a stylised webcam avatar. Everything is a pure function of the loop time `t` so the camera,
 * overlays and app state always agree (the same idea as Glint's real renderer).
 *
 * Coordinates are logical app pixels (APP_W × APP_H); the source canvas is rendered at a supersampling
 * factor (at most SS) chosen by the engine from the output size, so zoomed text stays crisp without
 * painting more pixels than the hero shows. Every draw function derives that factor from its canvas.
 * Static chrome is cached in a "base" canvas; per frame we only blit it and paint the moving parts.
 */
import type { Point } from '../../../../core/types';

export const APP_W = 1280;
export const APP_H = 800;
/** Largest supersampling of the source canvas (zoomed text stays crisp). */
export const SS = 1.5;

/** Loop length in seconds. */
export const LOOP = 12.5;

export interface DemoTexts {
  brand: string;
  workspace: string;
  nav: [string, string, string, string, string, string];
  search: string;
  share: string;
  crumbs: string;
  title: string;
  subtitle: string;
  newProject: string;
  projectName: string;
  placeholder: string;
  typed: string;
  team: [string, string, string];
  create: string;
  created: string;
  weekly: string;
  delta: string;
  tasks: string;
  tooltip: string;
  recent: string;
  viewAll: string;
  cols: [string, string, string, string];
  rows: [string, string, string, string, string];
  owners: [string, string, string, string, string];
  status: { planning: string; progress: string; review: string; done: string; fresh: string };
  you: string;
  trial: string;
  trialLeft: string;
}

// ---------------------------------------------------------------------------
// Script (seconds into the loop)
// ---------------------------------------------------------------------------

export const T = {
  clickInput: 1.42,
  typeStart: 1.65,
  typeBudget: 2.25,
  clickButton: 5.35,
  created: 5.5,
  insert: 5.66,
  reset: 5.95,
  createdEnd: 7.7,
  hoverStart: 8.35,
  hoverEnd: 10.45,
} as const;

type Key = [t: number, x: number, y: number];

const INPUT = { x: 288, y: 276, w: 432, h: 44 };
const BUTTON = { x: 568, y: 336, w: 152, h: 40 };
const FORM = { x: 264, y: 196, w: 480, h: 204 };
const STATS = { x: 768, y: 196, w: 480, h: 204 };
const LIST = { x: 264, y: 424, w: 984, h: 352 };
const ROWS_Y = 500;
const ROW_H = 56;
const BARS = [0.42, 0.58, 0.5, 0.74, 0.94, 0.62, 0.8];
const BAR_W = 30;
const BAR_BASE = 384;
const BAR_MAX = 92;
const BAR_SLOT = 432 / BARS.length;
const HOVER_BAR = 4;
const barX = (i: number): number => 792 + i * BAR_SLOT + (BAR_SLOT - BAR_W) / 2;

const CURSOR: Key[] = [
  [0, 980, 640],
  [0.35, 980, 640],
  [1.3, 470, 300],
  [4.3, 476, 302],
  [5.15, 652, 357],
  [7.55, 656, 360],
  [8.35, barX(HOVER_BAR) + BAR_W / 2 + 2, BAR_BASE - 40],
  [10.5, barX(HOVER_BAR) + BAR_W / 2 + 8, BAR_BASE - 34],
  [11.8, 980, 640],
  [LOOP, 980, 640],
];

/** Zoom focus points (content-space, normalized) used by the engine's zoom segments. */
export const FOCUS = {
  input: { x: (INPUT.x + INPUT.w / 2) / APP_W, y: (INPUT.y + INPUT.h / 2) / APP_H } as Point,
  create: { x: 560 / APP_W, y: 448 / APP_H } as Point,
  chart: { x: 1008 / APP_W, y: 330 / APP_H } as Point,
};

// ---------------------------------------------------------------------------
// Palette (a light, calm product UI — reads well on every background preset)
// ---------------------------------------------------------------------------

const C = {
  bg: '#f5f6fa',
  panel: '#ffffff',
  line: '#e9eaf1',
  lineStrong: '#dcdee8',
  field: '#f1f2f7',
  text: '#15161c',
  text2: '#5c5f70',
  text3: '#9a9caf',
  primary: '#6c5cf6',
  primaryDark: '#5a49ea',
  primarySoft: '#efecff',
  success: '#17a865',
  successSoft: '#e1f6ea',
  amber: '#b87405',
  amberSoft: '#fff2d4',
  blue: '#2f6fe4',
  blueSoft: '#e6eeff',
  gray: '#6b6e80',
  graySoft: '#eff0f4',
};

const FONT = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const font = (w: number, px: number): string => `${w} ${px}px ${FONT}`;

type Ctx = CanvasRenderingContext2D;

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeInOut = (v: number): number => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
const easeOut = (v: number): number => 1 - Math.pow(1 - clamp01(v), 3);
const smooth = (a: number, b: number, v: number): number => {
  const x = clamp01((v - a) / (b - a));
  return x * x * (3 - 2 * x);
};

function cursorAt(t: number, out: Point): Point {
  for (let i = 0; i < CURSOR.length - 1; i++) {
    const [t0, x0, y0] = CURSOR[i];
    const [t1, x1, y1] = CURSOR[i + 1];
    if (t <= t1 || i === CURSOR.length - 2) {
      const k = easeInOut(clamp01((t - t0) / (t1 - t0 || 1)));
      // A gentle arc, like a real hand moving a mouse.
      const dx = x1 - x0;
      const dy = y1 - y0;
      const arc = Math.sin(k * Math.PI) * Math.min(40, Math.hypot(dx, dy) * 0.12);
      const len = Math.hypot(dx, dy) || 1;
      out.x = x0 + dx * k + (-dy / len) * arc;
      out.y = y0 + dy * k + (dx / len) * arc;
      return out;
    }
  }
  out.x = CURSOR[0][1];
  out.y = CURSOR[0][2];
  return out;
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function text(ctx: Ctx, s: string, x: number, y: number, weight: number, px: number, color: string, align: CanvasTextAlign = 'left'): number {
  ctx.font = font(weight, px);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
  return ctx.measureText(s).width;
}

/** Truncate with an ellipsis to fit `max` px at the given font. */
function fit(ctx: Ctx, s: string, weight: number, px: number, max: number): string {
  ctx.font = font(weight, px);
  if (ctx.measureText(s).width <= max) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(s.slice(0, mid) + '…').width <= max) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo) + '…';
}

function card(ctx: Ctx, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.shadowColor = 'rgba(20, 22, 40, 0.06)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 3;
  rr(ctx, x, y, w, h, 16);
  ctx.fillStyle = C.panel;
  ctx.fill();
  ctx.restore();
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 16);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function pill(ctx: Ctx, label: string, x: number, y: number, fg: string, bg: string, px = 12): number {
  ctx.font = font(600, px);
  const w = ctx.measureText(label).width + 20;
  rr(ctx, x, y - 12, w, 24, 12);
  ctx.fillStyle = bg;
  ctx.fill();
  text(ctx, label, x + 10, y + 0.5, 600, px, fg);
  return w;
}

function avatarDot(ctx: Ctx, cx: number, cy: number, r: number, a: string, b: string, initial: string): void {
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  text(ctx, initial, cx, cy + 0.5, 700, r * 0.9, '#ffffff', 'center');
}

/** Tiny line icons for the sidebar (geometric, so they render identically everywhere). */
function navIcon(ctx: Ctx, kind: number, x: number, y: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.7;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  switch (kind) {
    case 0: // home
      ctx.moveTo(x - 7, y);
      ctx.lineTo(x, y - 7);
      ctx.lineTo(x + 7, y);
      ctx.moveTo(x - 5, y - 1.5);
      ctx.lineTo(x - 5, y + 7);
      ctx.lineTo(x + 5, y + 7);
      ctx.lineTo(x + 5, y - 1.5);
      ctx.stroke();
      break;
    case 1: // projects (grid)
      for (const [dx, dy] of [[-7, -7], [1, -7], [-7, 1], [1, 1]]) {
        rr(ctx, x + dx, y + dy, 6, 6, 1.6);
        ctx.stroke();
      }
      break;
    case 2: // inbox
      rr(ctx, x - 7.5, y - 6.5, 15, 13, 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 7.5, y + 1);
      ctx.lineTo(x - 3, y + 1);
      ctx.lineTo(x - 1.5, y + 3);
      ctx.lineTo(x + 1.5, y + 3);
      ctx.lineTo(x + 3, y + 1);
      ctx.lineTo(x + 7.5, y + 1);
      ctx.stroke();
      break;
    case 3: // reports (bars)
      ctx.moveTo(x - 6, y + 7);
      ctx.lineTo(x - 6, y + 1);
      ctx.moveTo(x, y + 7);
      ctx.lineTo(x, y - 6);
      ctx.moveTo(x + 6, y + 7);
      ctx.lineTo(x + 6, y - 2);
      ctx.stroke();
      break;
    case 4: // team
      ctx.arc(x - 2.5, y - 3, 3.2, 0, Math.PI * 2);
      ctx.moveTo(x - 9, y + 7);
      ctx.quadraticCurveTo(x - 2.5, y - 3, x + 4, y + 7);
      ctx.moveTo(x + 6.5, y - 3.5);
      ctx.arc(x + 4.5, y - 3.5, 2.2, 0, Math.PI * 2);
      ctx.stroke();
      break;
    default: // settings (cog-ish)
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.moveTo(x + 7, y);
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Static base (sidebar, header, cards, chart bars, list header)
// ---------------------------------------------------------------------------

/** Supersampling of a canvas that holds the whole app (APP_W logical px wide). */
const appScale = (ctx: Ctx): number => ctx.canvas.width / APP_W;

export function drawBase(ctx: Ctx, tx: DemoTexts): void {
  const ss = appScale(ctx);
  ctx.setTransform(ss, 0, 0, ss, 0, 0);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, APP_W, APP_H);

  // Sidebar
  ctx.fillStyle = C.panel;
  ctx.fillRect(0, 0, 232, APP_H);
  ctx.fillStyle = C.line;
  ctx.fillRect(231, 0, 1, APP_H);
  const brand = ctx.createLinearGradient(24, 20, 52, 48);
  brand.addColorStop(0, '#8b7bff');
  brand.addColorStop(1, '#5a49ea');
  rr(ctx, 24, 20, 28, 28, 8);
  ctx.fillStyle = brand;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(38, 34, 6, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  text(ctx, tx.brand, 62, 34.5, 700, 17, C.text);

  text(ctx, tx.workspace.toUpperCase(), 24, 92, 600, 10.5, C.text3);
  for (let i = 0; i < 6; i++) {
    const y = 108 + i * 40;
    const active = i === 1;
    if (active) {
      rr(ctx, 12, y, 208, 34, 9);
      ctx.fillStyle = C.primarySoft;
      ctx.fill();
    }
    const col = active ? C.primaryDark : C.text2;
    navIcon(ctx, i, 36, y + 17, col);
    text(ctx, tx.nav[i], 56, y + 17.5, active ? 600 : 500, 14, active ? C.primaryDark : C.text2);
    if (i === 2) {
      rr(ctx, 188, y + 8, 22, 18, 9);
      ctx.fillStyle = C.primary;
      ctx.fill();
      text(ctx, '3', 199, y + 17.5, 700, 11, '#ffffff', 'center');
    }
  }

  // Trial card
  rr(ctx, 16, 664, 200, 96, 14);
  ctx.fillStyle = C.bg;
  ctx.fill();
  text(ctx, tx.trial, 32, 690, 600, 13.5, C.text);
  text(ctx, tx.trialLeft, 32, 712, 500, 12, C.text2);
  rr(ctx, 32, 732, 168, 6, 3);
  ctx.fillStyle = C.lineStrong;
  ctx.fill();
  rr(ctx, 32, 732, 112, 6, 3);
  ctx.fillStyle = C.primary;
  ctx.fill();

  // Header
  ctx.fillStyle = C.panel;
  ctx.fillRect(232, 0, APP_W - 232, 68);
  ctx.fillStyle = C.line;
  ctx.fillRect(232, 67, APP_W - 232, 1);
  rr(ctx, 264, 16, 340, 36, 10);
  ctx.fillStyle = C.field;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(285, 33, 5.5, 0, Math.PI * 2);
  ctx.moveTo(289, 37.5);
  ctx.lineTo(293, 41.5);
  ctx.strokeStyle = C.text3;
  ctx.lineWidth = 1.7;
  ctx.lineCap = 'round';
  ctx.stroke();
  text(ctx, tx.search, 302, 34.5, 500, 13.5, C.text3);
  rr(ctx, 558, 24, 34, 20, 6);
  ctx.fillStyle = C.panel;
  ctx.fill();
  text(ctx, '⌘K', 575, 34.5, 600, 11, C.text3, 'center');

  ctx.font = font(600, 13.5);
  const shareW = ctx.measureText(tx.share).width + 32;
  rr(ctx, 1132 - shareW, 16.5, shareW, 35, 10);
  ctx.strokeStyle = C.lineStrong;
  ctx.lineWidth = 1;
  ctx.stroke();
  text(ctx, tx.share, 1132 - shareW / 2, 34.5, 600, 13.5, C.text, 'center');
  ctx.beginPath();
  ctx.arc(1168, 34, 17, 0, Math.PI * 2);
  ctx.fillStyle = C.field;
  ctx.fill();
  ctx.beginPath(); // bell
  ctx.moveTo(1162, 39);
  ctx.quadraticCurveTo(1162, 27, 1168, 27);
  ctx.quadraticCurveTo(1174, 27, 1174, 39);
  ctx.closePath();
  ctx.moveTo(1166, 41.5);
  ctx.lineTo(1170, 41.5);
  ctx.strokeStyle = C.text2;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  avatarDot(ctx, 1222, 34, 17, '#ffb36b', '#ff6f91', tx.you.slice(0, 1).toUpperCase());

  // Page title
  text(ctx, tx.crumbs, 264, 102, 500, 12.5, C.text3);
  text(ctx, tx.title, 264, 136, 700, 28, C.text);
  text(ctx, tx.subtitle, 264, 168, 500, 14, C.text2);
  // Avatar stack (top right of the page)
  const stack: Array<[string, string, string]> = [
    ['#7ad3ff', '#3b82f6', 'A'],
    ['#9be7b5', '#17a865', 'M'],
    ['#ffcf7a', '#f59e0b', 'J'],
  ];
  stack.forEach(([a, b, l], i) => {
    ctx.beginPath();
    ctx.arc(1164 + i * 22, 146, 15, 0, Math.PI * 2);
    ctx.fillStyle = C.bg;
    ctx.fill();
    avatarDot(ctx, 1164 + i * 22, 146, 13, a, b, l);
  });

  // New project form
  card(ctx, FORM.x, FORM.y, FORM.w, FORM.h);
  text(ctx, tx.newProject, 288, 226, 650, 16, C.text);
  text(ctx, tx.projectName, 288, 258, 500, 12.5, C.text2);
  drawInputBox(ctx, false);
  text(ctx, fit(ctx, tx.placeholder, 500, 15, INPUT.w - 32), INPUT.x + 16, INPUT.y + INPUT.h / 2 + 0.5, 500, 15, C.text3);
  let cx = 288;
  tx.team.forEach((label, i) => {
    ctx.font = font(600, 12.5);
    const w = ctx.measureText(label).width + 24;
    if (cx + w > BUTTON.x - 8) return;
    rr(ctx, cx, 340, w, 32, 16);
    if (i === 0) {
      ctx.fillStyle = C.primarySoft;
      ctx.fill();
    } else {
      ctx.strokeStyle = C.lineStrong;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    text(ctx, label, cx + w / 2, 356.5, 600, 12.5, i === 0 ? C.primaryDark : C.text2, 'center');
    cx += w + 8;
  });
  drawButton(ctx, tx, 'idle', 0);

  // Weekly activity
  card(ctx, STATS.x, STATS.y, STATS.w, STATS.h);
  text(ctx, tx.weekly, 792, 226, 650, 16, C.text);
  ctx.font = font(600, 12);
  const dw = ctx.measureText(tx.delta).width + 20;
  pill(ctx, tx.delta, 1224 - dw, 226, C.success, C.successSoft);
  const nw = text(ctx, '1,284', 792, 264, 700, 30, C.text);
  text(ctx, tx.tasks, 800 + nw, 268, 500, 13, C.text2);
  for (let i = 0; i < BARS.length; i++) {
    const h = BARS[i] * BAR_MAX;
    rr(ctx, barX(i), BAR_BASE - h, BAR_W, h, 7);
    ctx.fillStyle = '#dcd7ff';
    ctx.fill();
  }

  // Recent projects
  card(ctx, LIST.x, LIST.y, LIST.w, LIST.h);
  text(ctx, tx.recent, 288, 454, 650, 16, C.text);
  text(ctx, tx.viewAll, 1224, 454, 600, 13, C.primaryDark, 'right');
  const colX = [288, 640, 840, 1040];
  tx.cols.forEach((c, i) => text(ctx, c.toUpperCase(), colX[i], 486, 600, 10.5, C.text3));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function drawInputBox(ctx: Ctx, focused: boolean): void {
  if (focused) {
    rr(ctx, INPUT.x - 4, INPUT.y - 4, INPUT.w + 8, INPUT.h + 8, 14);
    ctx.fillStyle = 'rgba(108, 92, 246, 0.16)';
    ctx.fill();
  }
  rr(ctx, INPUT.x, INPUT.y, INPUT.w, INPUT.h, 10);
  ctx.fillStyle = C.panel;
  ctx.fill();
  rr(ctx, INPUT.x + 0.5, INPUT.y + 0.5, INPUT.w - 1, INPUT.h - 1, 10);
  ctx.strokeStyle = focused ? C.primary : C.lineStrong;
  ctx.lineWidth = focused ? 1.6 : 1;
  ctx.stroke();
}

type ButtonState = 'idle' | 'hover' | 'pressed' | 'created';

function drawButton(ctx: Ctx, tx: DemoTexts, state: ButtonState, k: number): void {
  const { x, y, w, h } = BUTTON;
  ctx.save();
  if (state === 'pressed') {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(0.96, 0.96);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  }
  if (state !== 'pressed') {
    ctx.shadowColor = state === 'created' ? 'rgba(23, 168, 101, 0.35)' : 'rgba(108, 92, 246, 0.35)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
  }
  rr(ctx, x, y, w, h, 10);
  ctx.fillStyle = state === 'created' ? C.success : state === 'idle' ? C.primary : C.primaryDark;
  ctx.fill();
  ctx.restore();
  if (state === 'created') {
    const a = easeOut(k);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = font(600, 14);
    const tw = ctx.measureText(tx.created).width;
    const sx = x + w / 2 - (tw + 22) / 2;
    ctx.beginPath();
    ctx.moveTo(sx + 1, y + h / 2);
    ctx.lineTo(sx + 6, y + h / 2 + 5);
    ctx.lineTo(sx + 14, y + h / 2 - 5);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    text(ctx, tx.created, sx + 22, y + h / 2 + 0.5, 600, 14, '#ffffff');
    ctx.restore();
  } else {
    text(ctx, fit(ctx, tx.create, 600, 14, w - 20), x + w / 2, y + h / 2 + 0.5, 600, 14, '#ffffff', 'center');
  }
}

// ---------------------------------------------------------------------------
// Project list rows (cached sprites; they slide when the new project lands)
// ---------------------------------------------------------------------------

interface RowSpec {
  name: string;
  owner: string;
  status: string;
  fg: string;
  bg: string;
  progress: number;
  tile: [string, string];
  ownerTile: [string, string];
}

function rowSpecs(tx: DemoTexts): RowSpec[] {
  const s = tx.status;
  return [
    { name: tx.rows[0], owner: tx.owners[0], status: s.progress, fg: C.amber, bg: C.amberSoft, progress: 0.64, tile: ['#ffb36b', '#ff6f91'], ownerTile: ['#7ad3ff', '#3b82f6'] },
    { name: tx.rows[1], owner: tx.owners[1], status: s.review, fg: C.blue, bg: C.blueSoft, progress: 0.86, tile: ['#7ad3ff', '#3b82f6'], ownerTile: ['#9be7b5', '#17a865'] },
    { name: tx.rows[2], owner: tx.owners[2], status: s.done, fg: C.success, bg: C.successSoft, progress: 1, tile: ['#9be7b5', '#17a865'], ownerTile: ['#ffcf7a', '#f59e0b'] },
    { name: tx.rows[3], owner: tx.owners[3], status: s.planning, fg: C.gray, bg: C.graySoft, progress: 0.18, tile: ['#c4b5fd', '#7c3aed'], ownerTile: ['#ffb36b', '#ff6f91'] },
    { name: tx.rows[4], owner: tx.owners[4], status: s.progress, fg: C.amber, bg: C.amberSoft, progress: 0.42, tile: ['#ffcf7a', '#f59e0b'], ownerTile: ['#c4b5fd', '#7c3aed'] },
  ];
}

function drawRow(ctx: Ctx, r: RowSpec, y: number, fill: string | null): void {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(0, y, LIST.w, ROW_H);
  }
  ctx.fillStyle = C.line;
  ctx.fillRect(24, y, LIST.w - 48, 1);
  const cy = y + ROW_H / 2;
  const g = ctx.createLinearGradient(24, cy - 14, 52, cy + 14);
  g.addColorStop(0, r.tile[0]);
  g.addColorStop(1, r.tile[1]);
  rr(ctx, 24, cy - 14, 28, 28, 8);
  ctx.fillStyle = g;
  ctx.fill();
  text(ctx, r.name.slice(0, 1).toUpperCase(), 38, cy + 0.5, 700, 13, '#ffffff', 'center');
  text(ctx, fit(ctx, r.name, 600, 14, 300), 64, cy + 0.5, 600, 14, C.text);
  avatarDot(ctx, 388, cy, 12, r.ownerTile[0], r.ownerTile[1], r.owner.slice(0, 1));
  text(ctx, fit(ctx, r.owner, 500, 13.5, 140), 408, cy + 0.5, 500, 13.5, C.text2);
  pill(ctx, r.status, 576, cy, r.fg, r.bg);
  rr(ctx, 776, cy - 3, 140, 6, 3);
  ctx.fillStyle = C.graySoft;
  ctx.fill();
  if (r.progress > 0) {
    rr(ctx, 776, cy - 3, Math.max(6, 140 * r.progress), 6, 3);
    ctx.fillStyle = r.progress >= 1 ? C.success : C.primary;
    ctx.fill();
  }
  text(ctx, `${Math.round(r.progress * 100)}%`, 932, cy + 0.5, 600, 12.5, C.text2);
}

export function drawRowsSprite(ctx: Ctx, tx: DemoTexts): void {
  const ss = ctx.canvas.width / LIST.w;
  ctx.setTransform(ss, 0, 0, ss, 0, 0);
  ctx.clearRect(0, 0, LIST.w, ROW_H * 5);
  rowSpecs(tx).forEach((r, i) => drawRow(ctx, r, i * ROW_H, C.panel));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function drawNewRowSprite(ctx: Ctx, tx: DemoTexts): void {
  const ss = ctx.canvas.width / LIST.w;
  ctx.setTransform(ss, 0, 0, ss, 0, 0);
  ctx.clearRect(0, 0, LIST.w, ROW_H);
  drawRow(
    ctx,
    { name: tx.typed, owner: tx.you, status: tx.status.fresh, fg: C.primaryDark, bg: C.primarySoft, progress: 0, tile: ['#8b7bff', '#5a49ea'], ownerTile: ['#ffb36b', '#ff6f91'] },
    0,
    null,
  );
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Sprite sizes (px) at supersampling `ss`. */
export const rowsSpriteSize = (ss: number) => ({ w: Math.round(LIST.w * ss), h: Math.round(ROW_H * 5 * ss) });
export const newRowSpriteSize = (ss: number) => ({ w: Math.round(LIST.w * ss), h: Math.round(ROW_H * ss) });

// ---------------------------------------------------------------------------
// Per-frame dynamic layer
// ---------------------------------------------------------------------------

const scratch: Point = { x: 0, y: 0 };

export interface SceneSprites {
  base: CanvasImageSource;
  rows: CanvasImageSource;
  newRow: CanvasImageSource;
}

export function drawFrame(ctx: Ctx, t: number, tx: DemoTexts, sprites: SceneSprites): void {
  const ss = appScale(ctx);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(sprites.base, 0, 0);
  ctx.setTransform(ss, 0, 0, ss, 0, 0);

  // ---- Project list: rows slide down, the new one fades in with a highlight.
  const slide = t >= T.insert ? easeOut((t - T.insert) / 0.5) : 0;
  ctx.save();
  rr(ctx, LIST.x + 1, ROWS_Y, LIST.w - 2, LIST.y + LIST.h - ROWS_Y - 1, 15);
  ctx.clip();
  ctx.drawImage(sprites.rows, LIST.x, ROWS_Y + slide * ROW_H, LIST.w, ROW_H * 5);
  if (slide > 0) {
    const glow = 1 - smooth(T.insert + 0.8, T.insert + 2.6, t);
    ctx.fillStyle = C.panel;
    ctx.fillRect(LIST.x, ROWS_Y, LIST.w, ROW_H * slide);
    if (glow > 0) {
      ctx.globalAlpha = glow * slide;
      ctx.fillStyle = C.primarySoft;
      ctx.fillRect(LIST.x, ROWS_Y, LIST.w, ROW_H);
    }
    ctx.globalAlpha = slide;
    ctx.drawImage(sprites.newRow, LIST.x, ROWS_Y - (1 - slide) * 10, LIST.w, ROW_H);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // ---- Input field: focus, typing, blur, reset.
  if (t >= T.clickInput && t < T.reset) {
    const focused = t < T.clickButton;
    drawInputBox(ctx, focused);
    const len = tx.typed.length;
    const dt = Math.min(0.11, T.typeBudget / Math.max(1, len));
    const n = Math.max(0, Math.min(len, Math.floor((t - T.typeStart) / dt) + 1));
    const s = t < T.typeStart ? '' : tx.typed.slice(0, n);
    const tx0 = INPUT.x + 16;
    const cy = INPUT.y + INPUT.h / 2 + 0.5;
    let w = 0;
    if (s) w = text(ctx, s, tx0, cy, 500, 15, C.text);
    else if (focused) text(ctx, fit(ctx, tx.placeholder, 500, 15, INPUT.w - 32), tx0, cy, 500, 15, C.text3);
    const typing = t >= T.typeStart && n < len;
    if (focused && (typing || Math.floor((t - T.clickInput) * 1.9) % 2 === 0)) {
      ctx.fillStyle = C.primary;
      ctx.fillRect(tx0 + w + 1, INPUT.y + 12, 1.6, INPUT.h - 24);
    }
  }

  // ---- Button states.
  const p = cursorAt(t, scratch);
  if (t >= T.clickButton - 0.1 && t < T.created) drawButton(ctx, tx, 'pressed', 0);
  else if (t >= T.created && t < T.createdEnd) drawButton(ctx, tx, 'created', (t - T.created) / 0.25);
  else if (p.x > BUTTON.x && p.x < BUTTON.x + BUTTON.w && p.y > BUTTON.y && p.y < BUTTON.y + BUTTON.h) drawButton(ctx, tx, 'hover', 0);

  // ---- Chart hover + tooltip.
  const hv = smooth(T.hoverStart - 0.15, T.hoverStart + 0.1, t) * (1 - smooth(T.hoverEnd - 0.1, T.hoverEnd + 0.15, t));
  if (hv > 0) {
    const h = BARS[HOVER_BAR] * BAR_MAX;
    const bx = barX(HOVER_BAR);
    ctx.globalAlpha = hv;
    rr(ctx, bx, BAR_BASE - h, BAR_W, h, 7);
    ctx.fillStyle = C.primary;
    ctx.fill();
    ctx.font = font(600, 12.5);
    const label = tx.tooltip;
    const tw = ctx.measureText(label).width + 24;
    const tx1 = Math.min(1236 - tw, bx + BAR_W / 2 - tw / 2);
    const ty = BAR_BASE - h - 42 + (1 - hv) * 6;
    ctx.save();
    ctx.shadowColor = 'rgba(20, 22, 40, 0.22)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    rr(ctx, tx1, ty, tw, 30, 8);
    ctx.fillStyle = C.text;
    ctx.fill();
    ctx.restore();
    text(ctx, label, tx1 + tw / 2, ty + 15.5, 600, 12.5, '#ffffff', 'center');
    ctx.globalAlpha = 1;
  }

  // ---- Click ripples + cursor.
  for (const ct of [T.clickInput, T.clickButton]) {
    const d = t - ct;
    if (d >= 0 && d < 0.5) {
      const k = d / 0.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6 + 24 * easeOut(k), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(108, 92, 246, ${0.32 * (1 - k)})`;
      ctx.fill();
    }
  }
  const press = Math.min(Math.abs(t - T.clickInput), Math.abs(t - T.clickButton)) < 0.09 ? 0.88 : 1;
  drawCursor(ctx, p.x, p.y, press);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function drawCursor(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1.25 * s, 1.25 * s);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 17);
  ctx.lineTo(4.2, 13.2);
  ctx.lineTo(7.2, 19.6);
  ctx.lineTo(10, 18.4);
  ctx.lineTo(7.1, 12.1);
  ctx.lineTo(12.6, 12.1);
  ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1.5;
  ctx.fillStyle = '#111111';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.3;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Webcam avatar (stylised presenter, gently bobbing, blinking and talking)
// ---------------------------------------------------------------------------

export const AVATAR_SIZE = 256;

export function drawAvatar(ctx: Ctx, t: number): void {
  const S = AVATAR_SIZE;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bg = ctx.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#363a6e');
  bg.addColorStop(1, '#171a35');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);
  const glow = ctx.createRadialGradient(S * 0.25, S * 0.2, 0, S * 0.25, S * 0.2, S * 0.7);
  glow.addColorStop(0, 'rgba(255, 179, 140, 0.42)');
  glow.addColorStop(1, 'rgba(255, 179, 140, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, S, S);

  const bobX = Math.sin(t * 0.9) * 2.2;
  const bobY = Math.sin(t * 1.7) * 1.6;
  const tilt = Math.sin(t * 0.7) * 0.035;

  // Shoulders / sweater (brand coral)
  const sw = ctx.createLinearGradient(0, 180, 0, S);
  sw.addColorStop(0, '#ff8a66');
  sw.addColorStop(1, '#e8573a');
  ctx.beginPath();
  ctx.ellipse(128 + bobX * 0.3, 286, 108, 92, 0, Math.PI, 0);
  ctx.lineTo(236, S);
  ctx.lineTo(20, S);
  ctx.closePath();
  ctx.fillStyle = sw;
  ctx.fill();
  // Neck
  ctx.fillStyle = '#e2a985';
  rr(ctx, 110 + bobX * 0.5, 160, 36, 46, 14);
  ctx.fill();
  // Collar
  ctx.beginPath();
  ctx.ellipse(128 + bobX * 0.4, 198, 30, 14, 0, 0, Math.PI);
  ctx.fillStyle = '#d24d33';
  ctx.fill();

  ctx.save();
  ctx.translate(128 + bobX, 118 + bobY);
  ctx.rotate(tilt);
  // Ears
  ctx.fillStyle = '#eab894';
  ctx.beginPath();
  ctx.ellipse(-49, 6, 9, 13, 0, 0, Math.PI * 2);
  ctx.ellipse(49, 6, 9, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  // Head
  ctx.beginPath();
  ctx.ellipse(0, 0, 49, 57, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#f2c6a4';
  ctx.fill();
  // Hair
  ctx.beginPath();
  ctx.moveTo(-52, 4);
  ctx.bezierCurveTo(-58, -52, -18, -72, 8, -66);
  ctx.bezierCurveTo(44, -62, 62, -36, 52, 4);
  ctx.bezierCurveTo(46, -18, 34, -30, 16, -32);
  ctx.bezierCurveTo(-4, -22, -30, -28, -40, -20);
  ctx.bezierCurveTo(-46, -12, -48, -6, -52, 4);
  ctx.closePath();
  ctx.fillStyle = '#2a1c15';
  ctx.fill();
  // Cheeks
  ctx.fillStyle = 'rgba(255, 120, 110, 0.18)';
  ctx.beginPath();
  ctx.arc(-26, 20, 9, 0, Math.PI * 2);
  ctx.arc(26, 20, 9, 0, Math.PI * 2);
  ctx.fill();
  // Eyes (blink every ~3.6s)
  const cyc = t % 3.6;
  const blink = cyc > 3.45 ? Math.max(0.12, Math.abs(cyc - 3.525) / 0.075) : 1;
  ctx.fillStyle = '#1f1612';
  ctx.beginPath();
  ctx.ellipse(-18, 4, 4.6, 5.4 * blink, 0, 0, Math.PI * 2);
  ctx.ellipse(18, 4, 4.6, 5.4 * blink, 0, 0, Math.PI * 2);
  ctx.fill();
  // Brows
  ctx.strokeStyle = '#2a1c15';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-26, -10);
  ctx.quadraticCurveTo(-18, -14, -10, -11);
  ctx.moveTo(10, -11);
  ctx.quadraticCurveTo(18, -14, 26, -10);
  ctx.stroke();
  // Mouth: talking with natural pauses
  const env = smooth(0.2, 0.55, 0.5 + 0.5 * Math.sin(t * 1.25));
  const open = env * (0.3 + 0.7 * Math.abs(Math.sin(t * 9.7) * Math.sin(t * 4.3 + 1)));
  ctx.beginPath();
  ctx.ellipse(0, 31, 11, 2.5 + 6.5 * open, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#7a2f2a';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 31 + 2.5 * open, 7, 1.6 + 2 * open, 0, 0, Math.PI);
  ctx.fillStyle = '#e2766d';
  ctx.fill();
  ctx.restore();
}
