/**
 * Path helpers. Rounded rectangles use "continuous" (squircle-like) corners, as on macOS / iOS:
 * the curvature ramps up from the straight edge instead of jumping to 1/r, which reads noticeably
 * softer and more premium than a plain circular arc, especially on big cards.
 */
import type { Ctx2D } from './canvas';

/**
 * How far the smooth corner extends along each edge, relative to the nominal radius r.
 * A circular corner starts at r; ours starts at 1.6 r.
 */
const SMOOTH_EXTENT = 1.6;
/**
 * Distance of the Bézier control points from the corner, relative to the corner extent d.
 * Corner at the origin, edges along +x and +y: P0=(d,0) P1=(c,0) P2=(0,c) P3=(0,d) with c = 0.18 d.
 *  - Curve midpoint lies 0.125 d + 0.375 c = 0.308 r from the corner on each axis, vs 0.293 r for a
 *    circular arc, so the corner looks "the same size" as a radius-r rounded rect.
 *  - Endpoint curvature (2/3)·c/(d−c)² ≈ 0.11 / r (vs 1 / r for a circle): almost G2-continuous.
 */
const SMOOTH_CONTROL = 0.18;

/** Append a closed rounded-rect subpath with continuous corners. Caller handles beginPath/fill/clip. */
export function smoothRectPath(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  if (!(w > 0 && h > 0)) return;
  const d = Math.min(Math.max(0, r) * SMOOTH_EXTENT, w / 2, h / 2);
  if (!(d > 0.01)) {
    ctx.rect(x, y, w, h);
    return;
  }
  const c = d * SMOOTH_CONTROL;
  const r2 = x + w;
  const b2 = y + h;
  ctx.moveTo(x + d, y);
  ctx.lineTo(r2 - d, y);
  ctx.bezierCurveTo(r2 - c, y, r2, y + c, r2, y + d);
  ctx.lineTo(r2, b2 - d);
  ctx.bezierCurveTo(r2, b2 - c, r2 - c, b2, r2 - d, b2);
  ctx.lineTo(x + d, b2);
  ctx.bezierCurveTo(x + c, b2, x, b2 - c, x, b2 - d);
  ctx.lineTo(x, y + d);
  ctx.bezierCurveTo(x, y + c, x + c, y, x + d, y);
  ctx.closePath();
}

/** Plain circular-arc rounded rect (pills, small UI elements where a true semicircle end is wanted). */
export function roundRectPath(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  if (!(w > 0 && h > 0)) return;
  const rr = Math.min(Math.max(0, r), w / 2, h / 2);
  if (!(rr > 0.01)) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * Horizontal distance from a smooth-rect's side to its outline at depth `dy` into a corner
 * (0 outside the corner zone). Used to keep traffic lights clear of big radii.
 * Approximated with the circle of the same visual size (radius ≈ 1.05 r covers the squircle).
 */
export function cornerInset(r: number, dy: number): number {
  const rr = r * 1.05;
  if (!(rr > 0) || dy >= rr) return 0;
  const t = rr - Math.max(0, dy);
  return rr - Math.sqrt(Math.max(0, rr * rr - t * t));
}

/**
 * Four-point "glint" sparkle centred at (cx, cy) with outer radius R. Concave sides are quadratic
 * curves through a point at `pinch`·R from the centre on each diagonal.
 */
export function sparklePath(ctx: Ctx2D, cx: number, cy: number, R: number, pinch = 0.16): void {
  const k = R * pinch;
  ctx.moveTo(cx, cy - R);
  ctx.quadraticCurveTo(cx + k, cy - k, cx + R, cy);
  ctx.quadraticCurveTo(cx + k, cy + k, cx, cy + R);
  ctx.quadraticCurveTo(cx - k, cy + k, cx - R, cy);
  ctx.quadraticCurveTo(cx - k, cy - k, cx, cy - R);
  ctx.closePath();
}
