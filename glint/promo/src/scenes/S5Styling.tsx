// S5 · Styling (480–634) — word-synced build-up of real Glint compositor stills (all 1080×1920, same moment):
// bare → background (on «фон») → window frame (on «рамка окна») → shadow (on «тень») → webcam bubble (on
// «кружок с веб-камерой»). Each switch: 7 f cross-dissolve with a 1.02 scale pop that settles. Each feature
// chip pops into a 2×2 stack at the top on its word (expo-out, overshoot ≤1.04). On «в один клик» the cursor
// clicks the stack and the four chips converge into a single ✓ pill.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { C, FONT, GLINT_GRADIENT } from '../theme';
import { EASE, Grain, alpha, bezier, mix, ramp } from '../lib/polish';
import { Cursor, Ripple, pressAt } from '../components/Cursor';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s5.from;
const L = (w: string) => cue(w, F0) - F0;

const DISSOLVE = 7;
const BUILDS = [
  { src: 'stills/build-0-bare.png', at: -100 },
  { src: 'stills/build-1-bg.png', at: L('фон') - 3 },
  { src: 'stills/build-2-chrome.png', at: L('рамка') - 3 },
  { src: 'stills/build-3-shadow.png', at: L('тень') - 3 },
  { src: 'stills/build-4-webcam.png', at: L('кружок') - 3 },
];

const CHIPS = [
  { label: 'Фон', at: L('фон') - 2, icon: 'M4 19L10 12l4 4 2-2 4 5M4 5h16v14H4z' },
  { label: 'Рамка окна', at: L('рамка') - 2, icon: 'M3 5h18v14H3zM3 9h18M6 7h.01M8.5 7h.01' },
  { label: 'Тень', at: L('тень') - 2, icon: 'M5 5h11v11H5zM8 19h11V8' },
  { label: 'Веб-камера', at: L('кружок') - 2, icon: 'M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6.5 18.5c1-2.6 3-4 5.5-4s4.5 1.4 5.5 4M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z' },
];
// 2×2 stack positions (chip centres)
const SLOT = [
  { x: 540 - 170, y: 250 },
  { x: 540 + 170, y: 250 },
  { x: 540 - 170, y: 362 },
  { x: 540 + 170, y: 362 },
];
const MERGE_C = { x: 540, y: 306 };
const CLICK = L('один') + 7; // between «один» and «клик»
const MERGE = CLICK + 1;
const POP = bezier(0.34, 1.26, 0.64, 1); // gentle overshoot (≤ ~1.04 at this travel)

const Chip: React.FC<{ label: string; icon: string; style?: React.CSSProperties }> = ({ label, icon, style }) => (
  <div
    style={{
      position: 'absolute', display: 'flex', alignItems: 'center', gap: 14, height: 86, padding: '0 32px 0 24px', borderRadius: 43,
      background: 'rgba(14,14,20,0.74)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)',
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), 0 0 0 1px rgba(255,255,255,0.12), 0 16px 34px -14px rgba(0,0,0,0.6)',
      fontFamily: FONT.sans, fontWeight: 700, fontSize: 40, letterSpacing: '-0.02em', color: C.text, whiteSpace: 'nowrap',
      transform: 'translate(-50%, -50%)',
      ...style,
    }}
  >
    <svg width={38} height={38} viewBox="0 0 24 24" fill="none" stroke="url(#s5-icon)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d={icon} />
    </svg>
    {label}
  </div>
);

export const S5Styling: React.FC = () => {
  const frame = useCurrentFrame();

  // which builds are visible: the current one dissolving in over the previous
  let cur = 0;
  BUILDS.forEach((b, i) => {
    if (frame >= b.at) cur = i;
  });
  const prev = Math.max(0, cur - 1);
  const t = ramp(frame, BUILDS[cur].at, DISSOLVE, EASE.out);
  const popScale = (i: number) => mix(1.02, 1, ramp(frame, BUILDS[i].at, DISSOLVE + 6, EASE.snappy));

  // merge on the click
  const m = ramp(frame, MERGE, 9, bezier(0.55, 0, 0.2, 1));
  const pill = ramp(frame, MERGE + 6, 12, POP);

  // cursor travels in from the lower right and clicks the stack
  const u = ramp(frame, CLICK - 18, 16, EASE.swift);
  const cx = mix(930, MERGE_C.x, u) - Math.sin(Math.PI * u) * 60;
  const cy = mix(1060, MERGE_C.y, u);
  const curOp = ramp(frame, CLICK - 18, 5, EASE.out) * (1 - ramp(frame, CLICK + 10, 8, EASE.out));

  return (
    <AbsoluteFill style={{ background: '#000', overflow: 'hidden' }}>
      <svg width={0} height={0} style={{ position: 'absolute' }}>
        <defs>
          <linearGradient id="s5-icon" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={C.gold} />
            <stop offset="0.52" stopColor={C.coral} />
            <stop offset="1" stopColor={C.violet} />
          </linearGradient>
        </defs>
      </svg>
      {cur > 0 && (
        <AbsoluteFill style={{ transform: `scale(${popScale(prev).toFixed(5)})` }}>
          <Img src={staticFile(BUILDS[prev].src)} style={{ width: 1080, height: 1920 }} />
        </AbsoluteFill>
      )}
      <AbsoluteFill style={{ opacity: cur === 0 ? 1 : t, transform: `scale(${popScale(cur).toFixed(5)})` }}>
        <Img src={staticFile(BUILDS[cur].src)} style={{ width: 1080, height: 1920 }} />
      </AbsoluteFill>

      {/* chip stack */}
      {CHIPS.map((c, i) => {
        const p = ramp(frame, c.at, 14, POP);
        if (p <= 0.001) return null;
        const into = ramp(frame, c.at, 10, EASE.out);
        const x = mix(SLOT[i].x, MERGE_C.x, m);
        const y = mix(SLOT[i].y, MERGE_C.y, m);
        return (
          <Chip
            key={c.label}
            label={c.label}
            icon={c.icon}
            style={{
              left: x, top: y + (1 - into) * 22,
              transform: `translate(-50%, -50%) scale(${(mix(0.82, 1, p) * mix(1, 0.7, m)).toFixed(4)})`,
              opacity: into * (1 - ramp(frame, MERGE + 3, 6, EASE.linear)),
              filter: into < 0.999 ? `blur(${((1 - into) * 6).toFixed(2)}px)` : undefined,
            }}
          />
        );
      })}
      {pill > 0.001 && (
        <div
          style={{
            position: 'absolute', left: MERGE_C.x, top: MERGE_C.y, transform: `translate(-50%, -50%) scale(${mix(0.6, 1, pill).toFixed(4)})`,
            opacity: Math.min(1, pill * 1.4), display: 'flex', alignItems: 'center', gap: 16, height: 104, padding: '0 44px 0 28px', borderRadius: 52,
            background: GLINT_GRADIENT, color: '#160B06', whiteSpace: 'nowrap',
            boxShadow: `inset 0 1px 0 rgba(255,255,255,0.45), 0 0 0 1px rgba(255,255,255,0.14), 0 22px 46px -14px ${alpha(C.coral, 0.6)}`,
            fontFamily: FONT.sans, fontWeight: 800, fontSize: 48, letterSpacing: '-0.02em',
          }}
        >
          <svg width={50} height={50} viewBox="0 0 24 24" fill="none" stroke="#160B06" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9.5" />
            <path d="M7.5 12.3l3 3 6-6.3" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - ramp(frame, MERGE + 10, 10, EASE.out)} />
          </svg>
          В один клик
        </div>
      )}

      <Ripple x={cx + 4} y={cy + 4} progress={(frame - CLICK) / 18} size={120} />
      {curOp > 0.001 && <Cursor x={cx} y={cy} press={pressAt(frame, CLICK)} size={50} opacity={curOp} />}
      <Grain opacity={0.035} />
    </AbsoluteFill>
  );
};

export const S5_EVENTS = { click: F0 + CLICK };
