/** Readouts of the hero monitor bar (pure, so they can be unit-tested). */

const pad2 = (n: number): string => (n < 10 ? '0' : '') + n;

/** SMPTE-style timecode HH:MM:SS:FF of a time in seconds at `fps` frames per second. */
export function timecode(t: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps) || 30);
  const total = Number.isFinite(t) ? Math.max(0, t) : 0;
  const s = Math.floor(total);
  const f = Math.min(rate - 1, Math.floor((total - s) * rate));
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}:${pad2(f)}`;
}

/** Camera zoom as people read it while it moves: one decimal, "1.8×". */
export function zoomText(z: number): string {
  const v = Number.isFinite(z) && z > 0 ? z : 1;
  return `${(Math.round(v * 10) / 10).toFixed(1)}×`;
}
