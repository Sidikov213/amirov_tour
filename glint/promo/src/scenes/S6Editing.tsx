// S6 · Editing (634–770) — camera/cursor-flyover over the real editor (PageCam) + ui-entrance/draw-svg-trace.
// Wide (editor fitted to width) → the camera flies along the timeline to three stations, one per spoken verb:
// «Обрезаете» → the real «Разрезать» (split) tool in the timeline toolbar; «ускоряете» → the «2×» badge on
// clip 2 (a real ~700 px camera move away); «подписи» → the text track block «Смотрите сюда». Card rules kept: cursor leads (starts 2 f earlier, arrives ~6 f before the
// camera settles, light arc), camera uses bezier(.55,0,.18,1) with an ~8 % hop between stations and speed blur
// (amount .09, ≤8 px). At each station a loop (pen head, in-out) is traced around the target in solid Signal
// blue (design v2: selection/focus — no gradient, no glow, no flash), in page space so it rides with the camera.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import layout from '../../public/pages/layout.json';
import { C } from '../theme';
import { EASE, SpeedBlur, bezier, mix, ramp } from '../lib/polish';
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
// v2 editor's x = 0 column, top to bottom (CSS px): top bar, stage, timeline panel rows with 1 px hairlines
const EDGE_BANDS = [
  { y: 0, h: 47, c: C.panel }, { y: 47, h: 1, c: C.line }, { y: 48, h: 588, c: C.bg }, { y: 636, h: 1, c: C.line },
  { y: 637, h: 43, c: C.panel }, { y: 680, h: 1, c: C.line }, { y: 681, h: 39, c: C.panel }, { y: 720, h: 1, c: C.line },
  { y: 721, h: 25, c: C.panel }, { y: 746, h: 1, c: C.line }, { y: 747, h: 153, c: C.panel },
];
const SPEED = { x: ED.speedBadge2x.x + ED.speedBadge2x.w / 2, y: ED.speedBadge2x.y + ED.speedBadge2x.h / 2 };
const TEXT = { x: ED.textTrackBlock.x + ED.textTrackBlock.w / 2, y: ED.textTrackBlock.y + ED.textTrackBlock.h / 2 };

const CAM_EASE = bezier(0.55, 0, 0.18, 1);
const FLIGHT = 16;
// stations: camera arrives ~2 f before the verb is spoken
const STATIONS = [
  { cam: { cx: 720, cy: 470, zoom: 0.75 }, at: 0, fl: FLIGHT },
  // wide at f0 → lands on «Разрезать» on «Обрезаете», holds through «лишнее»
  // (framed 40 CSS px further left than centred so the preview's text callout at the right edge is fully out of
  // frame instead of a cropped «Д» fragment)
  { cam: { cx: SPLIT.x + 70, cy: 760, zoom: 2.1 }, at: 12, fl: 12 },
  // a real ~700 px move to the «2×» badge, arriving just before «ускоряете»
  // (cx + 36: the preview canvas's right edge sits ≈ 20 px outside the frame — no light sliver on the left edge)
  { cam: { cx: SPEED.x + 36, cy: 770, zoom: 2.75 }, at: L('ускоряете') - 2, fl: 14 },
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
  { x: TEXT.x + ED.textTrackBlock.w / 2 - 20, y: TEXT.y + 6 },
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
    const wob = 1 + 0.02 * Math.sin(3 * a + seed * 2.1) + 0.008 * Math.sin(5 * a + seed); // a steady hand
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
  { d: loopPath(TEXT.x, TEXT.y, ED.textTrackBlock.w / 2 + 30, 30, 3), at: L('подписи') - 6 },
];
const DRAW = 22;

const TRACE = C.signal;

const Loop: React.FC<{ d: string; at: number; draw?: number; until: number; frame: number; zoom: number }> = ({ d, at, draw = DRAW, until, frame, zoom }) => {
  if (frame < at) return null;
  const fade = 1 - ramp(frame, until, 6, EASE.out); // the previous loop clears as the next one starts
  if (fade <= 0.001) return null;
  const p = ramp(frame, at, draw, (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2));
  const w = 4.5 / zoom; // constant on screen
  const penOp = p > 0.01 && p < 0.985 ? 1 : 0;
  return (
    <svg style={{ position: 'absolute', left: 0, top: 0, width: 1440, height: 900, overflow: 'visible', opacity: fade }} viewBox="0 0 1440 900">
      <path d={d} fill="none" stroke={TRACE} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"
        pathLength={1} strokeDasharray="1" strokeDashoffset={1 - p} />
      {penOp > 0 && (
        <path d={d} fill="none" stroke={TRACE} strokeWidth={w * 1.9} strokeLinecap="round" pathLength={1}
          strokeDasharray="0.001 0.999" strokeDashoffset={0.001 - p} />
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
          {/* the editor continues past its left edge (the split tool sits at x 8): its own bands and hairlines,
              measured on the v2 screenshot's x = 0 column, extended to the left */}
          {EDGE_BANDS.map((b, i) => (
            <div key={i} style={{ position: 'absolute', left: -600, width: 600, top: b.y, height: b.h, background: b.c }} />
          ))}
          {/* …and the timeline panel continues below the page's bottom edge (no step to the stage colour) */}
          <div style={{ position: 'absolute', left: -600, width: 2640, top: 900, height: 700, background: C.panel }} />
          {LOOPS.map((l, i) => (
            <Loop key={i} d={l.d} at={l.at} draw={(l as { draw?: number }).draw} until={LOOPS[i + 1]?.at ?? 1e9} frame={frame} zoom={cam.zoom} />
          ))}
        </PageLayer>
      </SpeedBlur>
      <Cursor x={cur.x} y={cur.y} size={48} opacity={intro} />
    </AbsoluteFill>
  );
};
