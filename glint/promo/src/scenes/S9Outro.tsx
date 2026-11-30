// S9 · Outro (1120–1275) — outro/logo-shrink-wordmark-lockup, re-skinned for Glint.
// Performance state → standard state: the glowing glint sparkle (×5.4, spinning) collapses (inOutCubic) onto the
// lockup position with the card's +6 % sin brake; while braking it swaps into the real app mark (dark tile +
// gradient sparkle + gold dot), one thin shockwave ring, then the mark slides left to make room and the
// wordmark «Glint» letters slide in (opacity + 0.36 em + focus blur, staggered). One sheen crosses the tile,
// clipped by its radius (Q4). The tagline lands word-by-word on the voice, «сияют» in serif italic + gradient.
// Final hold ≥ 36 f with a barely-there push.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { C, FONT, gradientText } from '../theme';
import { EASE, Grain, Vignette, alpha, bezier, mix, ramp } from '../lib/polish';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s9.from;
const L = (w: string) => cue(w, F0) - F0;

// motion-lab curves used by the card
const inOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const outCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const seg = (f: number, a: number, b: number, e: (t: number) => number = (t) => t) => e(Math.min(1, Math.max(0, (f - a) / (b - a))));

// ── timing (local frames) — compressed from the card's 132 f to land the wordmark on «Glint.» ──
const COLLAPSE: [number, number] = [0, 10]; // scale 5.4 → 1
const BRAKE: [number, number] = [8, 16]; // +6 % sin brake
const SWAP: [number, number] = [7, 13]; // glow-star → app mark
const WAVE: [number, number] = [10, 26];
const SHIFT: [number, number] = [8, 18];
const LETTER0 = 17; // letters start as the shift ends (card ratio 0.46 vs 0.34–0.47), so no letter ever sits under the tile
const LETTER_STAGGER = 2.2;
const LETTER_DUR = 10;
const SHEEN: [number, number] = [22, 42];

// ── lockup geometry ──
const TILE = 176;
const WORD_SIZE = 170;
const WORD_W = 364; // measured width of «Glint» at 170 px / 800 / −0.035 em (rendered)
const GAP = 44;
const CY = 820; // lockup centre line
const LOCK_W = TILE + GAP + WORD_W;
const TILE_X_FINAL = 540 - LOCK_W / 2 + TILE / 2; // tile centre after the shift
const SHIFT_PX = TILE_X_FINAL - 540;
const WORD_LEFT = 540 - LOCK_W / 2 + TILE + GAP;

const scaleAt = (f: number) => mix(5.4, 1, seg(f, COLLAPSE[0], COLLAPSE[1], inOutCubic)) * (1 + Math.sin(seg(f, BRAKE[0], BRAKE[1]) * Math.PI) * 0.06);
const spinAt = (f: number) => -70 * (1 - seg(f, 0, COLLAPSE[1] + 2, outCubic));

const STAR = 'M32 10c1.6 10.6 6.4 15.4 17 17-10.6 1.6-15.4 6.4-17 17-1.6-10.6-6.4-15.4-17-17 10.6-1.6 15.4-6.4 17-17z';

const Mark: React.FC<{ swap: number; glow: number; id: string }> = ({ swap, glow, id }) => (
  <svg viewBox="0 0 64 64" width={TILE} height={TILE} style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
    <defs>
      <linearGradient id={`g-${id}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ffd36e" />
        <stop offset=".5" stopColor="#ff7a59" />
        <stop offset="1" stopColor="#b45cff" />
      </linearGradient>
      <filter id={`b-${id}`} x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="4" />
      </filter>
    </defs>
    {/* the app tile (standard state) */}
    <rect width="64" height="64" rx="16" fill="#0b0b10" opacity={swap} />
    {/* glow underlay (performance state) */}
    <path d={STAR} fill={`url(#g-${id})`} filter={`url(#b-${id})`} opacity={glow} />
    <path d={STAR} fill={`url(#g-${id})`} />
    <circle cx="47" cy="47" r={4 * swap} fill="#ffd36e" opacity={swap} />
  </svg>
);

export const S9Outro: React.FC = () => {
  const f = useCurrentFrame();
  const s = scaleAt(f);
  const spin = spinAt(f);
  const swap = seg(f, SWAP[0], SWAP[1], (t) => t * (2 - t));
  const glow = 1 - 0.85 * swap;
  const shift = seg(f, SHIFT[0], SHIFT[1], inOutCubic) * SHIFT_PX;
  const wave = seg(f, WAVE[0], WAVE[1], outCubic);
  const ds = Math.abs(scaleAt(f) - scaleAt(f - 1));
  const trail = Math.min(1, ds / 0.6);

  // energy halo collapses with the mark, then rests as a soft bloom behind the tile
  const haloR = mix(900, 240, seg(f, 0, 14, inOutCubic));
  const haloA = mix(0.42, 0.2, seg(f, 10, 30, outCubic));

  // sheen across the tile (once)
  const sheen = seg(f, SHEEN[0], SHEEN[1], bezier(0.45, 0, 0.25, 1));
  const push = 1 + 0.02 * ramp(f, 26, SHOTS.s9.dur - 27, EASE.smooth);

  const tileShadow = `0 0 0 ${1.2 * swap}px rgba(255,255,255,${(0.12 * swap).toFixed(3)}), 0 ${24 * swap}px ${60 * swap}px -20px rgba(0,0,0,${(0.8 * swap).toFixed(3)}), inset 0 1px 0 rgba(255,255,255,${(0.08 * swap).toFixed(3)})`;

  const mark = (sc: number, rot: number, op: number, key: string, ghost = false) => (
    <div
      key={key}
      style={{
        position: 'absolute', left: 540 - TILE / 2, top: CY - TILE / 2, width: TILE, height: TILE,
        transform: `translateX(${shift.toFixed(2)}px) scale(${sc.toFixed(4)})`, opacity: op,
      }}
    >
      {/* the star spins while collapsing (performance state); the tile itself never rotates */}
      <div style={{ position: 'absolute', inset: 0, borderRadius: TILE * 0.25, boxShadow: ghost ? undefined : tileShadow }} />
      <div style={{ position: 'absolute', inset: 0, transform: `rotate(${rot.toFixed(2)}deg)` }}>
        <Mark swap={ghost ? 0 : swap} glow={ghost ? 1 : glow} id={key} />
      </div>
      {!ghost && sheen > 0 && sheen < 1 && (
        <div style={{ position: 'absolute', inset: 0, borderRadius: TILE * 0.25, overflow: 'hidden' }}>
          <div
            style={{
              position: 'absolute', top: -TILE * 0.5, bottom: -TILE * 0.5, width: TILE * 0.42,
              left: mix(-TILE * 0.9, TILE * 1.3, sheen),
              transform: 'rotate(22deg)',
              background: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,0.22) 50%, rgba(255,255,255,0))',
            }}
          />
        </div>
      )}
    </div>
  );

  const tagline: { text: string; at: number; accent?: boolean }[] = [
    { text: 'Записи', at: L('записи') },
    { text: 'экрана,', at: L('экрана') },
    { text: 'которые', at: L('которые') },
    { text: 'сияют.', at: L('сияют'), accent: true },
  ];
  const tagWord = (w: (typeof tagline)[number]) => {
    const p = ramp(f, w.at - 3, w.accent ? 26 : 20, EASE.out);
    const size = w.accent ? 116 : 74;
    return (
      <span
        key={w.text}
        style={{
          display: 'inline-block',
          opacity: p,
          transform: `translateY(${((1 - p) * 0.38 * size).toFixed(2)}px)`,
          filter: p >= 0.999 ? undefined : `blur(${((1 - p) * size * 0.1).toFixed(2)}px)`,
        }}
      >
        {w.accent ? (
          <span style={{ fontFamily: FONT.serif, fontStyle: 'italic', fontWeight: 400, fontSize: size, letterSpacing: '-0.01em', paddingRight: '0.08em', ...gradientText() }}>
            {w.text}
          </span>
        ) : (
          w.text
        )}
      </span>
    );
  };

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${push.toFixed(5)})`, transformOrigin: `540px ${CY + 120}px` }}>
        {/* collapsing energy halo */}
        <div
          style={{
            position: 'absolute', left: 540 + shift - haloR, top: CY - haloR, width: haloR * 2, height: haloR * 2, borderRadius: '50%',
            background: `radial-gradient(circle, ${alpha('#ff7a59', 0.55)} 0%, ${alpha('#b45cff', 0.22)} 38%, rgba(180,92,255,0) 70%)`,
            opacity: haloA,
          }}
        />
        {/* one thin shockwave on the brake */}
        {wave > 0 && wave < 1 && (
          <div
            style={{
              position: 'absolute', left: 540 + shift - mix(100, 330, wave), top: CY - mix(100, 330, wave), // rides with the mark
              width: mix(200, 660, wave), height: mix(200, 660, wave), borderRadius: '50%', boxSizing: 'border-box',
              border: `${mix(3, 0.8, wave).toFixed(2)}px solid rgba(255,226,200,${(0.5 * (1 - wave)).toFixed(3)})`,
              boxShadow: `0 0 ${mix(10, 30, wave).toFixed(1)}px rgba(255,122,89,${(0.35 * (1 - wave)).toFixed(3)})`,
            }}
          />
        )}
        {/* wordmark — drawn under the mark, so the opaque tile covers any letter still behind it */}
        <div
          style={{
            position: 'absolute', left: WORD_LEFT, top: CY, transform: 'translateY(-50%)', display: 'flex',
            fontFamily: FONT.sans, fontWeight: 800, fontSize: WORD_SIZE, lineHeight: 1, letterSpacing: '-0.035em', color: C.text,
          }}
        >
          {[...'Glint'].map((ch, i) => {
            const k = seg(f, LETTER0 + i * LETTER_STAGGER, LETTER0 + i * LETTER_STAGGER + LETTER_DUR, outCubic);
            return (
              <span
                key={i}
                style={{
                  display: 'inline-block', opacity: k, transform: `translateX(${mix(0.36 * WORD_SIZE, 0, k).toFixed(2)}px)`,
                  filter: k < 0.999 ? `blur(${mix(0.11 * WORD_SIZE * 0.25, 0, k).toFixed(2)}px)` : undefined,
                }}
              >
                {ch}
              </span>
            );
          })}
        </div>

        {/* scale ghosts only during the fastest frames (motion-blur stand-in) */}
        {trail > 0.03 && mark(scaleAt(f - 1.4), spinAt(f - 1.4), 0.14 * trail, 'gh2', true)}
        {trail > 0.03 && mark(scaleAt(f - 0.7), spinAt(f - 0.7), 0.26 * trail, 'gh1', true)}
        {mark(s, spin, 1, 'main')}

        {/* tagline */}
        <div
          style={{
            position: 'absolute', left: 0, right: 0, top: CY + 190, display: 'flex', flexDirection: 'column', alignItems: 'center',
            fontFamily: FONT.sans, fontWeight: 700, fontSize: 74, letterSpacing: '-0.025em', color: C.text, lineHeight: 1.18,
          }}
        >
          <div style={{ display: 'flex', gap: '0.26em', color: C.text2 }}>{tagline.slice(0, 2).map(tagWord)}</div>
          <div style={{ display: 'flex', gap: '0.26em', alignItems: 'baseline', color: C.text2 }}>{tagline.slice(2).map(tagWord)}</div>
        </div>
      </AbsoluteFill>
      <Vignette strength={0.5} inner={0.45} />
      <Grain opacity={0.08} />
    </AbsoluteFill>
  );
};


export const S9_EVENTS = { land: F0 + COLLAPSE[1] };
