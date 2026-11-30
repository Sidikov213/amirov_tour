// S2 · Before/After (96–232) — data/before-after-slider-scrub (BeforeAfterSliderScrub.tsx), 9:16.
// The same moment, pixel-aligned: raw frame on flat grey (before) vs Glint's export look (after, revealed to the
// RIGHT of the bar). The bar rests near the right edge, its Glint-mark knob sparkles on «Glint», a 4 f wind-up,
// then the card's fast fling (12 f, out) with overshoot → 12 f settle → 18 f hold → slow scrub (~7:1 slower)
// that finishes revealing Glint completely by ~f190; bar + knob leave, the Glint look holds with a slow push.
// Knob stretches with speed and the bar gets directional motion blur only while flung.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { C, FONT } from '../theme';
import { EASE, Grain, SpeedBlur, alpha, mix, ramp, velocity } from '../lib/polish';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s2.from;
const W = 1080;
const H = 1920;

// timeline (local frames) — card ratios: fling 12 f vs scrub ~38 f over 30 % of the width
const GLINT_AT = cue('glint', F0) - F0; // «Glint»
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

const Tag: React.FC<{ label: string; x: number; accent?: boolean; right?: boolean }> = ({ label, x, accent, right }) => (
  <div
    style={{
      position: 'absolute', top: 572, ...(right ? { right: x } : { left: x }), height: 64, padding: '0 26px 0 22px',
      display: 'flex', alignItems: 'center', gap: 14, borderRadius: 32,
      background: accent ? 'rgba(14,14,20,0.78)' : 'rgba(255,255,255,0.1)',
      boxShadow: accent
        ? 'inset 0 1px 0 rgba(255,255,255,0.12), 0 0 0 1px rgba(255,255,255,0.1), 0 14px 30px -10px rgba(0,0,0,0.5)'
        : 'inset 0 0 0 1px rgba(255,255,255,0.12)',
      fontFamily: FONT.sans, fontSize: 32, fontWeight: 700, letterSpacing: '-0.01em', color: accent ? C.text : 'rgba(237,237,243,0.72)',
      whiteSpace: 'nowrap',
    }}
  >
    <span
      style={{
        width: 12, height: 12, borderRadius: 6,
        background: accent ? 'linear-gradient(135deg,#FFD36E,#FF7A59 52%,#B45CFF)' : 'rgba(237,237,243,0.45)',
        boxShadow: accent ? `0 0 0 4px ${alpha(C.coral, 0.22)}` : 'none',
      }}
    />
    {label}
  </div>
);

const STAR = 'M32 10c1.6 10.6 6.4 15.4 17 17-10.6 1.6-15.4 6.4-17 17-1.6-10.6-6.4-15.4-17-17 10.6-1.6 15.4-6.4 17-17z';

export const S2BeforeAfter: React.FC = () => {
  const frame = useCurrentFrame();
  const p = posAt(frame);
  const x = (p / 100) * W;
  const vx = velocity((f) => (posAt(f) / 100) * W, frame);
  const speed = Math.abs(vx);
  const squish = 1 + Math.min(speed / 110, 1) * 0.18;
  const press = 1 - 0.06 * Math.sin(Math.PI * ramp(frame, PRE, FLING - PRE, EASE.linear));

  // hand-off from S1's crash zoom: settle out of the push
  const settle = ramp(frame, 0, 9, EASE.snappy);
  const sceneScale = mix(1.07, 1, settle) * (1 + 0.03 * ramp(frame, SCRUB - 6, SHOTS.s2.dur - SCRUB + 6, EASE.smooth));
  const sceneBlur = (1 - settle) * 7;

  // knob sparkle on «Glint»
  const spark = ramp(frame, GLINT_AT - 1, 14, EASE.linear);
  const sparkPop = Math.sin(Math.PI * Math.min(1, spark * 1.6));
  const flare = spark > 0 && spark < 1 ? Math.sin(Math.PI * spark) : 0;

  const handleOut = 1 - ramp(frame, SCRUB - 8, 8, EASE.out);
  const handleIn = ramp(frame, 0, 8, EASE.out);
  const KNOB = 104;
  const KY = 980;

  return (
    <AbsoluteFill style={{ background: '#2B2B30', overflow: 'hidden' }}>
      <AbsoluteFill
        style={{
          transform: `scale(${sceneScale.toFixed(5)})`, transformOrigin: '540px 980px',
          filter: sceneBlur > 0.05 ? `blur(${sceneBlur.toFixed(2)}px)` : undefined,
        }}
      >
        {/* before: the raw frame on flat grey */}
        <Img src={staticFile('stills/before-raw.png')} style={{ position: 'absolute', inset: 0, width: W, height: H }} />
        <Tag label="Обычная запись" x={70} />

        {/* after: Glint's export, revealed right of the bar (its tag lives in this layer and is clipped with it) */}
        <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${Math.max(0, x).toFixed(2)}px)` }}>
          <Img src={staticFile('stills/after-9x16.png')} style={{ position: 'absolute', inset: 0, width: W, height: H }} />
          <Tag label="Glint" x={70} accent right />
        </div>
        {/* contact shadow on the before side of the seam */}
        <div style={{ position: 'absolute', left: x - 30, top: 0, width: 30, height: H, background: 'linear-gradient(90deg, rgba(0,0,0,0), rgba(0,0,0,0.16))', opacity: handleOut }} />
      </AbsoluteFill>

      {/* bar + knob */}
      <div style={{ position: 'absolute', inset: 0, opacity: handleOut * handleIn }}>
        <SpeedBlur vx={vx} amount={0.12} max={14}>
          <div style={{ position: 'absolute', left: x - 1.5, top: 0, width: 3, height: H, background: '#ffffff', boxShadow: '0 0 0 1px rgba(16,18,26,0.12), 0 0 26px rgba(0,0,0,0.35)' }} />
          <div
            style={{
              position: 'absolute', left: x - KNOB / 2, top: KY - KNOB / 2, width: KNOB, height: KNOB, borderRadius: KNOB / 2,
              background: 'radial-gradient(circle at 50% 30%, #23232D, #121218 70%)',
              boxShadow: `inset 0 1px 0 rgba(255,255,255,0.14), 0 0 0 2px rgba(255,255,255,0.9), 0 ${10 + Math.min(speed / 8, 16)}px ${30 + Math.min(speed / 4, 24)}px -6px rgba(0,0,0,0.55)`,
              transform: `scale(${(press * squish).toFixed(4)}, ${press.toFixed(4)})`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <svg viewBox="0 0 64 64" width={70} height={70} style={{ overflow: 'visible', transform: `scale(${(1 + 0.28 * sparkPop).toFixed(4)}) rotate(${(45 * EASE.smooth(spark)).toFixed(2)}deg)` }}>
              <defs>
                <linearGradient id="s2-knob" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#ffd36e" />
                  <stop offset=".5" stopColor="#ff7a59" />
                  <stop offset="1" stopColor="#b45cff" />
                </linearGradient>
              </defs>
              <path d={STAR} fill="url(#s2-knob)" />
            </svg>
          </div>
          {/* the single glint flare: two thin light streaks crossing the knob, once */}
          {flare > 0.01 && (
            <div style={{ position: 'absolute', left: x, top: KY, mixBlendMode: 'screen', opacity: flare }}>
              <div style={{ position: 'absolute', left: -150, top: -1.5, width: 300, height: 3, borderRadius: 2, background: 'linear-gradient(90deg, rgba(255,211,110,0), rgba(255,236,200,0.95), rgba(255,211,110,0))', transform: `scaleX(${(0.4 + 0.6 * flare).toFixed(3)})` }} />
              <div style={{ position: 'absolute', left: -1.5, top: -110, width: 3, height: 220, borderRadius: 2, background: 'linear-gradient(180deg, rgba(255,122,89,0), rgba(255,226,210,0.9), rgba(255,122,89,0))', transform: `scaleY(${(0.4 + 0.6 * flare).toFixed(3)})` }} />
              <div style={{ position: 'absolute', left: -70, top: -70, width: 140, height: 140, borderRadius: 70, background: `radial-gradient(circle, ${alpha(C.gold, 0.5)}, ${alpha(C.coral, 0)} 70%)` }} />
            </div>
          )}
        </SpeedBlur>
      </div>
      <Grain opacity={0.04} />
    </AbsoluteFill>
  );
};
