// S7 · Export (770–935) — the real export dialog (pages/export-ru.png, 2x) as a close-up, design v2.
// Hard cut onto the whole dialog (no fade from empty). A PageCam then flies to the real controls as they are
// spoken: «MP4» → push in (2.0×) onto the MP4 card, «GIF» → pan to the GIF card, «до 4K» → pull back to the
// whole dialog where the MP4 card and the 4K segment are marked together. Truthfulness: Glint has no 4K GIF
// (GIF hides the resolution row, max width 1080), so the GIF mark is gone before the 4K mark lands and the
// plain mono line reads «MP4 до 4K · GIF». Marks are annotation rings in Signal blue with a clear gap outside
// each control (so they never read as the product's own selected state) — no pills, no gradient, no glow.
// On «вертикально» the dialog recedes and a Glint frame morphs from 16:9 (frame-16x9.png) to 9:16
// (frame-9x16.png): the container's shape animates with the content masked inside, and the content hard-
// switches at the morph's midpoint (no double exposure); a mono tag carries the true output size, then plain
// «Reels · TikTok» labels land on their words.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import layout from '../../public/pages/layout.json';
import { C, FONT, GUTTER, monoLabel } from '../theme';
import { EASE, SpeedBlur, bezier, mix, ramp } from '../lib/polish';
import { CamKey, PageLayer, camFromKeys, toScreen } from '../lib/PageCam';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s7.from;
const L = (w: string) => cue(w, F0) - F0;
const EX = layout['export-ru.png'];
const D = EX.dialog;
const ANCHOR = { x: 540, y: 760 };
const POP = bezier(0.34, 1.12, 0.64, 1); // a whisper of overshoot
const CAM_EASE = bezier(0.55, 0, 0.18, 1); // cursor-flyover camera curve (as S6)

// ── when the marks land (local frames) ──
const AT_MP4 = L('mp4') - 4;
const AT_GIF = L('gif') - 4;
const AT_4K = L('4k') - 4;
const GIF_OUT = AT_GIF + 8; // the GIF mark clears while the camera pulls back, before the 4K mark lands

// ── camera (page CSS px; anchor = screen point the cam centre lands on) ──
const WHOLE = { cx: D.x + D.w / 2, cy: 360 }; // whole dialog, y ≈ 432–1207 on screen
// close-ups at 1.75×: the dialog's top at y ≈ 300 (under the mono line), its bottom at ≈ 1340 (above the captions)
const KEYS: CamKey[] = [
  { frame: 0, ...WHOLE, zoom: 1.3 },
  { frame: AT_MP4 - 11, ...WHOLE, zoom: 1.31 },
  { frame: AT_MP4 + 1, cx: 616, cy: 371, zoom: 1.75 }, // dialog's left edge at x ≈ 40: MP4 card on the gutter, WebM, 1080p
  { frame: AT_GIF - 11, cx: 620, cy: 371, zoom: 1.77 },
  { frame: AT_GIF + 1, cx: 824, cy: 371, zoom: 1.75 }, // dialog's right edge at x ≈ 1040: GIF card
  { frame: AT_GIF + 6, cx: 826, cy: 371, zoom: 1.76 },
  { frame: AT_4K + 4, ...WHOLE, zoom: 1.34 }, // pulled back: MP4 card + 4K segment in one frame
  { frame: 200, ...WHOLE, zoom: 1.38 },
];
const camAt = (f: number) => camFromKeys(KEYS, f, CAM_EASE);

type Target = { key: string; box: { x: number; y: number; w: number; h: number }; r: number; at: number };
const TARGETS: Target[] = [
  { key: 'mp4', box: EX.mp4Card, r: 6, at: AT_MP4 },
  { key: 'gif', box: EX.gifCard, r: 6, at: AT_GIF },
  { key: '4k', box: EX.segment4k, r: 4, at: AT_4K },
];
// ring strength per frame: the latest mark is at full strength; MP4 rests quieter while GIF is marked and comes
// back to full when 4K lands (MP4 up to 4K); the GIF mark fades out (4 f) before the 4K mark lands.
const ringOp = (key: string, f: number) => {
  if (key === 'mp4') return f < AT_GIF ? 1 : f < AT_4K ? mix(1, 0.45, ramp(f, AT_GIF, 4, EASE.out)) : mix(0.45, 1, ramp(f, AT_4K, 4, EASE.out));
  if (key === 'gif') return 1 - ramp(f, GIF_OUT, 4, EASE.linear);
  return 1;
};
const RING_GAP = 10; // screen px between the control's edge and the ring — reads as annotation, not UI state
const RING_W = 3; // screen px

const MORPH0 = L('вертикально') - 4;
const MORPH = 24;
const OUT0 = MORPH0 - 12; // dialog recedes (gone before the frame lands)
const DIALOG_R = 8; // v2 dialog radius (CSS px)

// mono format line (top-left on the gutter): «MP4» → «MP4 · GIF» → «MP4 до 4K · GIF». JetBrains Mono is
// monospaced (600/1000 em advance) + 0.02 em tracking → every glyph is 0.62 em wide, so the inserted « до 4K»
// can open to its exact width.
const LINE_SIZE = 60;
const CH = 0.62 * LINE_SIZE;

export const S7Export: React.FC = () => {
  const frame = useCurrentFrame();

  // ── phase A: dialog close-up (full opacity from the cut) ──
  const out = ramp(frame, OUT0, 10, bezier(0.5, 0, 0.75, 0));
  const cam0 = camAt(frame);
  const cam = { ...cam0, zoom: cam0.zoom * mix(1, 0.9, out) };
  const dialogOp = 1 - out;
  const sp = (p: { x: number; y: number }) => toScreen(cam, p, ANCHOR);
  const tl = sp({ x: D.x, y: D.y });
  const va = toScreen(camAt(frame + 0.5), { x: 720, y: 400 }, ANCHOR);
  const vb = toScreen(camAt(frame - 0.5), { x: 720, y: 400 }, ANCHOR);

  // format line tokens
  const inMp4 = ramp(frame, AT_MP4, 8, EASE.out);
  const inGif = ramp(frame, AT_GIF, 8, EASE.out);
  const in4k = ramp(frame, AT_4K, 10, EASE.out);
  const latest = frame >= AT_4K ? '4k' : frame >= AT_GIF ? 'gif' : 'mp4';
  const tok = (into: number, hot: boolean): React.CSSProperties => ({
    display: 'inline-block', opacity: into, color: hot ? C.text : C.text2,
    transform: `translateY(${((1 - into) * 14).toFixed(2)}px)`,
    filter: into < 0.999 ? `blur(${((1 - into) * 4).toFixed(2)}px)` : undefined,
  });

  // ── phase B: aspect morph ──
  const m = ramp(frame, MORPH0, MORPH, bezier(0.65, 0, 0.25, 1));
  const appear = ramp(frame, MORPH0 - 3, 9, EASE.snappy);
  const cw = mix(900, 500, m);
  const ch = mix(506, 889, m);
  const cy = 700;
  const labels = [
    { text: 'Reels', at: L('reels') - 6 },
    { text: 'TikTok', at: L('tiktok') - 6 }, // settles 15 f before the cut
  ];

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      {dialogOp > 0.001 && (
        <AbsoluteFill style={{ opacity: dialogOp, filter: out > 0.01 ? `blur(${(out * 10).toFixed(2)}px)` : undefined }}>
          <SpeedBlur vx={va.x - vb.x} vy={va.y - vb.y} amount={0.09} max={8}>
            {/* the dialog only, clipped to its rect, floating (a dialog is a floating layer: one soft neutral shadow) */}
            <div
              style={{
                position: 'absolute', left: tl.x, top: tl.y, width: D.w * cam.zoom, height: D.h * cam.zoom, borderRadius: DIALOG_R * cam.zoom, overflow: 'hidden',
                boxShadow: `0 0 0 1px ${C.line}, 0 40px 90px -30px rgba(0,0,0,0.6)`,
              }}
            >
              <div style={{ position: 'absolute', left: -tl.x, top: -tl.y, width: 1080, height: 1920 }}>
                <PageLayer src="pages/export-ru.png" pageW={1440} pageH={900} cam={cam} anchor={ANCHOR} />
              </div>
            </div>
            {/* annotation rings (screen space: constant gap and stroke at any zoom) */}
            {TARGETS.map((t) => {
              const p = ramp(frame, t.at, 12, POP);
              const op = Math.min(1, p) * ringOp(t.key, frame);
              if (p <= 0.001 || op <= 0.001) return null;
              const a = sp({ x: t.box.x, y: t.box.y });
              const w = t.box.w * cam.zoom;
              const h = t.box.h * cam.zoom;
              const g = RING_GAP + RING_W;
              return (
                <div
                  key={t.key}
                  style={{
                    position: 'absolute', left: a.x - g, top: a.y - g, width: w + 2 * g, height: h + 2 * g,
                    borderRadius: t.r * cam.zoom + g, boxSizing: 'border-box', border: `${RING_W}px solid ${C.signal}`,
                    opacity: op, transform: `scale(${mix(1.05, 1, Math.min(1, p)).toFixed(4)})`,
                  }}
                />
              );
            })}
          </SpeedBlur>

          {/* format line — plain mono metadata, left-aligned on the gutter above the dialog */}
          <div
            style={{
              position: 'absolute', left: GUTTER, top: 190, display: 'flex', alignItems: 'flex-start',
              ...monoLabel(LINE_SIZE, C.text), letterSpacing: '0.02em', lineHeight: 1.2,
            }}
          >
            <span style={tok(inMp4, latest !== 'gif')}>MP4</span>
            <span style={{ display: 'inline-block', overflow: 'hidden', maxWidth: mix(0, 6 * CH + 1, in4k), opacity: in4k }}>
              <span style={{ color: C.text3 }}>&nbsp;до&nbsp;</span>
              <span style={{ ...tok(in4k, true), display: 'inline' }}>4K</span>
            </span>
            <span style={tok(inGif, latest === 'gif')}>
              <span style={{ color: C.text3 }}>&nbsp;·&nbsp;</span>GIF
            </span>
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
            {/* content masked by the morphing container; hard switch at the midpoint (no ghosted double exposure) */}
            <Img src={staticFile(m < 0.5 ? 'stills/frame-16x9.png' : 'stills/frame-9x16.png')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            {/* ratio + true output size */}
            <div
              style={{
                position: 'absolute', left: 18, top: 18, height: 54, padding: '0 16px', borderRadius: 3, display: 'flex', alignItems: 'center', gap: 14,
                background: 'rgba(17,17,17,0.86)', ...monoLabel(32, C.text),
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
