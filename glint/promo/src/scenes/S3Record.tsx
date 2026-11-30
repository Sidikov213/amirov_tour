// S3 · Record (232–334) — camera/crash-zoom-punch (rebound variant, CrashZoomReal.tsx) on the real recorder page.
// Wide (page fitted to width, near-static creep) while the cursor travels to «Начать запись» on «Нажимаете»;
// 3 f wind-up (−3.5 %), 6 f log-space ease-in push (time-sampled motion blur on the push only), arriving on
// «Записать»; one damped rebound (PEAK→REST, 6 %), warm exposure flash, periphery pressed down around the
// button. The cursor clicks (press + ripple + click SFX). Then Glint's own countdown overlay fades in over the
// page (its CSS: 22 px backdrop blur, rgba(6,6,10,.86), glint glow, rec-count keyframes) and counts 3·2·1 on
// «просто работаете», handing over to the recording (S4).
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import layout from '../../public/pages/layout.json';
import { C, FONT, GLINT_GRADIENT_135, gradientText } from '../theme';
import { EASE, Grain, Vignette, alpha, bezier, mix, ramp } from '../lib/polish';
import { Cam, PageLayer, toScreen } from '../lib/PageCam';
import { Cursor, Ripple, pressAt } from '../components/Cursor';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s3.from;
const L = (w: string) => cue(w, F0) - F0;
const PAGE = { w: 1440, h: 900 };
const BTN = layout['recorder-ru.png'].startButton; // CSS px
const B = { x: BTN.x + BTN.w / 2, y: BTN.y + BTN.h / 2 };

// ── crash-zoom timing (local frames) ──
const HIT = L('записать'); // arrival on «Записать»
const PUSH = HIT - 6; // 6 f push
const WIND = PUSH - 3; // 3 f wind-up
const PEAK = 2.26;
const REST = 2.12; // 6 % rebound
const WIDE = { cx: 720, cy: 450 };
const FINAL_SY = 985; // button's screen y once punched in (captions live lower, ~1405)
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
const P1 = { x: B.x + 78, y: B.y + 8 };
const cursorAt = (f: number) => {
  const u = ramp(f, 2, WIND - 1, EASE.swift);
  const dx = P1.x - P0.x, dy = P1.y - P0.y;
  const len = Math.hypot(dx, dy);
  const bow = Math.sin(Math.PI * u) * Math.min(60, len * 0.12);
  return { x: mix(P0.x, P1.x, u) + (-dy / len) * bow, y: mix(P0.y, P1.y, u) + (dx / len) * bow };
};

// rec-count keyframes: 0% scale 1.35 op 0 → 18% 1/1 → 78% .96/1 → 100% .8/0 (ease-out between stops)
const recCount = (t: number) => {
  const e = bezier(0.16, 1, 0.3, 1);
  if (t < 0.18) { const u = e(t / 0.18); return { s: mix(1.35, 1, u), o: u }; }
  if (t < 0.78) { const u = (t - 0.18) / 0.6; return { s: mix(1, 0.96, u), o: 1 }; }
  const u = e((t - 0.78) / 0.22);
  return { s: mix(0.96, 0.8, u), o: 1 - u };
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
      filter={overlay > 0.001 ? `blur(${(22 * cam.zoom * overlay).toFixed(2)}px) saturate(${(1 + 0.2 * overlay).toFixed(3)})` : undefined}
    >
      {/* feather the page's own top/bottom edges into the stage (only visible in the wide) */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 60, background: `linear-gradient(${C.bg}, ${alpha(C.bg, 0)})` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 80, background: `linear-gradient(${alpha(C.bg, 0)}, ${C.bg})` }} />
      {/* spotlight: periphery pressed down around the button (card "点名") */}
      {focus > 0.001 && (
        <div
          style={{
            position: 'absolute', left: BTN.x, top: BTN.y, width: BTN.w, height: BTN.h, borderRadius: 10,
            boxShadow: `0 0 0 3000px rgba(6,6,10,${(0.55 * focus).toFixed(3)}), 0 0 ${(18).toFixed(1)}px ${alpha(C.coral, 0.45 * focus)}`,
          }}
        />
      )}
      {/* the real button, re-cut from the same texture so it can be pressed */}
      <div
        style={{
          position: 'absolute', left: BTN.x, top: BTN.y, width: BTN.w, height: BTN.h, borderRadius: 10, overflow: 'hidden',
          transform: `scale(${(1 - 0.03 * press).toFixed(4)})`, filter: press > 0.01 ? `brightness(${(1 - 0.12 * press).toFixed(3)})` : undefined,
        }}
      >
        <Img src={staticFile('pages/recorder-ru.png')} style={{ position: 'absolute', left: -BTN.x, top: -BTN.y, width: PAGE.w, height: PAGE.h }} />
      </div>
    </PageLayer>
  );
};

// time-sampled motion blur for the push frames only (≈200° shutter, adaptive sample count)
const SHUTTER = 0.55;
const samplesAt = (f: number) => {
  const a = camAt(f), b = camAt(f - SHUTTER);
  const edge = Math.abs(a.cam.zoom - b.cam.zoom) * 700 + Math.hypot(a.anchor.x - b.anchor.x, a.anchor.y - b.anchor.y);
  return Math.max(1, Math.min(14, Math.ceil(edge / 14)));
};

const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span
    style={{
      display: 'inline-flex', alignItems: 'center', height: 44, padding: '0 14px', borderRadius: 10, fontSize: 24, fontWeight: 600,
      color: C.text2, background: alpha('#FFFFFF', 0.06), boxShadow: `inset 0 0 0 1px ${C.hairlineStrong}, inset 0 -2px 0 rgba(255,255,255,0.06)`,
    }}
  >
    {children}
  </span>
);

export const S3Record: React.FC = () => {
  const frame = useCurrentFrame();
  const overlay = ramp(frame, COUNT0, 6, EASE.snappy);
  const n = frame >= PUSH && frame <= HIT + 1 ? samplesAt(frame) : 1;
  const { cam, anchor } = camAt(frame);
  const cur = toScreen(cam, cursorAt(frame), anchor);
  const press = pressAt(frame, CLICK);
  const ripple = (frame - CLICK) / 18;
  const flash = frame >= HIT ? Math.exp(-(frame - HIT) / 3) : 0;
  const vig = 0.25 + 0.3 * ramp(frame, PUSH, 6, EASE.exit) - 0.3 * ramp(frame, HIT, 18, EASE.out);

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      {n > 1 ? (
        Array.from({ length: n }, (_, i) => (
          <AbsoluteFill key={i} style={{ opacity: 1 / (i + 1) }}>
            <World f={frame - (SHUTTER * i) / (n - 1)} frame={frame} overlay={overlay} />
          </AbsoluteFill>
        ))
      ) : (
        <World f={frame} frame={frame} overlay={overlay} />
      )}

      {flash > 0.01 && (
        <div
          style={{
            position: 'absolute', inset: 0, mixBlendMode: 'screen',
            background: `radial-gradient(ellipse 60% 34% at 50% ${((FINAL_SY / 1920) * 100).toFixed(1)}%, ${alpha(C.gold, 0.34 * flash)}, ${alpha(C.coral, 0.14 * flash)} 55%, ${alpha(C.coral, 0)} 80%)`,
          }}
        />
      )}

      {overlay < 0.999 && (
        <>
          <Ripple x={cur.x + 4} y={cur.y + 4} progress={ripple} size={130} />
          <Cursor x={cur.x} y={cur.y} press={press} size={50} opacity={ramp(frame, 0, 4, EASE.out) * (1 - overlay)} />
        </>
      )}

      {/* Glint's countdown overlay (recorder.css .rec-countdown), scaled for the vertical frame */}
      {overlay > 0.001 && (
        <AbsoluteFill style={{ background: `rgba(6,6,10,${(0.86 * overlay).toFixed(3)})` }}>
          <div
            style={{
              position: 'absolute', left: 540 - 380, top: 860 - 380, width: 760, height: 760, borderRadius: '50%',
              background: GLINT_GRADIENT_135, filter: 'blur(150px)',
              opacity: overlay * (0.18 + 0.05 * Math.sin(((frame - COUNT0) / 60) * Math.PI * 2)),
            }}
          />
          <div
            style={{
              position: 'absolute', left: 0, right: 0, top: 520, textAlign: 'center', fontFamily: FONT.sans, fontWeight: 600, fontSize: 32,
              letterSpacing: '0.14em', textTransform: 'uppercase', color: C.text2, opacity: overlay,
            }}
          >
            Запись начнётся через
          </div>
          {NUMS.map((num, i) => {
            // each numeral's rec-count runs PER + 5 f, so the outgoing one is still shrinking away while the
            // next zooms in (no empty frames at this compressed pace)
            const start = COUNT0 + 2 + i * PER;
            const t = (frame - start) / (PER + 5);
            if (t < 0 || t > 1) return null;
            const { s, o } = recCount(t);
            return (
              <div
                key={num}
                style={{
                  position: 'absolute', left: 0, right: 0, top: 600, height: 520, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontFamily: FONT.sans, fontWeight: 700, fontSize: 460, lineHeight: 1, letterSpacing: '-0.04em', fontVariantNumeric: 'tabular-nums',
                  transform: `scale(${s.toFixed(4)})`, opacity: o,
                }}
              >
                <span style={{ padding: '0 0.06em', ...gradientText(GLINT_GRADIENT_135) }}>{num}</span>
              </div>
            );
          })}
          <div
            style={{
              position: 'absolute', left: 0, right: 0, top: 1160, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26,
              fontFamily: FONT.sans, fontWeight: 600, fontSize: 32, color: C.text2, opacity: overlay,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span>Нажмите</span>
              <Kbd>Esc</Kbd>
              <span style={{ marginLeft: -10 }}>, чтобы отменить</span>
            </div>
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: 12, height: 72, padding: '0 30px', borderRadius: 18, color: C.text,
                background: 'rgba(22,22,30,0.62)', boxShadow: `inset 0 0 0 1px rgba(255,255,255,0.12)`, fontSize: 30,
              }}
            >
              <svg width={26} height={26} viewBox="0 0 24 24" fill="none" stroke={C.text} strokeWidth={2.2} strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
              Отмена
            </div>
          </div>
        </AbsoluteFill>
      )}
      <Vignette strength={Math.max(0, vig)} inner={0.45} />
      <Grain opacity={0.05} />
    </AbsoluteFill>
  );
};

// absolute frames for the audio table
export const S3_EVENTS = { hit: F0 + HIT, click: F0 + CLICK };
