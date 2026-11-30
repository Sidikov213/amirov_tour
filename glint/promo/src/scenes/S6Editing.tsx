// S6 · Editing (634–770) — camera/cursor-flyover over the real editor (PageCam) + ui-entrance/draw-svg-trace.
// Wide (editor fitted to width) → the camera flies along the timeline to three stations, one per spoken verb:
// «Обрезаете» → the real «Разрезать» (split) tool in the timeline toolbar; «ускоряете» → the «2×» badge on
// clip 2 (a real ~700 px camera move away); «подписи» → the text track block «Смотрите сюда». Card rules kept: cursor leads (starts 2 f earlier, arrives ~6 f before the
// camera settles, light arc), camera uses bezier(.55,0,.18,1) with an ~8 % hop between stations and speed blur
// (amount .09, ≤8 px). At each station a hand-drawn loop (pen head, in-out, closing flash) is traced around the
// target in the glint gradient, in page space so it rides with the camera.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import layout from '../../public/pages/layout.json';
import { C } from '../theme';
import { EASE, Grain, SpeedBlur, Vignette, alpha, bezier, mix, ramp } from '../lib/polish';
import { Cam, PageLayer, toScreen } from '../lib/PageCam';
import { Cursor } from '../components/Cursor';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s6.from;
const L = (w: string) => cue(w, F0) - F0;
const ED = layout['editor-ru.png'];
const ANCHOR = { x: 540, y: 990 };

// targets (CSS px)
const SPLIT = { x: ED.splitTool.x + ED.splitTool.w / 2, y: ED.splitTool.y + ED.splitTool.h / 2 };
const EDITOR_EDGE = '#111118'; // the editor's own left-column colour (surface 1): continues the page past x = 0
const SPEED = { x: ED.speedBadge2x.x + ED.speedBadge2x.w / 2, y: ED.speedBadge2x.y + ED.speedBadge2x.h / 2 };
const TEXT = { x: ED.textTrackBlock.x + ED.textTrackBlock.w / 2, y: ED.textTrackBlock.y + ED.textTrackBlock.h / 2 };

const CAM_EASE = bezier(0.55, 0, 0.18, 1);
const FLIGHT = 16;
// stations: camera arrives ~2 f before the verb is spoken
const STATIONS = [
  { cam: { cx: 720, cy: 470, zoom: 0.75 }, at: 0, fl: FLIGHT },
  // wide at f0 → lands on «Разрезать» on «Обрезаете», holds through «лишнее»
  { cam: { cx: SPLIT.x + 110, cy: 760, zoom: 2.1 }, at: 12, fl: 12 },
  // a real ~700 px move to the «2×» badge, arriving just before «ускоряете»
  { cam: { cx: SPEED.x + 24, cy: 770, zoom: 2.75 }, at: L('ускоряете') - 2, fl: 14 },
  { cam: { cx: TEXT.x + 10, cy: 800, zoom: 2.15 }, at: L('добавляете') + 4, fl: FLIGHT },
];

const camAt = (f: number): Cam => {
  let { cx, cy, zoom } = STATIONS[0].cam;
  let hop = 0;
  for (let k = 1; k < STATIONS.length; k++) {
    const st = STATIONS[k];
    const u = ramp(f, st.at - st.fl, st.fl, CAM_EASE);
    cx = mix(cx, st.cam.cx, u);
    cy = mix(cy, st.cam.cy, u);
    zoom = Math.exp(mix(Math.log(zoom), Math.log(st.cam.zoom), u));
    if (k > 1 && u > 0 && u < 1) hop = 0.08 * Math.sin(Math.PI * u);
  }
  zoom *= (1 - hop) * (1 + 0.012 * ramp(f, STATIONS[3].at, 40, EASE.smooth));
  return { cx, cy, zoom };
};

// cursor (page space): leads the camera — leaves 2 f earlier on a 16 f swift arc
const CUR_TARGETS = [
  { x: 560, y: 520 },
  { x: SPLIT.x + 30, y: SPLIT.y + 16 },
  { x: SPEED.x + 24, y: SPEED.y + 22 },
  { x: TEXT.x + 120, y: TEXT.y + 6 },
];
const cursorAt = (f: number) => {
  let { x, y } = CUR_TARGETS[0];
  for (let k = 1; k < STATIONS.length; k++) {
    const u = ramp(f, STATIONS[k].at - STATIONS[k].fl - 2, STATIONS[k].fl, EASE.swift);
    const to = CUR_TARGETS[k];
    const dx = to.x - x, dy = to.y - y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const bow = Math.sin(Math.PI * u) * Math.min(40, len * 0.12);
    const nx = mix(x, to.x, u) + (-dy / len) * bow;
    const ny = mix(y, to.y, u) + (dx / len) * bow;
    x = nx;
    y = ny;
  }
  return { x, y };
};

// hand-drawn loop around a target (page space): a slightly wobbly ellipse that overshoots its start
const loopPath = (cx: number, cy: number, rx: number, ry: number, seed: number) => {
  const pts: string[] = [];
  const N = 72;
  const start = -2.1 + seed * 0.4;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = start + t * Math.PI * 2 * 1.1; // 10 % overlap past the start, like a pen loop
    const wob = 1 + 0.045 * Math.sin(3 * a + seed * 2.1) + 0.02 * Math.sin(5 * a + seed);
    const drift = 1 + 0.06 * t; // the loop opens up slightly as the pen comes round
    const x = cx + Math.cos(a) * rx * wob * drift;
    const y = cy + Math.sin(a) * ry * wob * drift - 0.08 * ry * t;
    pts.push(`${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return pts.join(' ');
};

const LOOPS = [
  { d: loopPath(SPLIT.x + 2, SPLIT.y, 66, 24, 1), at: 7, draw: 15 }, // closes before the camera leaves (24)
  { d: loopPath(SPEED.x + 1, SPEED.y, 30, 22, 2), at: L('ускоряете') + 1 },
  { d: loopPath(TEXT.x, TEXT.y, 214, 30, 3), at: L('подписи') - 6 },
];
const DRAW = 22;

const Loop: React.FC<{ d: string; at: number; draw?: number; until: number; frame: number; zoom: number; id: string }> = ({ d, at, draw = DRAW, until, frame, zoom, id }) => {
  if (frame < at) return null;
  const fade = 1 - ramp(frame, until, 6, EASE.out); // the previous loop clears as the next one starts
  if (fade <= 0.001) return null;
  const p = ramp(frame, at, draw, (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2));
  const close = at + draw;
  const flash = frame < close + 2 ? ramp(frame, close, 2, EASE.linear) : 1 - ramp(frame, close + 2, 6, EASE.out);
  const w = (5 + 2.5 * flash) / zoom; // constant on screen
  const penOp = p > 0.01 && p < 0.985 ? 1 : 0;
  return (
    <svg style={{ position: 'absolute', left: 0, top: 0, width: 1440, height: 900, overflow: 'visible', opacity: fade }} viewBox="0 0 1440 900">
      <defs>
        <linearGradient id={`lg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={C.gold} />
          <stop offset="0.52" stopColor={C.coral} />
          <stop offset="1" stopColor={C.violet} />
        </linearGradient>
      </defs>
      <path d={d} fill="none" stroke={alpha('#000000', 0.45)} strokeWidth={w + 3 / zoom} strokeLinecap="round" strokeLinejoin="round"
        pathLength={1} strokeDasharray="1" strokeDashoffset={1 - p} />
      <path d={d} fill="none" stroke={`url(#lg-${id})`} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"
        pathLength={1} strokeDasharray="1" strokeDashoffset={1 - p} style={{ filter: flash > 0.05 ? `drop-shadow(0 0 ${(6 * flash) / zoom}px ${alpha(C.gold, 0.8)})` : undefined }} />
      {penOp > 0 && (
        <path d={d} fill="none" stroke="#FFF1E0" strokeWidth={w * 1.5} strokeLinecap="round" pathLength={1}
          strokeDasharray="0.012 0.988" strokeDashoffset={0.012 - p} />
      )}
    </svg>
  );
};

export const S6Editing: React.FC = () => {
  const frame = useCurrentFrame();
  const cam = camAt(frame);
  const a = toScreen(camAt(frame + 0.5), { x: 720, y: 450 }, ANCHOR);
  const b = toScreen(camAt(frame - 0.5), { x: 720, y: 450 }, ANCHOR);
  const cur = toScreen(cam, cursorAt(frame), ANCHOR);
  const intro = ramp(frame, 0, 8, EASE.out);

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      <SpeedBlur vx={a.x - b.x} vy={a.y - b.y} amount={0.09} max={8}>
        <PageLayer src="pages/editor-ru.png" pageW={1440} pageH={900} cam={cam} anchor={ANCHOR}>
          {/* the editor continues past its left edge (the split tool sits at x 8) — hairlines fade into it */}
          <div style={{ position: 'absolute', left: -600, top: 0, width: 600, height: 900, background: EDITOR_EDGE }} />
          <div style={{ position: 'absolute', left: 0, top: 0, width: 6, height: 900, background: `linear-gradient(90deg, ${EDITOR_EDGE}, ${alpha(EDITOR_EDGE, 0)})` }} />
          <div style={{ position: 'absolute', left: -600, right: 0, top: 0, height: 50, background: `linear-gradient(${C.bg}, ${alpha(C.bg, 0)})` }} />
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 30, background: `linear-gradient(${alpha(C.bg, 0)}, ${C.bg})` }} />
          {LOOPS.map((l, i) => (
            <Loop key={i} d={l.d} at={l.at} draw={(l as { draw?: number }).draw} until={LOOPS[i + 1]?.at ?? 1e9} frame={frame} zoom={cam.zoom} id={`s6-${i}`} />
          ))}
        </PageLayer>
      </SpeedBlur>
      <Cursor x={cur.x} y={cur.y} size={48} opacity={intro} />
      <Vignette strength={0.35} inner={0.5} cy={0.45} />
      <Grain opacity={0.035} />
    </AbsoluteFill>
  );
};
