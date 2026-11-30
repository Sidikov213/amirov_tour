/**
 * Keeps text overlays legible when their style or backdrop changes: the two "default inks" (white and
 * near-black, the colours the quick styles use) are swapped for whichever contrasts better with what
 * is under the glyphs. Box styles look at their background colour; box-less styles ('title',
 * 'plain') look at the screen recording itself, via a tiny frame at the overlay's time. A colour the
 * user picked themselves is never touched.
 */
import { parseColor } from '../../../../kit';
import { luminance } from '../../../../kit/color';
import { useEditor } from '../../../../../state/editorStore';
import { makeThumbnail } from '../../../../../core/media/media';
import { clamp } from '../../../../../core/ids';
import { outputToSourceTime } from '../../../../../core/timeline';
import type { Point, Rect, TextOverlay } from '../../../../../core/types';

export const INK_LIGHT = '#ffffff';
export const INK_DARK = '#111111';
/** v1's near-black ink: still a default ink in older projects. */
const LEGACY_INK_DARK = '#111118';

/** Relative luminance above which dark ink out-contrasts white (equal WCAG contrast at ≈0.19). */
const DARK_INK_ABOVE = 0.19;
/** A backdrop more transparent than this does not decide the ink: the content behind it does. */
const OPAQUE_ENOUGH = 0.5;

const isDefaultInk = (c: string): boolean => {
  const v = c.trim().toLowerCase();
  return v === INK_LIGHT || v === '#fff' || v === INK_DARK || v === LEGACY_INK_DARK;
};

const inkFor = (lum: number): string => (lum > DARK_INK_ABOVE ? INK_DARK : INK_LIGHT);

/** Mean relative luminance of the screen frame at `time` around content point `at` (null if unreadable). */
async function contentLuminance(blob: Blob, time: number, at: Point, crop: Rect | null): Promise<number | null> {
  const url = await makeThumbnail(blob, 'video', time, 96);
  const img = new Image();
  img.src = url;
  await img.decode();
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  // The overlay position is in output space; the content fills most of it, so treat it as a content
  // point (through the crop) and average a band about as wide as a title around it.
  const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const cx = c.x + clamp(at.x, 0, 1) * c.w;
  const cy = c.y + clamp(at.y, 0, 1) * c.h;
  const x0 = Math.floor(clamp(cx - 0.3 * c.w, 0, 1) * w);
  const x1 = Math.ceil(clamp(cx + 0.3 * c.w, 0, 1) * w);
  const y0 = Math.floor(clamp(cy - 0.1 * c.h, 0, 1) * h);
  const y1 = Math.ceil(clamp(cy + 0.1 * c.h, 0, 1) * h);
  if (x1 <= x0 || y1 <= y0) return null;
  const px = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += luminance({ r: px[i], g: px[i + 1], b: px[i + 2], a: 1 });
  return sum / (px.length / 4);
}

/**
 * Re-pick the ink of overlay `id` if it still uses a default ink. Box styles resolve at once; box-less
 * ones after a frame is read (skipped if the user changed the overlay in the meantime). Never records
 * its own undo step: it rides on the edit that triggered it.
 */
export function fitInk(id: string): void {
  const s = useEditor.getState();
  const o = s.project?.overlays.find((x) => x.id === id);
  if (!s.project || !o || !isDefaultInk(o.color)) return;
  const apply = (from: TextOverlay, ink: string) => {
    const cur = useEditor.getState().project?.overlays.find((x) => x.id === id);
    if (cur && cur.color === from.color && cur.style === from.style && cur.background === from.background && ink !== cur.color) {
      useEditor.getState().updateOverlay(id, { color: ink }, { history: false });
    }
  };
  const bg = o.style === 'pill' || o.style === 'caption' ? parseColor(o.background) : null;
  if (bg && bg.a >= OPAQUE_ENOUGH) {
    apply(o, inkFor(luminance(bg)));
    return;
  }
  const blob = s.media?.screen;
  if (!blob || s.project.kind !== 'video') return;
  const mid = o.start + Math.min(0.5, (o.end - o.start) / 2);
  const time = outputToSourceTime(s.project.clips, mid);
  if (!Number.isFinite(time)) return;
  contentLuminance(blob, time, o.position, s.project.settings.crop)
    .then((lum) => lum != null && apply(o, inkFor(lum)))
    .catch(() => {
      /* no frame: keep the colour */
    });
}
