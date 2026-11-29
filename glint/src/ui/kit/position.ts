/**
 * Pure placement math for floating layers (tooltips, menus, popovers).
 * Places a box of size `floating` next to `anchor` on the preferred side, flips to the opposite side
 * when the preferred one lacks room (and the opposite has more), then shifts along the cross axis so the
 * box stays inside the viewport minus `padding`.
 */

export type Side = 'top' | 'bottom' | 'left' | 'right';
export type Align = 'start' | 'center' | 'end';

export interface AnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface PlacementOptions {
  side?: Side;
  align?: Align;
  /** Gap between anchor and floating box (px). */
  offset?: number;
  /** Minimum distance from the viewport edges (px). */
  padding?: number;
}

export interface Placement {
  x: number;
  y: number;
  side: Side;
  /** Max height that fits on the chosen side (for scrollable menus). */
  maxHeight: number;
}

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** Free space between the anchor and the viewport edge on `side`. */
function spaceOn(side: Side, a: AnchorRect, vp: Size, offset: number, padding: number): number {
  switch (side) {
    case 'top':
      return a.top - offset - padding;
    case 'bottom':
      return vp.height - (a.top + a.height) - offset - padding;
    case 'left':
      return a.left - offset - padding;
    case 'right':
      return vp.width - (a.left + a.width) - offset - padding;
  }
}

function alignStart(anchorStart: number, anchorSize: number, size: number, align: Align): number {
  if (align === 'start') return anchorStart;
  if (align === 'end') return anchorStart + anchorSize - size;
  return anchorStart + (anchorSize - size) / 2;
}

/** Clamps `v` into [lo, hi]; if the box is bigger than the viewport, pins it to `lo`. */
function shift(v: number, lo: number, hi: number): number {
  if (hi < lo) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

export function computePlacement(
  anchor: AnchorRect,
  floating: Size,
  viewport: Size,
  opts: PlacementOptions = {},
): Placement {
  const offset = opts.offset ?? 6;
  const padding = opts.padding ?? 8;
  const align = opts.align ?? 'center';
  let side = opts.side ?? 'bottom';

  const vertical = side === 'top' || side === 'bottom';
  const needed = vertical ? floating.height : floating.width;
  const here = spaceOn(side, anchor, viewport, offset, padding);
  if (here < needed) {
    const there = spaceOn(OPPOSITE[side], anchor, viewport, offset, padding);
    if (there > here) side = OPPOSITE[side];
  }

  let x: number;
  let y: number;
  if (side === 'top' || side === 'bottom') {
    y = side === 'top' ? anchor.top - offset - floating.height : anchor.top + anchor.height + offset;
    x = alignStart(anchor.left, anchor.width, floating.width, align);
    x = shift(x, padding, viewport.width - padding - floating.width);
  } else {
    x = side === 'left' ? anchor.left - offset - floating.width : anchor.left + anchor.width + offset;
    y = alignStart(anchor.top, anchor.height, floating.height, align);
    y = shift(y, padding, viewport.height - padding - floating.height);
  }

  const maxHeight =
    side === 'top' || side === 'bottom'
      ? Math.max(0, spaceOn(side, anchor, viewport, offset, padding))
      : Math.max(0, viewport.height - padding * 2);

  if (side === 'top' && y < padding) y = padding;
  if (side === 'bottom' && y + floating.height > viewport.height - padding) {
    // Not enough room anywhere: keep it on screen (the content will scroll via maxHeight).
    y = Math.max(padding, Math.min(y, viewport.height - padding - Math.min(floating.height, maxHeight)));
  }

  return { x: Math.round(x), y: Math.round(y), side, maxHeight: Math.floor(maxHeight) };
}
