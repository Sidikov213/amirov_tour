/**
 * Text overlays ('pill' | 'caption' | 'title' | 'plain').
 *
 * Each overlay is laid out and painted ONCE into a sprite at output resolution (soft shadows
 * included — ctx.shadowBlur on text every frame is expensive), then blitted with the appear
 * animation: fade + small upward slide. Sprites are keyed by the overlay object (immutable editor
 * updates create new objects) and validated field by field, so in-place mutation is safe too.
 */
import type { ActiveOverlay, OverlayStyle, Size, TextOverlay } from '../types';
import { createCanvas, ensureSize, get2d, releaseCanvas, supportsLetterSpacing, type Ctx2D, type Surface } from './canvas';
import { roundRectPath } from './shapes';
import { capHeight, fontEpoch, fontString, wrapText } from './text';
import { luminance, parseColor } from './color';

interface StyleSpec {
  weight: number;
  /** Line height (em). */
  line: number;
  /** Box padding (em). */
  padX: number;
  padY: number;
  /** Tracking (em). Onest wants a slight tightening at display sizes (−0.02 em for titles). */
  tracking: number;
  /** Soft drop shadow under the box (or under the glyphs for box-less styles). */
  shadow: { sigma: number; dy: number; alpha: number } | null;
  box: boolean;
}

/** Box metrics (weight, line, pad, tracking) are mirrored by the editor's hit-testing (ui/…/shell/geometry.ts). */
const STYLES: Record<OverlayStyle, StyleSpec> = {
  // Boxed styles: a quiet, neutral contact shadow only — the solid box carries the contrast.
  pill: { weight: 600, line: 1.25, padX: 0.95, padY: 0.46, tracking: -0.008, shadow: { sigma: 0.26, dy: 0.08, alpha: 0.16 }, box: true },
  caption: { weight: 600, line: 1.3, padX: 0.62, padY: 0.34, tracking: -0.004, shadow: { sigma: 0.18, dy: 0.05, alpha: 0.1 }, box: true },
  // Box-less styles sit straight on the recording: a firm halo keeps any ink colour legible (see haloColor).
  title: { weight: 700, line: 1.12, padX: 0, padY: 0, tracking: -0.022, shadow: { sigma: 0.3, dy: 0.06, alpha: 0.5 }, box: false },
  plain: { weight: 600, line: 1.22, padX: 0, padY: 0, tracking: -0.01, shadow: { sigma: 0.22, dy: 0.05, alpha: 0.45 }, box: false },
};

/** Lines may use at most this fraction of the output width (box padding included). */
const MAX_WIDTH = 0.8;
/** Keep boxes at least this far (× short side) from the canvas edges. */
const EDGE_MARGIN = 0.02;
/** Upward slide distance during the appear animation (em). */
const SLIDE_EM = 0.4;

interface Prepared {
  font: string;
  px: number;
  tracking: string;
  lines: string[];
  lineH: number;
  padX: number;
  padY: number;
  capH: number;
  /** Box size (text block + padding). */
  bw: number;
  bh: number;
  radius: number;
  /** Margin around the box inside the sprite (room for the shadow). */
  margin: number;
}

interface Entry {
  text: string;
  size: number;
  style: OverlayStyle;
  color: string;
  background: string;
  outW: number;
  outH: number;
  fontEpoch: number;
  surface: Surface | null;
  prep: Prepared;
  lastUsed: number;
}

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const smoothstep = (t: number): number => t * t * (3 - 2 * t);
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

function specOf(style: OverlayStyle): StyleSpec {
  return STYLES[style] ?? STYLES.pill;
}

function setTracking(ctx: Ctx2D, value: string): void {
  if (supportsLetterSpacing(ctx)) (ctx as { letterSpacing: string }).letterSpacing = value;
}

/** Measure and wrap an overlay for an output size, using `ctx` for text metrics. */
function prepare(ctx: Ctx2D, o: TextOverlay, out: Size): Prepared {
  const spec = specOf(o.style);
  const size = Number.isFinite(o.size) ? o.size : 0.05;
  const px = Math.max(4, Math.min(out.h * 0.4, size * out.h));
  const font = fontString(spec.weight, px);
  const tracking = `${(spec.tracking * px).toFixed(2)}px`;
  ctx.font = font;
  setTracking(ctx, tracking);
  const padX = spec.padX * px;
  const padY = spec.padY * px;
  const lineH = spec.line * px;
  const maxText = Math.max(px * 2, out.w * MAX_WIDTH - 2 * padX);
  const lines = wrapText(ctx, o.text, maxText);
  let textW = 0;
  for (const l of lines) textW = Math.max(textW, ctx.measureText(l).width);
  const capH = capHeight(ctx, px);
  const bw = Math.ceil(textW + 2 * padX);
  const bh = Math.ceil(lines.length * lineH + 2 * padY);
  const radius = o.style === 'pill' ? Math.min(bh / 2, 1.05 * px) : o.style === 'caption' ? 0.3 * px : 0;
  const sh = spec.shadow;
  const margin = Math.ceil(sh ? 3 * sh.sigma * px + sh.dy * px + 2 : 2);
  setTracking(ctx, '0px');
  return { font, px, tracking, lines, lineH, padX, padY, capH, bw, bh, radius, margin };
}

/** Ink darker than this gets a light halo instead of a dark one (WCAG: equal contrast with black and white at ≈0.18). */
const DARK_INK_LUMINANCE = 0.18;

function isDarkInk(color: string): boolean {
  const c = parseColor(color);
  return !!c && c.a > 0 && luminance(c) < DARK_INK_LUMINANCE;
}

/** Halo behind box-less text: dark under light ink, light under dark ink, so the glyphs separate from any backdrop. */
export function haloColor(ink: string, alpha: number): string {
  return isDarkInk(ink) ? `rgba(255,255,255,${Math.min(1, alpha * 1.3)})` : `rgba(0,0,0,${alpha})`;
}

/** Paint a prepared overlay with its box's top-left at (bx, by). */
function paint(ctx: Ctx2D, o: TextOverlay, p: Prepared, bx: number, by: number): void {
  const spec = specOf(o.style);
  const sh = spec.shadow;
  if (spec.box) {
    if (sh) {
      ctx.shadowColor = `rgba(0,0,0,${sh.alpha})`;
      ctx.shadowBlur = 2 * sh.sigma * p.px;
      ctx.shadowOffsetY = sh.dy * p.px;
    }
    ctx.beginPath();
    roundRectPath(ctx, bx, by, p.bw, p.bh, p.radius);
    // Fallback for an unparsable colour (the assignment is ignored): near-black box, white ink.
    ctx.fillStyle = o.style === 'caption' ? 'rgba(0,0,0,0.72)' : '#111111';
    ctx.fillStyle = o.background;
    ctx.fill();
    ctx.shadowColor = 'rgba(0,0,0,0)';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  } else if (sh) {
    const dark = isDarkInk(o.color);
    ctx.shadowColor = haloColor(o.color, sh.alpha);
    ctx.shadowBlur = 2 * sh.sigma * p.px;
    // A light glow around dark ink reads as a halo, not a drop shadow: keep it centred.
    ctx.shadowOffsetY = dark ? 0 : sh.dy * p.px;
  }
  ctx.font = p.font;
  setTracking(ctx, p.tracking);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.fillStyle = o.color;
  const cx = bx + p.bw / 2;
  for (let i = 0; i < p.lines.length; i++) {
    // Optically centre the cap height within each line box.
    const baseline = by + p.padY + i * p.lineH + (p.lineH + p.capH) / 2;
    ctx.fillText(p.lines[i], cx, baseline);
  }
  ctx.shadowColor = 'rgba(0,0,0,0)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  setTracking(ctx, '0px');
  ctx.textAlign = 'left';
}

export class OverlayRenderer {
  private readonly cache = new Map<TextOverlay, Entry>();
  private frame = 0;
  private measure: Ctx2D | null | undefined;

  /** Draw the active overlays (identity transform expected). */
  draw(ctx: Ctx2D, active: ActiveOverlay[] | undefined, out: Size): void {
    this.frame++;
    if (!active || active.length === 0) return;
    const S = Math.min(out.w, out.h);
    const edge = EDGE_MARGIN * S;
    for (const a of active) {
      const o = a?.overlay;
      if (!o || typeof o.text !== 'string' || !o.text.trim()) continue;
      const t = clamp01(Number.isFinite(a.appear) ? a.appear : 1);
      if (t <= 0) continue;
      const e = this.entry(o, out, ctx);
      const p = e.prep;
      // Centre position, clamped so the box stays on screen.
      const px = Number.isFinite(o.position?.x) ? o.position.x : 0.5;
      const py = Number.isFinite(o.position?.y) ? o.position.y : 0.85;
      const cx = p.bw + 2 * edge >= out.w ? out.w / 2 : Math.min(out.w - edge - p.bw / 2, Math.max(edge + p.bw / 2, px * out.w));
      const cy = p.bh + 2 * edge >= out.h ? out.h / 2 : Math.min(out.h - edge - p.bh / 2, Math.max(edge + p.bh / 2, py * out.h));
      const slide = (1 - easeOutCubic(t)) * SLIDE_EM * p.px;
      const bx = Math.round(cx - p.bw / 2);
      const by = Math.round(cy - p.bh / 2 + slide);
      ctx.globalAlpha = smoothstep(t);
      if (e.surface) ctx.drawImage(e.surface, bx - p.margin, by - p.margin);
      else paint(ctx, o, p, bx, by);
      ctx.globalAlpha = 1;
    }
    if (this.cache.size > 32) this.evict();
  }

  private entry(o: TextOverlay, out: Size, ctx: Ctx2D): Entry {
    let e = this.cache.get(o);
    const ep = fontEpoch();
    if (
      e &&
      e.fontEpoch === ep &&
      e.text === o.text &&
      e.size === o.size &&
      e.style === o.style &&
      e.color === o.color &&
      e.background === o.background &&
      e.outW === out.w &&
      e.outH === out.h
    ) {
      e.lastUsed = this.frame;
      return e;
    }
    if (this.measure === undefined) this.measure = get2d(createCanvas(4, 4));
    const prep = prepare(this.measure ?? ctx, o, out);
    const surface = e?.surface ?? createCanvas(prep.bw + 2 * prep.margin, prep.bh + 2 * prep.margin);
    const sctx = get2d(surface);
    if (surface && sctx) {
      ensureSize(surface, prep.bw + 2 * prep.margin, prep.bh + 2 * prep.margin);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, surface.width, surface.height);
      paint(sctx, o, prep, prep.margin, prep.margin);
    }
    e = {
      text: o.text,
      size: o.size,
      style: o.style,
      color: o.color,
      background: o.background,
      outW: out.w,
      outH: out.h,
      fontEpoch: ep,
      surface: surface && sctx ? surface : null,
      prep,
      lastUsed: this.frame,
    };
    this.cache.set(o, e);
    return e;
  }

  /** Drop sprites not used during the last ~2 s of rendering. */
  private evict(): void {
    for (const [o, e] of this.cache) {
      if (this.frame - e.lastUsed > 120) {
        releaseCanvas(e.surface);
        this.cache.delete(o);
      }
    }
  }

  dispose(): void {
    for (const e of this.cache.values()) releaseCanvas(e.surface);
    this.cache.clear();
  }
}
