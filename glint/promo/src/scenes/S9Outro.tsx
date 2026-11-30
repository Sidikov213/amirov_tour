// S9 · Outro (1120–1275) — outro/logo-shrink-wordmark-lockup, re-made for the v2 logo.
// Paper. Performance state → standard state, in the vocabulary of a camera: the viewfinder's four corner
// brackets open at the frame's corners and close (inOutCubic, the card's +6 % sin brake) onto the logo mark —
// a focus lock — landing on «Glint.» (local f10, the whoosh/chime pins). On the lock the solid REC-red dot
// switches on inside the brackets and gives one quiet tally blink (the product's g-blink), then stays on.
// The lowercase wordmark «glint» (Onest 600, the kit's proportions: 0.8 × mark, gap 0.3 × mark) slides in
// letter by letter (opacity + 0.36 em + focus blur, staggered). The tagline «Записи экрана, которые сияют.»
// lands word-by-word on the voice in plain Onest 600 — no serif, no gradient, no sparkle, no glow.
// Left-aligned on the 72 px gutter like the rest of the film. Final hold ≥ 36 f with a barely-there push.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { C, FONT, GUTTER } from '../theme';
import { EASE, mix, ramp } from '../lib/polish';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s9.from;
const L = (w: string) => cue(w, F0) - F0;

// motion-lab curves used by the card
const inOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const seg = (f: number, a: number, b: number, e: (t: number) => number = (t) => t) => e(Math.min(1, Math.max(0, (f - a) / (b - a))));

// ── timing (local frames) — the lock lands on «Glint.» ──
const COLLAPSE: [number, number] = [0, 10]; // brackets: frame corners → mark
const BRAKE: [number, number] = [8, 16]; // +6 % sin brake (the brackets breathe open once after the bite)
const DOT_ON = COLLAPSE[1]; // REC dot switches on with the lock
const BLINK: [number, number] = [DOT_ON + 20, DOT_ON + 28]; // one tally blink (25 % for 8 f)
const LETTER0 = 13;
const LETTER_STAGGER = 2.2;
const LETTER_DUR = 10;

// ── lockup geometry (the kit's Logo on a 32-unit grid: brackets 3…29, arm 7, stroke 2, dot r 4.5) ──
const MARK = 190; // px
const U = MARK / 32;
const STROKE = 2 * U;
const MARK_X = GUTTER - 3 * U + STROKE / 2; // mark box left so the brackets' outer edge sits on the gutter
const CY = 820; // lockup centre line
const MCX = MARK_X + MARK / 2;
const FINAL = { hw: 13 * U, hh: 13 * U, arm: 7 * U };
const START = { cx: 540, cy: 960, hw: 540 - 60, hh: 960 - 150, arm: 96 }; // the frame's own corners
const WORD_SIZE = MARK * 0.8;
const WORD_LEFT = MARK_X + MARK + MARK * 0.3;

const Bracket: React.FC<{ x: number; y: number; sx: number; sy: number; arm: number; w: number }> = ({ x, y, sx, sy, arm, w }) => (
  <path
    d={`M${x + sx * 0} ${y + sy * arm} L${x} ${y} L${x + sx * arm} ${y}`}
    fill="none"
    stroke={C.ink}
    strokeWidth={w}
    strokeLinecap="square"
    strokeLinejoin="miter"
  />
);

export const S9Outro: React.FC = () => {
  const f = useCurrentFrame();

  // focus lock: centre, size and arm length all ride one curve; the brake breathes the box open by ≤6 %
  const k = seg(f, COLLAPSE[0], COLLAPSE[1], inOutCubic);
  const brake = 1 + Math.sin(seg(f, BRAKE[0], BRAKE[1]) * Math.PI) * 0.06;
  const cx = mix(START.cx, MCX, k);
  const cy = mix(START.cy, CY, k);
  const hw = mix(START.hw, FINAL.hw, k) * brake;
  const hh = mix(START.hh, FINAL.hh, k) * brake;
  const arm = mix(START.arm, FINAL.arm, k);
  const w = mix(6, STROKE, k);
  const bracketsIn = seg(f, -1, 3);

  // REC dot: on with the lock (3 f), one tally blink, then steady
  const dotOn = seg(f, DOT_ON - 1, DOT_ON + 2, outCubic);
  const blink = f >= BLINK[0] && f < BLINK[1] ? 0.25 : 1;
  const dotR = 4.5 * U * mix(0.6, 1, dotOn);

  const push = 1 + 0.02 * ramp(f, 26, SHOTS.s9.dur - 27, EASE.smooth);

  const tagline: { text: string; at: number; strong?: boolean }[] = [
    { text: 'Записи', at: L('записи') },
    { text: 'экрана,', at: L('экрана') },
    { text: 'которые', at: L('которые') },
    { text: 'сияют.', at: L('сияют'), strong: true },
  ];
  const tagWord = (t: (typeof tagline)[number]) => {
    const p = ramp(f, t.at - 3, 20, EASE.out);
    return (
      <span
        key={t.text}
        style={{
          display: 'inline-block',
          opacity: p,
          color: t.strong ? C.ink : C.ink2,
          transform: `translateY(${((1 - p) * 0.38 * 76).toFixed(2)}px)`,
          filter: p >= 0.999 ? undefined : `blur(${((1 - p) * 7).toFixed(2)}px)`,
        }}
      >
        {t.text}
      </span>
    );
  };

  return (
    <AbsoluteFill style={{ background: C.paper, overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${push.toFixed(5)})`, transformOrigin: `${GUTTER}px ${CY + 120}px` }}>
        {/* viewfinder brackets + REC dot */}
        <svg width={1080} height={1920} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity: bracketsIn }}>
          <Bracket x={cx - hw} y={cy - hh} sx={1} sy={1} arm={arm} w={w} />
          <Bracket x={cx + hw} y={cy - hh} sx={-1} sy={1} arm={arm} w={w} />
          <Bracket x={cx + hw} y={cy + hh} sx={-1} sy={-1} arm={arm} w={w} />
          <Bracket x={cx - hw} y={cy + hh} sx={1} sy={-1} arm={arm} w={w} />
          {dotOn > 0 && <circle cx={MCX} cy={CY} r={dotR} fill={C.rec} opacity={dotOn * blink} />}
        </svg>

        {/* wordmark «glint» — Onest 600, lowercase, the kit's optical offset (−0.06 em) */}
        <div
          style={{
            position: 'absolute', left: WORD_LEFT, top: CY, transform: `translateY(-50%) translateY(${(-0.06 * WORD_SIZE).toFixed(2)}px)`,
            display: 'flex', fontFamily: FONT.sans, fontWeight: 600, fontSize: WORD_SIZE, lineHeight: 1, letterSpacing: '-0.03em', color: C.ink,
          }}
        >
          {[...'glint'].map((ch, i) => {
            const q = seg(f, LETTER0 + i * LETTER_STAGGER, LETTER0 + i * LETTER_STAGGER + LETTER_DUR, outCubic);
            return (
              <span
                key={i}
                style={{
                  display: 'inline-block', opacity: q, transform: `translateX(${mix(0.36 * WORD_SIZE, 0, q).toFixed(2)}px)`,
                  filter: q < 0.999 ? `blur(${mix(0.11 * WORD_SIZE * 0.25, 0, q).toFixed(2)}px)` : undefined,
                }}
              >
                {ch}
              </span>
            );
          })}
        </div>

        {/* tagline — plain Onest 600, left-aligned under the lockup */}
        <div
          style={{
            position: 'absolute', left: GUTTER, right: 0, top: CY + MARK / 2 + 96, display: 'flex', flexDirection: 'column', alignItems: 'flex-start',
            fontFamily: FONT.sans, fontWeight: 600, fontSize: 76, letterSpacing: '-0.025em', lineHeight: 1.14,
          }}
        >
          <div style={{ display: 'flex', gap: '0.25em' }}>{tagline.slice(0, 2).map(tagWord)}</div>
          <div style={{ display: 'flex', gap: '0.25em' }}>{tagline.slice(2).map(tagWord)}</div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const S9_EVENTS = { land: F0 + COLLAPSE[1] };
