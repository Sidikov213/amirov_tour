/**
 * Re-expressing content-space points when the crop changes.
 *
 * Zoom focus points and follow tracks live in CONTENT space (normalized coordinates of the source
 * AFTER crop, see core/types.ts). When the crop changes, the same numbers would point at different
 * pixels, so they are converted old content → source → new content. Points that fall outside the
 * new crop are clamped to its edge (the closest content that is still visible).
 */
import type { FocusKey, Point, Rect, ZoomSegment } from './types';
import { clamp } from './ids';

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };

function cropOrFull(c: Rect | null | undefined): Rect {
  return c && c.w > 0 && c.h > 0 ? c : FULL;
}

export function sameCrop(a: Rect | null | undefined, b: Rect | null | undefined): boolean {
  const p = cropOrFull(a);
  const q = cropOrFull(b);
  return p.x === q.x && p.y === q.y && p.w === q.w && p.h === q.h;
}

/** Content point under crop `from` → content point under crop `to` (null = full frame). */
export function remapPointForCrop(pt: Point, from: Rect | null | undefined, to: Rect | null | undefined): Point {
  const a = cropOrFull(from);
  const b = cropOrFull(to);
  const x = clamp((a.x + pt.x * a.w - b.x) / b.w, 0, 1);
  const y = clamp((a.y + pt.y * a.h - b.y) / b.h, 0, 1);
  return x === pt.x && y === pt.y ? pt : { x, y };
}

/**
 * Remap every zoom's focus and track keys from crop `from` to crop `to`, so the zooms keep aiming at
 * the same on-screen content. Returns `zooms` itself when the crops are equal or nothing moved.
 */
export function remapZoomsForCrop(zooms: ZoomSegment[], from: Rect | null | undefined, to: Rect | null | undefined): ZoomSegment[] {
  if (sameCrop(from, to) || zooms.length === 0) return zooms;
  let changed = false;
  const out = zooms.map((z) => {
    const focus = z.focus ? remapPointForCrop(z.focus, from, to) : z.focus;
    let track: FocusKey[] | undefined = z.track;
    if (Array.isArray(z.track)) {
      let moved = false;
      const next = z.track.map((k) => {
        const p = remapPointForCrop(k, from, to);
        if (p === k) return k;
        moved = true;
        return { ...k, x: p.x, y: p.y };
      });
      if (moved) track = next;
    }
    if (focus === z.focus && track === z.track) return z;
    changed = true;
    const next: ZoomSegment = { ...z, focus };
    if (track) next.track = track;
    return next;
  });
  return changed ? out : zooms;
}
