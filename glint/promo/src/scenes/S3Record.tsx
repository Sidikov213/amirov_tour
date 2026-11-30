// S3 · Record (232–329) — camera/crash-zoom-punch (rebound variant, CrashZoomReal.tsx) on the real recorder page.
// Wide (page fitted to width, near-static creep) while the cursor travels to the REC-red «Начать запись» button
// on «Нажимаете»; 3 f wind-up (−3.5 %), 6 f log-space ease-in push (time-sampled motion blur on the push only),
// arriving on «Записать»; one damped rebound (PEAK→REST, 6 %), periphery pressed down around the button (a plain
// neutral dim — no warm flash, no glow). The cursor clicks (press + one thin white ring + click SFX). Then
// Glint's own v2 countdown overlay fades in over the page (recorder.css .rec-countdown: rgba(14,14,16,.97),
// mono uppercase title with the REC dot, Onest 700 white numerals with the rec-count keyframes, Esc hint,
// outlined «Отмена») and counts 3·2·1 on «просто работаете», handing over to the recording (S4).
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import layout from '../../public/pages/layout.json';
import { C, FONT, monoLabel } from '../theme';
import { EASE, bezier, mix, ramp } from '../lib/polish';
import { Cam, PageLayer, toScreen } from '../lib/PageCam';
import { Cursor, Ripple, pressAt } from '../components/Cursor';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s3.from;
const L = (w: string) => cue(w, F0) - F0;
const PAGE = { w: 1440, h: 900 };
const BTN = layout['recorder-ru.png'].startButton; // CSS px — v2: the big round REC button + its «Начать запись» label
const B = { x: BTN.x + BTN.w / 2, y: BTN.y + BTN.h / 2 }; // camera centre: the whole call to action
const REC = { x: BTN.x, y: BTN.y, d: BTN.h }; // the round REC button itself (72 CSS px circle at the bbox's left)
const RC = { x: REC.x + REC.d / 2, y: REC.y + REC.d / 2 };
const HOLE_PAD = 12; // spotlight hole around the call to action
const PAGE_BG = C.bg; // recorder page background (graphite --app-bg) — the stage continues the page

// ── crash-zoom timing (local frames) ──
const HIT = L('записать'); // arrival on «Записать»
const PUSH = HIT - 6; // 6 f push
const WIND = PUSH - 3; // 3 f wind-up
const PEAK = 2.26;
const REST = 2.12; // 6 % rebound
const WIDE = { cx: 720, cy: 450 };
const FINAL_SY = 965; // button's screen y once punched in (captions live lower, ~1405); keeps the panel tops (page y ≈ 233) just above the frame edge — no dark sliver along the top
const CLICK = HIT + 4;
const COUNT0 = L('и') - 1; // countdown overlay starts as «и просто работаете» begins
const NUMS = [3, 2, 1];
const PER = Math.floor((SHOTS.s3.dur - (COUNT0 + 2)) / 3); // frames per numeral

const zWide = (f: number) => mix(0.75, 0.77, ramp(f, 0, WIND, EASE.smooth)) * mix(1, 0.965, ramp(f, WIND, 3, EASE.smooth));

const camAt = (f: number): { cam: Cam; anchor: { x: number; y: number } } => {
  const z0 = zWide(Math.min(f, PUSH));
  const wide = { x: 540 + (B.x - WIDE.cx) * z0, y: 960 + (B.y - WIDE.cy) * z0 };
  let zoom = zWide(f);
  let k = 0;
  if (f >= PUSH && f < HIT) {
    const p = ramp(f, PUSH, HIT - PUSH, EASE.exit);
    zoom = Math.exp(mix(Math.log(z0), Math.log(PEAK), p));
    k = p;
  } else if (f >= HIT) {
    const t = f - HIT;
    zoom = REST + (PEAK - REST) * Math.exp(-t / 2.2) * Math.cos((Math.PI * t) / 5.2);
    zoom *= 1 + 0.018 * ramp(f, HIT + 12, 60, EASE.smooth);
    k = 1;
  }
  return { cam: { cx: B.x, cy: B.y, zoom }, anchor: { x: mix(wide.x, 540, k), y: mix(wide.y, FINAL_SY, k) } };
};

// cursor (page space): glides from the preview stage to the button on «Нажимаете»
const P0 = { x: 610, y: 455 };
const P1 = { x: RC.x + 12, y: RC.y + 14 }; // tip rests on the red button
const cursorAt = (f: number) => {
  const u = ramp(f, 2, WIND - 1, EASE.swift);
  const dx = P1.x - P0.x, dy = P1.y - P0.y;
  const len = Math.hypot(dx, dy);
  const bow = Math.sin(Math.PI * u) * Math.min(60, len * 0.12);
  return { x: mix(P0.x, P1.x, u) + (-dy / len) * bow, y: mix(P0.y, P1.y, u) + (dx / len) * bow };
};

// v2 rec-count keyframes: 0% scale 1.12 op 0 → 15% 1/1 → 80% op 1 → 100% op 0 (ease-out between stops)
const recCount = (t: number) => {
  const e = bezier(0.16, 1, 0.3, 1);
  if (t < 0.15) { const u = e(t / 0.15); return { s: mix(1.12, 1, u), o: u }; }
  if (t < 0.8) return { s: 1, o: 1 };
  const u = (t - 0.8) / 0.2;
  return { s: 1, o: 1 - u };
};

const World: React.FC<{ f: number; frame: number; overlay: number }> = ({ f, frame, overlay }) => {
  const { cam, anchor } = camAt(f);
  const press = pressAt(frame, CLICK);
  const focus = ramp(frame, HIT + 1, 16, EASE.out) * (1 - overlay);
  return (
    <PageLayer
      src="pages/recorder-ru.png"
      pageW={PAGE.w}
      pageH={PAGE.h}
      cam={cam}
      anchor={anchor}
    >
      {/* spotlight: periphery pressed down around the call to action (card "点名") — a plain neutral dim */}
      {focus > 0.001 && (
        <div
          style={{
            position: 'absolute', left: BTN.x - HOLE_PAD, top: BTN.y - HOLE_PAD, width: BTN.w + 2 * HOLE_PAD, height: BTN.h + 2 * HOLE_PAD,
            borderRadius: 8, boxShadow: `0 0 0 3000px rgba(17,17,17,${(0.55 * focus).toFixed(3)})`,
          }}
        />
      )}
      {/* the real round REC button, re-cut from the same texture so it can be pressed */}
      <div
        style={{
          position: 'absolute', left: REC.x, top: REC.y, width: REC.d, height: REC.d, borderRadius: REC.d / 2, overflow: 'hidden',
          transform: `scale(${(1 - 0.05 * press).toFixed(4)})`, filter: press > 0.01 ? `brightness(${(1 - 0.12 * press).toFixed(3)})` : undefined,
        }}
      >
        <Img src={staticFile('pages/recorder-ru.png')} style={{ position: 'absolute', left: -REC.x, top: -REC.y, width: PAGE.w, height: PAGE.h }} />
      </div>
    </PageLayer>
  );
};

// time-sampled motion blur for the push frames only (≈200° shutter): up to 40 samples (≤ ~8 px apart where the
// move allows) fused by a small gaussian of about half the sample spacing, so the push reads as one smooth
// smear — no stair-stepped copies, no repeated legible text. The rebound after the hit is not sampled.
const SHUTTER = 0.55;
const blurAt = (f: number) => {
  const a = camAt(f), b = camAt(f - SHUTTER);
  const edge = Math.abs(a.cam.zoom - b.cam.zoom) * 700 + Math.hypot(a.anchor.x - b.anchor.x, a.anchor.y - b.anchor.y);
  const n = Math.max(1, Math.min(40, Math.ceil(edge / 8)));
  return { n, fuse: n > 1 ? Math.min(16, (edge / (n - 1)) * 0.6) : 0 };
};

const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span
    style={{
      display: 'inline-flex', alignItems: 'center', height: 44, padding: '0 12px', borderRadius: 4,
      fontFamily: FONT.mono, fontSize: 24, fontWeight: 500, color: C.text2, background: C.panel2, boxShadow: `inset 0 0 0 1.5px ${C.line}`,
    }}
  >
    {children}
  </span>
);

export const S3Record: React.FC = () => {
  const frame = useCurrentFrame();
  const overlay = ramp(frame, COUNT0, 6, EASE.snappy);
  const { n, fuse } = frame > PUSH && frame <= HIT ? blurAt(frame) : { n: 1, fuse: 0 };
  const { cam, anchor } = camAt(frame);
  const cur = toScreen(cam, cursorAt(frame), anchor);
  const press = pressAt(frame, CLICK);
  const ripple = (frame - CLICK) / 18;

  return (
    <AbsoluteFill style={{ background: PAGE_BG, overflow: 'hidden' }}>
      {n > 1 ? (
        <AbsoluteFill style={{ filter: fuse > 0.3 ? `blur(${fuse.toFixed(2)}px)` : undefined }}>
          {Array.from({ length: n }, (_, i) => (
            <AbsoluteFill key={i} style={{ opacity: 1 / (i + 1) }}>
              <World f={frame - (SHUTTER * i) / (n - 1)} frame={frame} overlay={overlay} />
            </AbsoluteFill>
          ))}
        </AbsoluteFill>
      ) : (
        <World f={frame} frame={frame} overlay={overlay} />
      )}

      {overlay < 0.999 && (
        <>
          <Ripple x={cur.x + 4} y={cur.y + 4} progress={ripple} size={130} />
          <Cursor x={cur.x} y={cur.y} press={press} size={50} opacity={ramp(frame, 0, 4, EASE.out) * (1 - overlay)} />
        </>
      )}

      {/* Glint's v2 countdown overlay (recorder.css .rec-countdown), scaled for the vertical frame */}
      {overlay > 0.001 && (
        <AbsoluteFill style={{ background: `rgba(14,14,16,${(0.97 * overlay).toFixed(3)})` }}>
          <div
            style={{
              position: 'absolute', left: 0, right: 0, top: 560, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 16,
              ...monoLabel(30, C.text2), letterSpacing: '0.08em', opacity: overlay,
            }}
          >
            <span style={{ width: 18, height: 18, borderRadius: 9, background: C.rec }} />
            Запись начнётся через
          </div>
          {NUMS.map((num, i) => {
            // one numeral per PER frames, no overlap (the v2 keyframes fade out in place — two numerals must
            // never share the frame)
            const start = COUNT0 + 2 + i * PER;
            const t = (frame - start) / PER;
            if (t < 0 || t >= 1) return null;
            const { s, o } = recCount(t);
            return (
              <div
                key={num}
                style={{
                  position: 'absolute', left: 0, right: 0, top: 640, height: 480, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontFamily: FONT.sans, fontWeight: 700, fontSize: 420, lineHeight: 1, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums',
                  color: '#ffffff', transform: `scale(${s.toFixed(4)})`, opacity: o,
                }}
              >
                <span style={{ padding: '0 0.04em' }}>{num}</span>
              </div>
            );
          })}
          <div
            style={{
              position: 'absolute', left: 0, right: 0, top: 1170, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 30,
              fontFamily: FONT.sans, fontWeight: 400, fontSize: 32, color: C.text2, opacity: overlay,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span>Нажмите</span>
              <Kbd>Esc</Kbd>
              <span style={{ marginLeft: -10 }}>, чтобы отменить</span>
            </div>
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: 12, height: 68, padding: '0 26px', borderRadius: 6, color: C.text,
                boxShadow: `inset 0 0 0 1.5px ${C.line}`, fontSize: 30, fontWeight: 500,
              }}
            >
              <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke={C.text} strokeWidth={2} strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
              Отмена
            </div>
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

// absolute frames for the audio table
export const S3_EVENTS = { hit: F0 + HIT, click: F0 + CLICK };
