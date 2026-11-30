// S7 · Export (770–935) — the real export dialog (pages/export-ru.png, 2x) as a floating close-up.
// Format chips «MP4», «GIF», «4K» pop on their spoken words, each tied to the real control with a gradient ring
// (latest chip gradient-filled, earlier ones settle to glass). On «вертикально» the dialog recedes and a Glint
// frame morphs from 16:9 (frame-16x9.png) to 9:16 (frame-9x16.png) — container aspect animates, the two real
// compositor stills cross-dissolve mid-morph — and «Reels» · «TikTok» labels land on their words.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import layout from '../../public/pages/layout.json';
import { C, FONT, GLINT_GRADIENT } from '../theme';
import { EASE, Grain, Vignette, alpha, bezier, mix, ramp } from '../lib/polish';
import { PageLayer } from '../lib/PageCam';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s7.from;
const L = (w: string) => cue(w, F0) - F0;
const EX = layout['export-ru.png'];
const D = EX.dialog;
const DC = { x: D.x + D.w / 2, y: D.y + D.h / 2 };
const ANCHOR = { x: 540, y: 690 };
const POP = bezier(0.34, 1.3, 0.64, 1);

type Target = { label: string; at: number; box: { x: number; y: number; w: number; h: number }; r: number };
const TARGETS: Target[] = [
  { label: 'MP4', at: L('mp4') - 3, box: EX.mp4Card, r: 12 },
  { label: 'GIF', at: L('gif') - 3, box: EX.gifCard, r: 12 },
  { label: '4K', at: L('4k') - 3, box: EX.segment4k, r: 8 },
];

const MORPH0 = L('вертикально') - 4;
const MORPH = 24;
const OUT0 = MORPH0 - 12; // dialog recedes (gone before the frame lands)

export const S7Export: React.FC = () => {
  const frame = useCurrentFrame();

  // ── phase A: dialog close-up ──
  const enter = ramp(frame, 0, 12, EASE.snappy);
  const out = ramp(frame, OUT0, 10, bezier(0.5, 0, 0.75, 0));
  const zoom = mix(1.3, 1.34, ramp(frame, 0, OUT0, EASE.smooth)) * mix(1.03, 1, enter) * mix(1, 0.9, out);
  const dialogOp = enter * (1 - out);
  const sx = (x: number) => ANCHOR.x + (x - DC.x) * zoom;
  const sy = (y: number) => ANCHOR.y + (y - DC.y) * zoom;

  // latest chip index
  let latest = -1;
  TARGETS.forEach((t, i) => {
    if (frame >= t.at) latest = i;
  });

  // ── phase B: aspect morph ──
  const m = ramp(frame, MORPH0, MORPH, bezier(0.65, 0, 0.25, 1));
  const appear = ramp(frame, MORPH0 - 3, 9, EASE.snappy);
  const cw = mix(900, 500, m);
  const ch = mix(506, 889, m);
  const cy = 700;
  const xf = ramp(frame, MORPH0 + 7, 9, EASE.linear); // stills cross-dissolve mid-morph
  const labels = [
    { text: 'Reels', at: L('reels') - 6 },
    { text: 'TikTok', at: L('tiktok') - 6 }, // settles 15 f before the cut
  ];

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      {/* faint glow behind the content */}
      <div style={{ position: 'absolute', left: 90, top: 330, width: 900, height: 760, borderRadius: '50%', background: GLINT_GRADIENT, filter: 'blur(150px)', opacity: 0.14 }} />

      {dialogOp > 0.001 && (
        <AbsoluteFill style={{ opacity: dialogOp, filter: out > 0.01 ? `blur(${(out * 10).toFixed(2)}px)` : undefined }}>
          {/* the dialog only, clipped to its rounded rect, floating with a soft shadow */}
          <div
            style={{
              position: 'absolute', left: sx(D.x), top: sy(D.y), width: D.w * zoom, height: D.h * zoom, borderRadius: 18 * zoom, overflow: 'hidden',
              boxShadow: `0 0 0 1px ${C.hairlineStrong}, 0 50px 120px -30px rgba(0,0,0,0.85)`,
            }}
          >
            <div style={{ position: 'absolute', left: -sx(D.x), top: -sy(D.y), width: 1080, height: 1920 }}>
              <PageLayer src="pages/export-ru.png" pageW={1440} pageH={900} cam={{ cx: DC.x, cy: DC.y, zoom }} anchor={ANCHOR}>
                {TARGETS.map((t, i) => {
                  const p = ramp(frame, t.at, 14, POP);
                  if (p <= 0.001) return null;
                  const pad = 5;
                  const hot = i === latest;
                  return (
                    <div
                      key={t.label}
                      style={{
                        position: 'absolute', left: t.box.x - pad, top: t.box.y - pad, width: t.box.w + pad * 2, height: t.box.h + pad * 2,
                        borderRadius: t.r + pad, padding: 2.5, boxSizing: 'border-box',
                        background: GLINT_GRADIENT, opacity: Math.min(1, p) * (hot ? 1 : 0.55),
                        transform: `scale(${mix(1.08, 1, Math.min(1, p)).toFixed(4)})`,
                        WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
                        WebkitMaskComposite: 'xor',
                        maskComposite: 'exclude',
                        boxShadow: hot ? `0 0 18px ${alpha(C.coral, 0.45)}` : undefined,
                      }}
                    />
                  );
                })}
              </PageLayer>
            </div>
          </div>

          {/* format chips */}
          <div style={{ position: 'absolute', left: 0, right: 0, top: sy(D.y + D.h) + 70, display: 'flex', justifyContent: 'center', gap: 26 }}>
            {TARGETS.map((t, i) => {
              const p = ramp(frame, t.at, 14, POP);
              const into = ramp(frame, t.at, 8, EASE.out);
              const hot = i === latest;
              const settle = hot ? 0 : ramp(frame, TARGETS[i + 1]?.at ?? 1e9, 8, EASE.out);
              return (
                <div
                  key={t.label}
                  style={{
                    height: 100, minWidth: 150, padding: '0 34px', borderRadius: 50, display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontFamily: FONT.sans, fontWeight: 800, fontSize: 54, letterSpacing: '-0.02em',
                    color: hot ? '#160B06' : C.text,
                    background: hot ? GLINT_GRADIENT : 'rgba(23,23,31,0.9)',
                    boxShadow: hot
                      ? `inset 0 1px 0 rgba(255,255,255,0.45), 0 20px 44px -14px ${alpha(C.coral, 0.6)}`
                      : `inset 0 1px 0 rgba(255,255,255,0.08), 0 0 0 1px ${alpha('#FFFFFF', 0.1 + 0.04 * (1 - settle))}`,
                    opacity: into,
                    transform: `translateY(${((1 - into) * 24).toFixed(2)}px) scale(${mix(0.8, 1, p).toFixed(4)})`,
                    filter: into < 0.999 ? `blur(${((1 - into) * 6).toFixed(2)}px)` : undefined,
                  }}
                >
                  {t.label}
                </div>
              );
            })}
          </div>
        </AbsoluteFill>
      )}

      {/* phase B: the aspect morph */}
      {appear > 0.001 && (
        <>
          <div
            style={{
              position: 'absolute', left: 540 - cw / 2, top: cy - ch / 2, width: cw, height: ch, borderRadius: 30, overflow: 'hidden',
              opacity: appear, transform: `scale(${mix(0.92, 1, appear).toFixed(4)})`,
              boxShadow: `0 0 0 1.5px ${alpha('#FFFFFF', 0.14)}, 0 50px 110px -30px rgba(0,0,0,0.9)`,
            }}
          >
            <Img src={staticFile('stills/frame-16x9.png')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            <Img src={staticFile('stills/frame-9x16.png')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: xf }} />
            {/* ratio badge */}
            <div
              style={{
                position: 'absolute', left: 22, top: 22, height: 54, padding: '0 18px', borderRadius: 27, display: 'flex', alignItems: 'center',
                background: 'rgba(10,10,15,0.7)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14)',
                fontFamily: FONT.sans, fontWeight: 700, fontSize: 32, color: C.text, letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums',
              }}
            >
              {m < 0.5 ? '16:9' : '9:16'}
            </div>
          </div>
          <div style={{ position: 'absolute', left: 0, right: 0, top: cy + 889 / 2 + 44, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 22 }}>
            {labels.map((l, i) => {
              const p = ramp(frame, l.at, 14, POP);
              const into = ramp(frame, l.at, 8, EASE.out);
              return (
                <React.Fragment key={l.text}>
                  {i > 0 && <span style={{ width: 10, height: 10, borderRadius: 5, background: C.text3, opacity: into }} />}
                  <div
                    style={{
                      height: 84, padding: '0 34px', borderRadius: 42, display: 'flex', alignItems: 'center',
                      fontFamily: FONT.sans, fontWeight: 800, fontSize: 44, letterSpacing: '-0.02em', color: C.text,
                      background: 'rgba(23,23,31,0.9)', boxShadow: `inset 0 1px 0 rgba(255,255,255,0.08), 0 0 0 1px rgba(255,255,255,0.12)`,
                      opacity: into, transform: `translateY(${((1 - into) * 20).toFixed(2)}px) scale(${mix(0.84, 1, p).toFixed(4)})`,
                      filter: into < 0.999 ? `blur(${((1 - into) * 6).toFixed(2)}px)` : undefined,
                    }}
                  >
                    {l.text}
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </>
      )}
      <Vignette strength={0.4} inner={0.5} />
      <Grain opacity={0.04} />
    </AbsoluteFill>
  );
};
