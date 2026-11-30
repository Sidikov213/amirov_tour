// S7 · Export (770–935) — the real export dialog (pages/export-ru.png, 2x) as a floating close-up, design v2.
// «MP4», «GIF», «4K» land on their spoken words as a plain mono line under the dialog (the landing's own
// «MP4 / GIF / 4K» metadata), each tied to the real control by a solid Signal-blue selection ring (latest at
// full strength, earlier ones quieter) — no pills, no gradient, no glow. On «вертикально» the dialog recedes and
// a Glint frame morphs from 16:9 (frame-16x9.png) to 9:16 (frame-9x16.png) — container aspect animates, the two
// real compositor stills cross-dissolve mid-morph — with a mono tag carrying the true output size, and plain
// «Reels · TikTok» labels landing on their words.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import layout from '../../public/pages/layout.json';
import { C, FONT, monoLabel } from '../theme';
import { EASE, bezier, mix, ramp } from '../lib/polish';
import { PageLayer } from '../lib/PageCam';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s7.from;
const L = (w: string) => cue(w, F0) - F0;
const EX = layout['export-ru.png'];
const D = EX.dialog;
const DC = { x: D.x + D.w / 2, y: D.y + D.h / 2 };
const ANCHOR = { x: 540, y: 690 };
const POP = bezier(0.34, 1.12, 0.64, 1); // a whisper of overshoot

type Target = { label: string; at: number; box: { x: number; y: number; w: number; h: number }; r: number };
const TARGETS: Target[] = [
  { label: 'MP4', at: L('mp4') - 3, box: EX.mp4Card, r: 6 },
  { label: 'GIF', at: L('gif') - 3, box: EX.gifCard, r: 6 },
  { label: '4K', at: L('4k') - 3, box: EX.segment4k, r: 4 },
];

const MORPH0 = L('вертикально') - 4;
const MORPH = 24;
const OUT0 = MORPH0 - 12; // dialog recedes (gone before the frame lands)
const DIALOG_R = 8; // v2 dialog radius (CSS px)

export const S7Export: React.FC = () => {
  const frame = useCurrentFrame();

  // ── phase A: dialog close-up ──
  const enter = ramp(frame, 0, 12, EASE.snappy);
  const out = ramp(frame, OUT0, 10, bezier(0.5, 0, 0.75, 0));
  const zoom = mix(1.3, 1.34, ramp(frame, 0, OUT0, EASE.smooth)) * mix(1.03, 1, enter) * mix(1, 0.9, out);
  const dialogOp = enter * (1 - out);
  const sx = (x: number) => ANCHOR.x + (x - DC.x) * zoom;
  const sy = (y: number) => ANCHOR.y + (y - DC.y) * zoom;

  // latest target index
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
  const xf = ramp(frame, MORPH0 + 10, 4, EASE.linear); // stills cross-dissolve at the morph's midpoint (short: two framings never ghost for long)
  const labels = [
    { text: 'Reels', at: L('reels') - 6 },
    { text: 'TikTok', at: L('tiktok') - 6 }, // settles 15 f before the cut
  ];

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      {dialogOp > 0.001 && (
        <AbsoluteFill style={{ opacity: dialogOp, filter: out > 0.01 ? `blur(${(out * 10).toFixed(2)}px)` : undefined }}>
          {/* the dialog only, clipped to its rect, floating (a dialog is a floating layer: one soft neutral shadow) */}
          <div
            style={{
              position: 'absolute', left: sx(D.x), top: sy(D.y), width: D.w * zoom, height: D.h * zoom, borderRadius: DIALOG_R * zoom, overflow: 'hidden',
              boxShadow: `0 0 0 1px ${C.line}, 0 40px 90px -30px rgba(0,0,0,0.6)`,
            }}
          >
            <div style={{ position: 'absolute', left: -sx(D.x), top: -sy(D.y), width: 1080, height: 1920 }}>
              <PageLayer src="pages/export-ru.png" pageW={1440} pageH={900} cam={{ cx: DC.x, cy: DC.y, zoom }} anchor={ANCHOR}>
                {TARGETS.map((t, i) => {
                  const p = ramp(frame, t.at, 12, POP);
                  if (p <= 0.001) return null;
                  const pad = 4;
                  const hot = i === latest;
                  return (
                    <div
                      key={t.label}
                      style={{
                        position: 'absolute', left: t.box.x - pad, top: t.box.y - pad, width: t.box.w + pad * 2, height: t.box.h + pad * 2,
                        borderRadius: t.r + pad, boxSizing: 'border-box', border: `2px solid ${C.signal}`,
                        opacity: Math.min(1, p) * (hot ? 1 : 0.45),
                        transform: `scale(${mix(1.06, 1, Math.min(1, p)).toFixed(4)})`,
                      }}
                    />
                  );
                })}
              </PageLayer>
            </div>
          </div>

          {/* format line — plain mono, like the landing's metadata */}
          <div
            style={{
              position: 'absolute', left: 0, right: 0, top: sy(D.y + D.h) + 84, display: 'flex', justifyContent: 'center', alignItems: 'baseline', gap: 28,
              ...monoLabel(64, C.text), letterSpacing: '0.02em',
            }}
          >
            {TARGETS.map((t, i) => {
              const into = ramp(frame, t.at, 8, EASE.out);
              return (
                <React.Fragment key={t.label}>
                  {i > 0 && <span style={{ color: C.text3, opacity: into }}>/</span>}
                  <span
                    style={{
                      display: 'inline-block', opacity: into, color: i === latest ? C.text : C.text2,
                      transform: `translateY(${((1 - into) * 18).toFixed(2)}px)`,
                      filter: into < 0.999 ? `blur(${((1 - into) * 5).toFixed(2)}px)` : undefined,
                    }}
                  >
                    {t.label}
                  </span>
                </React.Fragment>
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
              position: 'absolute', left: 540 - cw / 2, top: cy - ch / 2, width: cw, height: ch, borderRadius: 8, overflow: 'hidden',
              opacity: appear, transform: `scale(${mix(0.92, 1, appear).toFixed(4)})`,
              boxShadow: `0 0 0 1px ${C.line}`,
            }}
          >
            <Img src={staticFile('stills/frame-16x9.png')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            <Img src={staticFile('stills/frame-9x16.png')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: xf }} />
            {/* ratio + true output size */}
            <div
              style={{
                position: 'absolute', left: 18, top: 18, height: 48, padding: '0 14px', borderRadius: 3, display: 'flex', alignItems: 'center', gap: 12,
                background: 'rgba(17,17,17,0.86)', ...monoLabel(26, C.text),
              }}
            >
              <span>{m < 0.5 ? '16:9' : '9:16'}</span>
              <span style={{ color: C.text3 }}>{m < 0.5 ? '1920×1080' : '1080×1920'}</span>
            </div>
          </div>
          <div style={{ position: 'absolute', left: 0, right: 0, top: cy + 889 / 2 + 48, display: 'flex', justifyContent: 'center', alignItems: 'baseline', gap: 24 }}>
            {labels.map((l, i) => {
              const into = ramp(frame, l.at, 8, EASE.out);
              return (
                <React.Fragment key={l.text}>
                  {i > 0 && <span style={{ fontFamily: FONT.sans, fontWeight: 700, fontSize: 60, color: C.text3, opacity: into }}>·</span>}
                  <div
                    style={{
                      fontFamily: FONT.sans, fontWeight: 700, fontSize: 60, letterSpacing: '-0.02em', color: C.text,
                      opacity: into, transform: `translateY(${((1 - into) * 18).toFixed(2)}px)`,
                      filter: into < 0.999 ? `blur(${((1 - into) * 5).toFixed(2)}px)` : undefined,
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
    </AbsoluteFill>
  );
};
