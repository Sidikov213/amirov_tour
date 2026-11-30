/**
 * Canvas drawing for the ruler and the video track (filmstrip + waveform). Contexts arrive already
 * transformed to content coordinates (see canvasLayer.ts).
 */
import { clampSpeed, clipOutputDuration, formatTime } from '../../../../core/timeline';
import type { Clip, Rect } from '../../../../core/types';
import type { CanvasColors, CanvasWindow } from './canvasLayer';
import { frameAt, peakIn, type Filmstrip, type Waveform } from './mediaCache';
import { CLIP_GAP, X0, type HoldState } from './view';

// ---------------------------------------------------------------------------
// Ruler
// ---------------------------------------------------------------------------

/** Major step (s) → allowed minor subdivisions, finest first. */
const STEPS: [number, number[]][] = [
  [0.1, [2]],
  [0.2, [2]],
  [0.5, [5]],
  [1, [5, 2]],
  [2, [4, 2]],
  [5, [5]],
  [10, [5, 2]],
  [15, [3]],
  [30, [6, 3]],
  [60, [6, 4, 2]],
  [120, [4, 2]],
  [300, [5]],
  [600, [5, 2]],
  [900, [3]],
  [1800, [6, 3]],
  [3600, [6, 4, 2]],
];
const MIN_MINOR_PX = 7;

export interface RulerStyle {
  text: string;
  tick: string;
  tickMajor: string;
  font: string;
}

export function pickRulerStep(pps: number, labelPx: (tenths: boolean) => number): { major: number; minor: number | null } {
  for (const [major, divs] of STEPS) {
    const need = labelPx(major < 1);
    if (major * pps >= need) {
      const d = divs.find((n) => (major * pps) / n >= MIN_MINOR_PX);
      return { major, minor: d ? major / d : null };
    }
  }
  return { major: 3600, minor: null };
}

/** Tick label offset: clears the playhead cap (13px wide, centred on the tick) parked on a tick, e.g. 0:00. */
const LABEL_DX = 8;

/** Horizontal span (content px) the playhead's timecode tag covers: tick labels under it are skipped. */
export interface RulerMask {
  x0: number;
  x1: number;
}

/** What the last drawRuler call used: enough to tell, without drawing, which labels a mask hides. */
export interface RulerDrawInfo {
  major: number;
  /** Width of a tick label (mono digits: all labels of a ruler are as wide). */
  labelW: number;
}

/** Indices of the tick labels (times j·major) that `mask` hides, as a key ("" when none). */
export function maskedLabels(info: RulerDrawInfo, pps: number, mask: RulerMask | null): string {
  if (!mask || !(info.major > 0) || !(pps > 0)) return '';
  const step = info.major * pps;
  const a = Math.max(0, Math.ceil((mask.x0 - LABEL_DX - info.labelW - X0) / step));
  const b = Math.floor((mask.x1 - LABEL_DX - X0) / step);
  return a <= b ? `${a}:${b}` : '';
}

export function drawRuler(
  ctx: CanvasRenderingContext2D,
  win: CanvasWindow,
  pps: number,
  duration: number,
  st: RulerStyle,
  mask?: RulerMask | null,
): RulerDrawInfo {
  const h = win.h;
  ctx.font = `400 10px ${st.font}`;
  ctx.textBaseline = 'alphabetic';
  // Widest plausible label at this duration + breathing room → labels can never overlap.
  const sample = (tenths: boolean) => ctx.measureText(formatTime(Math.max(duration, 59), tenths)).width + 40;
  const { major, minor } = pickRulerStep(pps, sample);
  const t0 = Math.max(0, (win.x - X0) / pps - major);
  const t1 = Math.min(duration, (win.x + win.w - X0) / pps + major);

  if (minor) {
    ctx.fillStyle = st.tick;
    const i0 = Math.ceil(t0 / minor);
    const i1 = Math.floor(t1 / minor);
    const ratio = Math.round(major / minor);
    for (let i = i0; i <= i1; i++) {
      if (i % ratio === 0) continue;
      const x = Math.round(X0 + i * minor * pps) - 0.5;
      ctx.fillRect(x, h - 5, 1, 5);
    }
  }
  ctx.fillStyle = st.tickMajor;
  const j0 = Math.ceil(t0 / major);
  const j1 = Math.floor(t1 / major);
  for (let j = j0; j <= j1; j++) {
    const t = j * major;
    const x = Math.round(X0 + t * pps) - 0.5;
    ctx.fillRect(x, h - 9, 1, 9);
  }
  ctx.fillStyle = st.text;
  const labelW = ctx.measureText(formatTime(Math.max(0, j1) * major, major < 1)).width;
  const hidden = maskedLabels({ major, labelW }, pps, mask ?? null);
  const [ha, hb] = hidden ? hidden.split(':').map(Number) : [1, 0];
  for (let j = j0; j <= j1; j++) {
    // A label under the playhead's timecode tag would peek out around it: skip it.
    if (j >= ha && j <= hb) continue;
    const t = j * major;
    const x = Math.round(X0 + t * pps);
    const label = formatTime(t, major < 1);
    // Low in the ruler: the top strip stays free for the playhead's timecode flag.
    ctx.fillText(label, x + LABEL_DX, h - 7);
  }
  // End-of-video marker.
  const ex = Math.round(X0 + duration * pps) - 0.5;
  if (ex >= win.x && ex <= win.x + win.w) {
    ctx.fillStyle = st.tickMajor;
    ctx.fillRect(ex, h - 14, 1, 14);
  }
  return { major, labelW };
}

// ---------------------------------------------------------------------------
// Video track
// ---------------------------------------------------------------------------

export interface VideoDrawInput {
  clips: Clip[];
  starts: number[];
  pps: number;
  height: number;
  /** Height of the filmstrip area (the waveform fills the rest). */
  filmH: number;
  film: Filmstrip | null;
  wave: Waveform | null;
  showWave: boolean;
  /** Source pixel size and normalized crop (the filmstrip shows what the video shows). */
  srcW: number;
  srcH: number;
  crop: Rect | null;
  audioDimmed: (c: Clip) => boolean;
  hold: HoldState | null;
  colors: CanvasColors;
}

const RADIUS = 4;

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rr);
}

interface Strip {
  /** Left edge of the drawn region (content px) and its width. */
  x: number;
  w: number;
  /** Maps a local x (0..w) to a source time. */
  srcAt: (lx: number) => number;
  /** Source seconds per css px (for the waveform buckets). */
  srcPerPx: number;
}

function drawFilmstrip(ctx: CanvasRenderingContext2D, win: CanvasWindow, s: Strip, d: VideoDrawInput): void {
  const fh = d.filmH;
  const cw = d.crop ? d.crop.w * d.srcW : d.srcW;
  const ch = d.crop ? d.crop.h * d.srcH : d.srcH;
  const aspect = cw > 0 && ch > 0 ? cw / ch : 16 / 9;
  const tw = Math.max(12, fh * aspect);
  const visA = Math.max(s.x, win.x);
  const visB = Math.min(s.x + s.w, win.x + win.w);
  if (visB <= visA) return;
  const k0 = Math.max(0, Math.floor((visA - s.x) / tw));
  const k1 = Math.ceil((visB - s.x) / tw);
  const film = d.film;
  for (let k = k0; k < k1; k++) {
    const tx = s.x + k * tw;
    const center = Math.min(s.w - 0.5, k * tw + tw / 2);
    const bmp = film ? frameAt(film, s.srcAt(center)) : null;
    if (bmp) {
      const sx = d.crop ? d.crop.x * bmp.width : 0;
      const sy = d.crop ? d.crop.y * bmp.height : 0;
      const sw = d.crop ? d.crop.w * bmp.width : bmp.width;
      const sh = d.crop ? d.crop.h * bmp.height : bmp.height;
      ctx.drawImage(bmp, sx, sy, sw, sh, tx, 0, tw, fh);
    } else {
      ctx.fillStyle = d.colors.frameEmpty;
      ctx.fillRect(tx + 0.5, 0, tw - 1, fh);
    }
    // Hairline between frames: reads as film without being busy.
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(tx + tw - 0.5, 0, 1, fh);
  }
}

function drawWaveform(ctx: CanvasRenderingContext2D, win: CanvasWindow, s: Strip, d: VideoDrawInput, dimmed: boolean): void {
  const y0 = d.filmH;
  const wh = d.height - d.filmH;
  ctx.fillStyle = d.colors.waveBg;
  ctx.fillRect(s.x, y0, s.w, wh);
  const mid = y0 + wh / 2;
  const wave = d.wave;
  ctx.fillStyle = dimmed ? d.colors.waveMuted : d.colors.wave;
  if (!wave || wave.status !== 'ready') {
    ctx.fillRect(Math.max(s.x, win.x), mid - 0.5, Math.min(s.w, win.w), 1);
    return;
  }
  const bar = 2;
  const pitch = 3;
  const visA = Math.max(s.x, win.x);
  const visB = Math.min(s.x + s.w, win.x + win.w);
  const amp = (wh - 6) / 2;
  const startK = Math.floor((visA - s.x) / pitch);
  for (let lx = startK * pitch; s.x + lx < visB; lx += pitch) {
    const a = s.srcAt(lx);
    const b = a + s.srcPerPx * pitch;
    const p = peakIn(wave, Math.min(a, b), Math.max(a, b));
    const hh = Math.max(0.5, p * amp);
    ctx.fillRect(s.x + lx, mid - hh, bar, hh * 2);
  }
}

export function drawVideoTrack(ctx: CanvasRenderingContext2D, win: CanvasWindow, d: VideoDrawInput): void {
  const { clips, starts, pps, height } = d;
  const hold = d.hold;
  const holdPx = hold ? hold.sec * pps : 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const speed = clampSpeed(c.speed);
    const shift = hold && i >= hold.fromClip ? holdPx : 0;
    const ox = X0 + starts[i] * pps + shift;
    const w = clipOutputDuration(c) * pps;
    const bx = ox + CLIP_GAP / 2;
    const bw = Math.max(1, w - CLIP_GAP);
    if (bx > win.x + win.w || bx + bw < win.x) continue;
    const strip: Strip = {
      x: bx,
      w: bw,
      srcAt: (lx) => c.sourceStart + ((lx + CLIP_GAP / 2) / pps) * speed,
      srcPerPx: speed / pps,
    };
    ctx.save();
    roundRectPath(ctx, bx, 0, bw, height, RADIUS);
    ctx.clip();
    ctx.fillStyle = d.colors.clip;
    ctx.fillRect(bx, 0, bw, height);
    drawFilmstrip(ctx, win, strip, d);
    if (d.showWave) drawWaveform(ctx, win, strip, d, d.audioDimmed(c));
    ctx.restore();
  }

  // Ghost of the material a trim is removing: dimmed frames, hatched, collapsing on release.
  const g = hold?.ghost;
  if (hold && g && holdPx > 0.5) {
    const gx = X0 + g.at * pps;
    const gw = holdPx;
    if (gx < win.x + win.w && gx + gw > win.x) {
      const srcLen = g.srcEnd - g.srcStart;
      const strip: Strip = {
        x: gx,
        w: gw,
        srcAt: (lx) => g.srcStart + (lx / gw) * srcLen,
        srcPerPx: srcLen / gw,
      };
      ctx.save();
      roundRectPath(ctx, gx + 1, 0, Math.max(1, gw - 2), height, RADIUS);
      ctx.clip();
      ctx.globalAlpha = 0.3;
      drawFilmstrip(ctx, win, strip, d);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(10,10,15,0.45)';
      ctx.fillRect(gx, 0, gw, height);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      for (let x = gx - height; x < gx + gw + height; x += 14) {
        ctx.moveTo(x, height);
        ctx.lineTo(x + height, 0);
      }
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = d.colors.ghostEdge;
      ctx.lineWidth = 1;
      roundRectPath(ctx, gx + 1.5, 0.5, Math.max(1, gw - 3), height - 1, RADIUS);
      ctx.stroke();
      ctx.restore();
    }
  }
}
