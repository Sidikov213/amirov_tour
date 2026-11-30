// S2 · Before/After (96–232) — data/before-after-slider-scrub (BeforeAfterSliderScrub.tsx), 9:16, design v2.
// The same moment, pixel-aligned: raw frame (before) vs Glint's export look (after, revealed to the RIGHT of
// the bar). The divider is the landing's own before/after slider: a thin solid white line with a 1 px ink
// outline and a small white grip with two ink hairlines — no knob, no sparkle, no glow. Small mono labels
// «ДО» / «ПОСЛЕ» (+ the true resolution) sit in the top corners of their own layers, so «ПОСЛЕ» is revealed
// with the picture. Timing kept from v1: 4 f wind-up, the card's fast fling (12 f, out) → 12 f settle →
// 18 f hold → slow scrub (~7:1 slower) that finishes revealing Glint completely by ~f190; the divider leaves
// and the Glint look holds with a slow push. Directional motion blur on the divider only while flung.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { C, FONT } from '../theme';
import { EASE, SpeedBlur, mix, ramp, velocity } from '../lib/polish';
import { SHOTS } from '../timeline';

const W = 1080;
const H = 1920;

// timeline (local frames) — card ratios: fling 12 f vs scrub ~38 f over 30 % of the width
const PRE = 10;
const T0 = 14;
const FLING = 26;
const BOUNCE = 38;
const HOLD = 56;
const SCRUB = 94; // fully revealed (≈ f190)
const START = 90; // % — mostly "before"

const posAt = (f: number): number => {
  if (f < PRE) return START;
  if (f < T0) return mix(START, START + 1.5, ramp(f, PRE, T0 - PRE, EASE.smooth)); // wind-up (away from the fling)
  if (f < FLING) return mix(START + 1.5, 24, ramp(f, T0, FLING - T0, EASE.out));
  if (f < BOUNCE) return mix(24, 30, ramp(f, FLING, BOUNCE - FLING, EASE.smooth));
  if (f < HOLD) return 30;
  return mix(30, -2, ramp(f, HOLD, SCRUB - HOLD, EASE.smooth));
};

const RAW_RES = '1280×800';
const OUT_RES = '1080×1920';

const Label: React.FC<{ label: string; meta: string; x: number; right?: boolean }> = ({ label, meta, x, right }) => (
  <div
    style={{
      position: 'absolute', top: 236, ...(right ? { right: x } : { left: x }), height: 52, padding: '0 16px',
      display: 'flex', alignItems: 'center', gap: 14, borderRadius: 4, background: 'rgba(17,17,17,0.86)',
      fontFamily: FONT.mono, fontWeight: 500, fontSize: 26, letterSpacing: '0.08em', textTransform: 'uppercase',
      fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
    }}
  >
    <span style={{ color: C.paper }}>{label}</span>
    <span style={{ color: C.ink3, letterSpacing: '0.04em' }}>{meta}</span>
  </div>
);

export const S2BeforeAfter: React.FC = () => {
  const frame = useCurrentFrame();
  const p = posAt(frame);
  const x = (p / 100) * W;
  const vx = velocity((f) => (posAt(f) / 100) * W, frame);
  const press = 1 - 0.04 * Math.sin(Math.PI * ramp(frame, PRE, FLING - PRE, EASE.linear));

  // hand-off from S1's crash zoom: settle out of the push
  const settle = ramp(frame, 0, 9, EASE.snappy);
  const sceneScale = mix(1.07, 1, settle) * (1 + 0.03 * ramp(frame, SCRUB - 6, SHOTS.s2.dur - SCRUB + 6, EASE.smooth));
  const sceneBlur = (1 - settle) * 7;

  const handleOut = 1 - ramp(frame, SCRUB - 8, 8, EASE.out);
  const handleIn = ramp(frame, 0, 8, EASE.out);
  const GRIP = { w: 46, h: 68 };
  const KY = 980;

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      <AbsoluteFill
        style={{
          transform: `scale(${sceneScale.toFixed(5)})`, transformOrigin: '540px 980px',
          filter: sceneBlur > 0.05 ? `blur(${sceneBlur.toFixed(2)}px)` : undefined,
        }}
      >
        {/* before: the raw frame */}
        <Img src={staticFile('stills/before-raw.png')} style={{ position: 'absolute', inset: 0, width: W, height: H }} />
        <Label label="До" meta={RAW_RES} x={72} />

        {/* after: Glint's export, revealed right of the bar (its label lives in this layer and is clipped with it) */}
        <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${Math.max(0, x).toFixed(2)}px)` }}>
          <Img src={staticFile('stills/after-9x16.png')} style={{ position: 'absolute', inset: 0, width: W, height: H }} />
          <Label label="После" meta={OUT_RES} x={72} right />
        </div>
      </AbsoluteFill>

      {/* divider + grip (the landing's slider, scaled for the vertical frame) */}
      <div style={{ position: 'absolute', inset: 0, opacity: handleOut * handleIn }}>
        <SpeedBlur vx={vx} amount={0.12} max={14}>
          <div style={{ position: 'absolute', left: x - 1.5, top: 0, width: 3, height: H, background: '#ffffff', boxShadow: '0 0 0 1px rgba(17,17,17,0.22)' }} />
          <div
            style={{
              position: 'absolute', left: x - GRIP.w / 2, top: KY - GRIP.h / 2, width: GRIP.w, height: GRIP.h, borderRadius: 6,
              background: '#ffffff', boxSizing: 'border-box', border: '1.5px solid rgba(17,17,17,0.25)',
              transform: `scale(${press.toFixed(4)})`,
            }}
          >
            <div style={{ position: 'absolute', left: 15, top: 20, bottom: 20, width: 1.5, background: C.ink }} />
            <div style={{ position: 'absolute', right: 15, top: 20, bottom: 20, width: 1.5, background: C.ink }} />
          </div>
        </SpeedBlur>
      </div>
    </AbsoluteFill>
  );
};
