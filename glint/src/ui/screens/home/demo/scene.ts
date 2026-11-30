/**
 * Synthetic "screen recording" for the hero demo: someone adding a line to a draft invoice in a plain
 * invoicing tool, drawn with Canvas2D, plus a stylised webcam avatar. Real, unglamorous work: type a
 * line item, press "Add line", the totals update, check the amount due. Everything is a pure function
 * of the loop time `t`, so the camera, overlays and app state always agree (the same idea as Glint's
 * real renderer).
 *
 * Layout (logical app px, APP_W × APP_H): a top bar, the line-items column on the left (x 64–904) and a
 * details column on the right (x 976–1216, text from x 1000). Every zoom of the demo frames the left
 * column only. In the hero the 16:10 recording sits in a 16:9 frame, and a zoomed card also fills the
 * frame's padding, so at scale s about 196/s app px show beyond each side of the camera viewport and
 * 71/s above and below it. The focus points below put those visible edges on the card's own edge, in
 * the column gutter (904–976) or between rows, so a zoomed view never slices a word in half.
 *
 * Coordinates are logical app pixels; the source canvas is rendered at a supersampling factor (at most
 * SS) chosen by the engine from the output size, so zoomed text stays crisp without painting more
 * pixels than the hero shows. Every draw function derives that factor from its canvas. Static parts are
 * cached in a "base" canvas; per frame we only blit it and paint the moving parts.
 */
import type { Point } from '../../../../core/types';

export const APP_W = 1280;
export const APP_H = 800;
/** Largest supersampling of the source canvas (zoomed text stays crisp). */
export const SS = 1.5;

/** Loop length in seconds (the last 2 s are an unzoomed overview). */
export const LOOP = 13.5;

/** One line item: description, quantity, unit price, amount (pre-formatted for the locale). */
export type LineItem = [description: string, qty: string, rate: string, amount: string];

export interface DemoTexts {
  company: string;
  nav: [string, string, string, string];
  help: string;
  crumbs: string;
  title: string;
  draft: string;
  preview: string;
  send: string;
  items: string;
  /** Line count before / after the new line ("4 lines" / "5 lines"). */
  lines: [string, string];
  description: string;
  qty: string;
  ratePlaceholder: string;
  add: string;
  added: string;
  cols: [string, string, string, string];
  rows: [LineItem, LineItem, LineItem, LineItem];
  /** The line typed in the demo. */
  newLine: LineItem;
  subtotal: string;
  vat: string;
  total: string;
  /** Subtotal, VAT and total before / after the new line. */
  before: [string, string, string];
  after: [string, string, string];
  tooltip: string;
  billTo: string;
  client: string;
  address: [string, string];
  email: string;
  details: string;
  facts: [[string, string], [string, string], [string, string], [string, string]];
  notes: string;
}

// ---------------------------------------------------------------------------
// Script (seconds into the loop)
// ---------------------------------------------------------------------------

export const T = {
  clickInput: 2.92,
  typeStart: 3.15,
  typeBudget: 1.7,
  rateFocus: 5.0,
  rateType: 5.12,
  clickButton: 6.85,
  created: 7.0,
  insert: 7.16,
  reset: 7.45,
  createdEnd: 9.2,
  hoverStart: 9.9,
  hoverEnd: 11.4,
} as const;

type Key = [t: number, x: number, y: number];

const TOP_H = 56;
const COL = { x: 64, w: 840 };
const CARD = { x: 64, y: 168, w: 840, h: 508 };
const DESC = { x: 88, y: 212, w: 400, h: 40 };
const QTY = { x: 500, y: 212, w: 60, h: 40 };
const RATE = { x: 572, y: 212, w: 120, h: 40 };
const BUTTON = { x: 704, y: 212, w: 176, h: 40 };
const HEAD_Y = 276;
const ROWS_Y = 304;
const ROW_H = 48;
/** Right edges of the numeric columns (qty, rate, amount). */
const NUM_X = [560, 692, 880] as const;
const NUM_R = NUM_X[2];
const TOTALS_Y = [584, 614, 650] as const;
const TOTAL_LABEL_X = 676;
const SIDE = { x: 976, w: 240 };

const CURSOR: Key[] = [
  [0, 1090, 640],
  [0.6, 1090, 640],
  [2.8, 300, 236],
  [6.0, 306, 240],
  [6.7, 790, 236],
  [9.0, 794, 240],
  [9.9, 846, 654],
  [11.4, 850, 656],
  [12.9, 1090, 640],
  [LOOP, 1090, 640],
];

/**
 * Zoom focus points (content-space, normalized) used by the engine's zoom segments, each for the scale
 * it is used with. Visible app area (see the header): input 1.6× → x −123…922, y −44…544 (the card's
 * left edge, the gutter; down to the empty fifth row); add 1.5× → x −131…984, y 150…777 (below the
 * title, past the payment note); total 1.6× → x −123…922, y 256…844 (between the add bar and the
 * table header, to below the card).
 */
export const FOCUS = {
  input: { x: 0.3125, y: 0.3125 } as Point,
  add: { x: 1 / 3, y: 0.5797 } as Point,
  total: { x: 0.3125, y: 0.6875 } as Point,
};

// ---------------------------------------------------------------------------
// Palette (a light, calm product UI — reads well on every background preset)
// ---------------------------------------------------------------------------

const C = {
  bg: '#f5f5f3',
  panel: '#ffffff',
  line: '#e7e7e4',
  lineStrong: '#d6d6d2',
  field: '#f0f0ee',
  text: '#18191b',
  text2: '#5b5d62',
  text3: '#8e9095',
  primary: '#1d1e21',
  primaryDark: '#000000',
  primarySoft: '#ececea',
  /** Focus ring of the text fields (the page's Signal blue). */
  focus: '#2f6bff',
  focusSoft: 'rgba(47, 107, 255, 0.14)',
  success: '#2f7a52',
  highlight: '#f3efe2',
};

const FONT = 'Onest, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Load the scene's typeface in every weight it paints (Canvas2D does not trigger font loads). */
export function loadSceneFonts(timeoutMs = 2500): Promise<void> {
  const set = typeof document !== 'undefined' ? document.fonts : undefined;
  if (!set?.load) return Promise.resolve();
  const loads = Promise.all([400, 500, 600, 700].map((w) => set.load(`${w} 16px Onest`).catch(() => []))).then(() => undefined);
  return Promise.race([loads, new Promise<void>((r) => setTimeout(r, timeoutMs))]);
}
const font = (w: number, px: number): string => `${w} ${px}px ${FONT}`;

type Ctx = CanvasRenderingContext2D;

// ---------------------------------------------------------------------------
// Helpers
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

/** Small uppercase label (letter-spaced by hand: Canvas2D letterSpacing is not everywhere yet). */
function label(ctx: Ctx, s: string, x: number, y: number, color = C.text3, align: CanvasTextAlign = 'left'): void {
  const up = s.toUpperCase();
  ctx.font = font(600, 10.5);
  const sp = 0.6;
  const w = ctx.measureText(up).width + sp * (up.length - 1);
  let cx = align === 'right' ? x - w : x;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const ch of up) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + sp;
  }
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
  rr(ctx, x, y, w, h, 8);
  ctx.fillStyle = C.panel;
  ctx.fill();
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 8);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function field(ctx: Ctx, r: { x: number; y: number; w: number; h: number }, focused: boolean): void {
  if (focused) {
    rr(ctx, r.x - 3, r.y - 3, r.w + 6, r.h + 6, 9);
    ctx.fillStyle = C.focusSoft;
    ctx.fill();
  }
  rr(ctx, r.x, r.y, r.w, r.h, 6);
  ctx.fillStyle = C.panel;
  ctx.fill();
  rr(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 6);
  ctx.strokeStyle = focused ? C.focus : C.lineStrong;
  ctx.lineWidth = focused ? 1.5 : 1;
  ctx.stroke();
}

function caret(ctx: Ctx, x: number, r: { y: number; h: number }): void {
  ctx.fillStyle = C.text;
  ctx.fillRect(x + 1, r.y + 11, 1.6, r.h - 22);
}

// ---------------------------------------------------------------------------
// Static base: top bar, page header, line-items card (without its moving parts), details column
// ---------------------------------------------------------------------------

/** Supersampling of a canvas that holds the whole app (APP_W logical px wide). */
const appScale = (ctx: Ctx): number => ctx.canvas.width / APP_W;

export function drawBase(ctx: Ctx, tx: DemoTexts): void {
  const ss = appScale(ctx);
  ctx.setTransform(ss, 0, 0, ss, 0, 0);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, APP_W, APP_H);

  // Top bar: the business that sends the invoice, the tool's sections, help.
  ctx.fillStyle = C.panel;
  ctx.fillRect(0, 0, APP_W, TOP_H);
  ctx.fillStyle = C.line;
  ctx.fillRect(0, TOP_H - 1, APP_W, 1);
  rr(ctx, 64, 17, 22, 22, 5);
  ctx.fillStyle = C.primary;
  ctx.fill();
  text(ctx, tx.company.slice(0, 1).toUpperCase(), 75, 28.5, 700, 12, '#ffffff', 'center');
  const cw = text(ctx, tx.company, 96, 28.5, 600, 15, C.text);
  let nx = Math.max(260, 96 + cw + 48);
  tx.nav.forEach((n, i) => {
    const w = text(ctx, n, nx, 28.5, i === 0 ? 600 : 500, 14, i === 0 ? C.text : C.text2);
    if (i === 0) {
      ctx.fillStyle = C.text;
      ctx.fillRect(nx, TOP_H - 2, w, 2);
    }
    nx += w + 28;
  });
  text(ctx, tx.help, 1216, 28.5, 500, 14, C.text2, 'right');

  // Page header (title row spans both columns; actions sit over the details column).
  text(ctx, tx.crumbs, COL.x, 88, 500, 12.5, C.text3);
  const tw = text(ctx, tx.title, COL.x, 120, 700, 26, C.text);
  ctx.beginPath();
  ctx.arc(COL.x + tw + 20, 121, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = C.text3;
  ctx.fill();
  text(ctx, tx.draft, COL.x + tw + 30, 121, 500, 13.5, C.text2);
  ctx.font = font(600, 14);
  const sendW = Math.max(120, ctx.measureText(tx.send).width + 32);
  const previewW = Math.max(84, (ctx.font = font(600, 14), ctx.measureText(tx.preview).width + 32));
  const sendX = SIDE.x + SIDE.w - sendW;
  rr(ctx, sendX, 100, sendW, 40, 6);
  ctx.fillStyle = C.primary;
  ctx.fill();
  text(ctx, tx.send, sendX + sendW / 2, 120.5, 600, 14, '#ffffff', 'center');
  rr(ctx, sendX - 12 - previewW + 0.5, 100.5, previewW - 1, 39, 6);
  ctx.strokeStyle = C.lineStrong;
  ctx.lineWidth = 1;
  ctx.stroke();
  text(ctx, tx.preview, sendX - 12 - previewW / 2, 120.5, 600, 14, C.text, 'center');

  // Line items card.
  card(ctx, CARD.x, CARD.y, CARD.w, CARD.h);
  text(ctx, tx.items, 88, 190, 650, 15, C.text);
  field(ctx, DESC, false);
  text(ctx, fit(ctx, tx.description, 500, 15, DESC.w - 32), DESC.x + 16, DESC.y + DESC.h / 2 + 0.5, 500, 15, C.text3);
  field(ctx, QTY, false);
  text(ctx, tx.qty, QTY.x + QTY.w - 14, QTY.y + QTY.h / 2 + 0.5, 500, 15, C.text, 'right');
  field(ctx, RATE, false);
  text(ctx, tx.ratePlaceholder, RATE.x + RATE.w - 14, RATE.y + RATE.h / 2 + 0.5, 500, 15, C.text3, 'right');
  drawButton(ctx, tx, 'idle', 0);
  // Table header band.
  ctx.fillStyle = '#fafaf9';
  ctx.fillRect(CARD.x + 1, HEAD_Y, CARD.w - 2, ROWS_Y - HEAD_Y);
  ctx.fillStyle = C.line;
  ctx.fillRect(CARD.x + 1, HEAD_Y, CARD.w - 2, 1);
  ctx.fillRect(CARD.x + 1, ROWS_Y - 1, CARD.w - 2, 1);
  label(ctx, tx.cols[0], 88, HEAD_Y + 14);
  for (let i = 1; i < 4; i++) label(ctx, tx.cols[i], NUM_X[i - 1], HEAD_Y + 14, C.text3, 'right');
  // Totals (labels; the values are painted per frame).
  ctx.fillStyle = C.line;
  ctx.fillRect(TOTAL_LABEL_X - 24, 560, NUM_R - TOTAL_LABEL_X + 24, 1);
  text(ctx, tx.subtotal, TOTAL_LABEL_X, TOTALS_Y[0], 500, 14, C.text2);
  text(ctx, tx.vat, TOTAL_LABEL_X, TOTALS_Y[1], 500, 14, C.text2);
  text(ctx, tx.total, TOTAL_LABEL_X, TOTALS_Y[2], 700, 15, C.text);

  // Payment note under the card.
  text(ctx, fit(ctx, tx.notes, 500, 13, COL.w), COL.x, 704, 500, 13, C.text2);

  // Details column: who is billed, dates and terms.
  card(ctx, SIDE.x, 168, SIDE.w, 176);
  label(ctx, tx.billTo, SIDE.x + 24, 196);
  text(ctx, fit(ctx, tx.client, 600, 15, SIDE.w - 48), SIDE.x + 24, 226, 600, 15, C.text);
  text(ctx, tx.address[0], SIDE.x + 24, 254, 500, 13.5, C.text2);
  text(ctx, tx.address[1], SIDE.x + 24, 276, 500, 13.5, C.text2);
  text(ctx, fit(ctx, tx.email, 500, 13.5, SIDE.w - 48), SIDE.x + 24, 310, 500, 13.5, C.text2);
  card(ctx, SIDE.x, 360, SIDE.w, 220);
  label(ctx, tx.details, SIDE.x + 24, 388);
  tx.facts.forEach(([k, v], i) => {
    const y = 428 + i * 40;
    if (i > 0) {
      ctx.fillStyle = C.line;
      ctx.fillRect(SIDE.x + 24, y - 20, SIDE.w - 48, 1);
    }
    text(ctx, k, SIDE.x + 24, y, 500, 13.5, C.text2);
    text(ctx, v, SIDE.x + SIDE.w - 24, y, 500, 13.5, C.text, 'right');
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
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
  rr(ctx, x, y, w, h, 6);
  ctx.fillStyle = state === 'created' ? C.success : state === 'idle' ? C.primary : C.primaryDark;
  ctx.fill();
  ctx.restore();
  if (state === 'created') {
    const a = easeOut(k);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = font(600, 14);
    const tw = ctx.measureText(tx.added).width;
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
    text(ctx, tx.added, sx + 22, y + h / 2 + 0.5, 600, 14, '#ffffff');
    ctx.restore();
  } else {
    text(ctx, fit(ctx, tx.add, 600, 14, w - 20), x + w / 2, y + h / 2 + 0.5, 600, 14, '#ffffff', 'center');
  }
}

// ---------------------------------------------------------------------------
// Line items (cached sprites: the four existing lines, and the one added in the demo)
// ---------------------------------------------------------------------------

function drawLine(ctx: Ctx, item: LineItem, y: number): void {
  const cy = y + ROW_H / 2 + 0.5;
  const dx = DESC.x - CARD.x;
  text(ctx, fit(ctx, item[0], 500, 14, 380), dx, cy, 500, 14, C.text);
  text(ctx, item[1], NUM_X[0] - CARD.x, cy, 500, 14, C.text2, 'right');
  text(ctx, item[2], NUM_X[1] - CARD.x, cy, 500, 14, C.text2, 'right');
  text(ctx, item[3], NUM_X[2] - CARD.x, cy, 600, 14, C.text, 'right');
  ctx.fillStyle = C.line;
  ctx.fillRect(dx, y + ROW_H - 1, CARD.w - 2 * dx, 1);
}

export function drawRowsSprite(ctx: Ctx, tx: DemoTexts): void {
  const ss = ctx.canvas.width / CARD.w;
  ctx.setTransform(ss, 0, 0, ss, 0, 0);
  ctx.clearRect(0, 0, CARD.w, ROW_H * 4);
  tx.rows.forEach((r, i) => drawLine(ctx, r, i * ROW_H));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export function drawNewRowSprite(ctx: Ctx, tx: DemoTexts): void {
  const ss = ctx.canvas.width / CARD.w;
  ctx.setTransform(ss, 0, 0, ss, 0, 0);
  ctx.clearRect(0, 0, CARD.w, ROW_H);
  drawLine(ctx, tx.newLine, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Sprite sizes (px) at supersampling `ss`. */
export const rowsSpriteSize = (ss: number) => ({ w: Math.round(CARD.w * ss), h: Math.round(ROW_H * 4 * ss) });
export const newRowSpriteSize = (ss: number) => ({ w: Math.round(CARD.w * ss), h: Math.round(ROW_H * ss) });

// ---------------------------------------------------------------------------
// Per-frame dynamic layer
// ---------------------------------------------------------------------------

const scratch: Point = { x: 0, y: 0 };

export interface SceneSprites {
  base: CanvasImageSource;
  rows: CanvasImageSource;
  newRow: CanvasImageSource;
}

/** Characters of `s` typed by time t (starting at `start`, at most `budget` seconds for all of it). */
function typed(s: string, t: number, start: number, budget: number, maxStep = 0.11): string {
  if (t < start) return '';
  const dt = Math.min(maxStep, budget / Math.max(1, s.length));
  return s.slice(0, Math.max(0, Math.min(s.length, Math.floor((t - start) / dt) + 1)));
}

export function drawFrame(ctx: Ctx, t: number, tx: DemoTexts, sprites: SceneSprites): void {
  const ss = appScale(ctx);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(sprites.base, 0, 0);
  ctx.setTransform(ss, 0, 0, ss, 0, 0);

  // ---- Existing lines, then the new one (fades in with a short highlight).
  ctx.drawImage(sprites.rows, CARD.x, ROWS_Y, CARD.w, ROW_H * 4);
  const added = t >= T.insert;
  if (added) {
    const k = easeOut((t - T.insert) / 0.45);
    const glow = 1 - smooth(T.insert + 0.9, T.insert + 2.6, t);
    const y = ROWS_Y + ROW_H * 4;
    if (glow > 0) {
      ctx.globalAlpha = glow * k;
      ctx.fillStyle = C.highlight;
      ctx.fillRect(CARD.x + 1, y, CARD.w - 2, ROW_H - 1);
    }
    ctx.globalAlpha = k;
    ctx.drawImage(sprites.newRow, CARD.x, y - (1 - k) * 8, CARD.w, ROW_H);
    ctx.globalAlpha = 1;
  }

  // ---- Line count and totals (switch to the new figures as the line lands).
  const figures = added ? tx.after : tx.before;
  text(ctx, added ? tx.lines[1] : tx.lines[0], NUM_R, 190, 500, 13, C.text3, 'right');
  const flash = added ? 1 - smooth(T.insert + 0.9, T.insert + 2.6, t) : 0;
  if (flash > 0) {
    ctx.globalAlpha = flash;
    ctx.fillStyle = C.highlight;
    rr(ctx, TOTAL_LABEL_X - 12, TOTALS_Y[2] - 17, NUM_R - TOTAL_LABEL_X + 24, 34, 4);
    ctx.fill();
    ctx.globalAlpha = 1;
    text(ctx, tx.total, TOTAL_LABEL_X, TOTALS_Y[2], 700, 15, C.text);
  }
  text(ctx, figures[0], NUM_R, TOTALS_Y[0], 500, 14, C.text, 'right');
  text(ctx, figures[1], NUM_R, TOTALS_Y[1], 500, 14, C.text, 'right');
  text(ctx, figures[2], NUM_R, TOTALS_Y[2], 700, 15, C.text, 'right');

  // ---- Description and rate fields: focus, typing, tab to the rate, reset after "Add line".
  if (t >= T.clickInput && t < T.reset) {
    const descFocused = t < T.rateFocus;
    const rateFocused = t >= T.rateFocus && t < T.clickButton;
    const cy = DESC.y + DESC.h / 2 + 0.5;
    field(ctx, DESC, descFocused);
    const d = typed(tx.newLine[0], t, T.typeStart, T.typeBudget);
    let w = 0;
    if (d) w = text(ctx, d, DESC.x + 16, cy, 500, 15, C.text);
    else text(ctx, fit(ctx, tx.description, 500, 15, DESC.w - 32), DESC.x + 16, cy, 500, 15, C.text3);
    const typingDesc = t >= T.typeStart && d.length < tx.newLine[0].length;
    if (descFocused && (typingDesc || Math.floor((t - T.clickInput) * 1.9) % 2 === 0)) caret(ctx, DESC.x + 16 + w, DESC);
    if (t >= T.rateFocus) {
      field(ctx, RATE, rateFocused);
      const r = typed(tx.newLine[2], t, T.rateType, 0.5, 0.09);
      const rx = RATE.x + RATE.w - 14;
      if (r) text(ctx, r, rx, cy, 500, 15, C.text, 'right');
      else text(ctx, tx.ratePlaceholder, rx, cy, 500, 15, C.text3, 'right');
      if (rateFocused && (r.length < tx.newLine[2].length || Math.floor((t - T.rateFocus) * 1.9) % 2 === 0)) caret(ctx, rx, RATE);
    }
  }

  // ---- Button states.
  const p = cursorAt(t, scratch);
  if (t >= T.clickButton - 0.1 && t < T.created) drawButton(ctx, tx, 'pressed', 0);
  else if (t >= T.created && t < T.createdEnd) drawButton(ctx, tx, 'created', (t - T.created) / 0.25);
  else if (p.x > BUTTON.x && p.x < BUTTON.x + BUTTON.w && p.y > BUTTON.y && p.y < BUTTON.y + BUTTON.h) drawButton(ctx, tx, 'hover', 0);

  // ---- Hover on the amount due: a tooltip with the due date.
  const hv = smooth(T.hoverStart - 0.15, T.hoverStart + 0.1, t) * (1 - smooth(T.hoverEnd - 0.1, T.hoverEnd + 0.15, t));
  if (hv > 0) {
    ctx.globalAlpha = hv;
    ctx.font = font(600, 12.5);
    const tw = ctx.measureText(tx.tooltip).width + 24;
    // To the left of the row (above it would cover the VAT line).
    const tipX = TOTAL_LABEL_X - 20 - tw + (1 - hv) * 6;
    const ty = TOTALS_Y[2] - 15;
    rr(ctx, tipX, ty, tw, 30, 6);
    ctx.fillStyle = C.text;
    ctx.fill();
    text(ctx, tx.tooltip, tipX + tw / 2, ty + 15.5, 600, 12.5, '#ffffff', 'center');
    ctx.fillStyle = C.text;
    ctx.fillRect(TOTAL_LABEL_X - 12, TOTALS_Y[2] + 13, NUM_R - TOTAL_LABEL_X + 24, 1.5);
    ctx.globalAlpha = 1;
  }

  // ---- Click ripples + cursor.
  for (const ct of [T.clickInput, T.clickButton]) {
    const d = t - ct;
    if (d >= 0 && d < 0.5) {
      const k = d / 0.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6 + 24 * easeOut(k), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(17, 17, 17, ${0.16 * (1 - k)})`;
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
  // A plain wall behind the presenter, lit softly from the window on the left (camera "content").
  const bg = ctx.createLinearGradient(0, 0, S, S);
  bg.addColorStop(0, '#c9c6bf');
  bg.addColorStop(1, '#a8a49c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, S, S);

  const bobX = Math.sin(t * 0.9) * 2.2;
  const bobY = Math.sin(t * 1.7) * 1.6;
  const tilt = Math.sin(t * 0.7) * 0.035;

  // Shoulders / sweater (dark slate)
  const sw = ctx.createLinearGradient(0, 180, 0, S);
  sw.addColorStop(0, '#4a535e');
  sw.addColorStop(1, '#363d46');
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
  ctx.fillStyle = '#2c3239';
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
  ctx.fillStyle = 'rgba(214, 120, 100, 0.12)';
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
