// S4 · Auto-zoom (329–480) — Glint's real 9:16 export (auto-zoom on, the v2 RU landing take) +
// effects/fui-hud-moves A·reticle-lock-on, design v2. The export plays from the hero camera-monitor demo at rest
// (the invoice «Счёт № 0142»). On «Автозум» four thin solid corner marks (Signal blue — selection/focus, no glow)
// fly in from off-frame (10 f out-cubic, ≥1000 px), shrink 2.2→0.94→1 (swift then out) and bite onto the
// invoice's add-line row — exactly where both of Glint's zooms will land (autozoom-notes.json addBar) — on
// «находит». A small mono readout tag hangs off the top-left mark; it reports Glint's camera live:
// «АВТОЗУМ 1.0× · 00:00:05:10». The marks hold the lock (periphery pressed down a touch, a slow anticipation
// push) until the page starts to move (the demo's own push, out frame 183), then hand off (expand, fade); the
// tag detaches to the top-left HUD slot and keeps counting while Glint's own camera works: 1.4× on «где
// происходит действие», then the 2.6× punch onto «4 000,00 · Добавить» on «плавно приближает камеру», which
// lands and holds to the cut (the zoom-out starts 2 f before the cut — invisible). Live footage, no freeze.
import React from 'react';
import { AbsoluteFill, Easing, interpolate, OffthreadVideo, staticFile, useCurrentFrame } from 'remotion';
import { C, monoLabel, timecode } from '../theme';
import { EASE, SpeedBlur, mix, ramp } from '../lib/polish';
import notes from '../../public/footage/autozoom-notes.json';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s4.from;
const L = (w: string) => cue(w, F0) - F0;
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// Export frame at local 0. Chosen so Glint's 2.6× punch (out frames 249→267) lands on «приближает камеру» and
// holds to the cut; the monitor is at rest from out frame 114, the 1.4× push (199→223) falls on «действие».
const [Z1, Z2] = notes.zooms;
const START_FROM = 126;
const HANDOFF = 183 - START_FROM; // the demo's own push starts moving the page under the marks (out frame 183)

// target: the add-line row (input · qty · price · «Добавить») at rest (export px)
const R = notes.restTargetsAt5s.addBar;
const T = { x: R.x, y: R.y, w: R.w, h: R.h, r: 3 };
const PAD = { x: 14, y: 20 };
const TCX = T.x + T.w / 2;
const TCY = T.y + T.h / 2;

// reticle timing (card ratios): fly in on «Автозум», bite on «находит»
const LOCK = L('находит') - 2;
const FLY_IN = Math.max(L('автозум') - 1, LOCK - 30);
const FLY_END = FLY_IN + 10;
const SHRINK0 = FLY_IN + 6;
const UNDER = LOCK - 4;
const ARM_X = 26; // horizontal arm
const ARM_Y = 16; // vertical arm — short, so the four corners stay four corners on this low row
const THICK = 3;
const MARK = C.signalPaper; // the recorded page is the light landing → the paper-scope signal blue

// Glint's camera scale per export frame (its «smooth» easing ≈ in-out cubic), for the live readout
const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const seg = (f: number, a: number, b: number) => inOut(Math.min(1, Math.max(0, (f - a) / (b - a))));
const glintScale = (outFrame: number) => {
  const z1 = Z1.frames30 as { zoomInStart: number; fullyZoomed: number };
  const z2 = Z2.frames30 as { pushFrom1_4: number; fullyZoomed: number; zoomOutStart: number; atRest: number };
  if (outFrame < z2.pushFrom1_4) return mix(1, Z1.scale, seg(outFrame, z1.zoomInStart, z1.fullyZoomed));
  if (outFrame < z2.zoomOutStart) return mix(Z1.scale, Z2.scale, seg(outFrame, z2.pushFrom1_4, z2.fullyZoomed));
  return mix(Z2.scale, 1, seg(outFrame, z2.zoomOutStart, z2.atRest));
};
const HUD = { x: 72, y: 236 }; // the tag's top-left slot after it detaches

const flyAt = (f: number) => {
  const t = interpolate(f, [FLY_IN, FLY_END], [0, 1], { easing: Easing.out(Easing.cubic), ...clamp });
  return { x: (1 - t) * 900, y: (1 - t) * 1100 };
};
const shrinkAt = (f: number) =>
  f < UNDER ? mix(2.2, 0.94, ramp(f, SHRINK0, UNDER - SHRINK0, EASE.swift)) : mix(0.94, 1, ramp(f, UNDER, LOCK - UNDER, EASE.out));

export const S4AutoZoom: React.FC = () => {
  const frame = useCurrentFrame();

  const fly = flyAt(frame);
  const fly0 = flyAt(frame - 0.5);
  const fly1 = flyAt(frame + 0.5);
  // hand-off: as the page starts to move the marks open up a little and fade
  const handoff = ramp(frame, HANDOFF, 8, EASE.out);
  const bite = interpolate(frame, [LOCK, LOCK + 1, LOCK + 5], [0, 1, 0], clamp);
  // locked-hold breathing: the marks tick in by 1.5 % every ~20 f (a living lock, not a frozen frame)
  const breathe = frame > LOCK + 6 && frame < HANDOFF ? 1 - 0.015 * Math.max(0, Math.sin(((frame - LOCK - 6) / 20) * Math.PI * 2)) : 1;
  const sc = shrinkAt(frame) * (1 + 0.25 * handoff);
  const hw = ((T.w / 2 + PAD.x) * sc - 5 * bite) * breathe;
  const hh = ((T.h / 2 + PAD.y) * sc - 5 * bite) * breathe;
  const focus = interpolate(frame, [LOCK - 2, LOCK + 8], [0, 1], { easing: Easing.out(Easing.cubic), ...clamp }) * (1 - ramp(frame, HANDOFF, 8, EASE.out));
  const reticleOp = interpolate(frame, [FLY_IN, FLY_IN + 3], [0, 1], clamp) * (1 - handoff);
  const crossOp = 0.9 * (1 - ramp(frame, UNDER, 4, EASE.out));

  // anticipation push on the locked row (zero velocity at both ends), centred on the target
  const push = 1 + 0.035 * ramp(frame, LOCK, HANDOFF - LOCK, EASE.smooth);
  const pushPt = (x: number, y: number) => ({ x: TCX + (x - TCX) * push, y: TCY + (y - TCY) * push });

  // readout tag: appears on the bite under the bottom-left mark (over the table rows, so the invoice header stays
  // readable during the lock), detaches to the HUD slot on the hand-off
  const tagIn = ramp(frame, LOCK + 1, 6, EASE.out);
  const detach = ramp(frame, HANDOFF, 14, EASE.smooth);
  const anchorPt = pushPt(TCX - hw, TCY + hh + 12);
  const tagX = mix(anchorPt.x, HUD.x, detach);
  const tagTop = mix(anchorPt.y, HUD.y, detach);
  const outFrame = START_FROM + frame;
  // RU decimal comma, as Glint's own RU timeline writes it («1,4×»)
  const readout = `Автозум ${glintScale(outFrame).toFixed(1).replace('.', ',')}× · ${timecode(outFrame)}`;

  const corners = [
    { x: TCX - hw, y: TCY - hh, sx: 1, sy: 1 },
    { x: TCX + hw, y: TCY - hh, sx: -1, sy: 1 },
    { x: TCX - hw, y: TCY + hh, sx: 1, sy: -1 },
    { x: TCX + hw, y: TCY + hh, sx: -1, sy: -1 },
  ];
  const arm = (w: number, h: number): React.CSSProperties => ({
    position: 'absolute', left: 0, top: 0, width: w, height: h, background: MARK,
  });

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${push.toFixed(5)})`, transformOrigin: `${TCX}px ${TCY}px` }}>
        <OffthreadVideo src={staticFile('footage/glint-autozoom-9x16.mp4')} startFrom={START_FROM} muted style={{ width: 1080, height: 1920 }} />

        {/* focus: everything but the target pressed down a touch (neutral dim) */}
        {focus > 0.001 && (
          <div
            style={{
              position: 'absolute', left: T.x - PAD.x / 2, top: T.y - PAD.y / 2, width: T.w + PAD.x, height: T.h + PAD.y, borderRadius: T.r,
              pointerEvents: 'none', boxShadow: `0 0 0 3000px rgba(17,17,17,${(0.28 * focus).toFixed(3)})`,
            }}
          />
        )}

        {frame >= FLY_IN && reticleOp > 0.001 && (
          <SpeedBlur vx={fly1.x - fly0.x} vy={fly1.y - fly0.y} amount={0.3} max={22}>
            <div style={{ position: 'absolute', left: 0, top: 0, transform: `translate(${fly.x}px, ${fly.y}px)`, opacity: reticleOp }}>
              {corners.map((c, i) => (
                <div key={i} style={{ position: 'absolute', left: c.x, top: c.y, transform: `scale(${c.sx}, ${c.sy})`, transformOrigin: '0 0' }}>
                  <div style={arm(ARM_X, THICK)} />
                  <div style={arm(THICK, ARM_Y)} />
                </div>
              ))}
              {crossOp > 0.001 &&
                [0, 1].map((k) => (
                  <div
                    key={k}
                    style={{
                      position: 'absolute', left: TCX - (k ? 1 : 12), top: TCY - (k ? 12 : 1), width: k ? 2 : 24, height: k ? 24 : 2,
                      background: MARK, opacity: crossOp,
                    }}
                  />
                ))}
            </div>
          </SpeedBlur>
        )}
      </AbsoluteFill>

      {/* live readout of Glint's camera (screen space, so it never scales with the footage) */}
      {tagIn > 0.001 && (
        <div
          style={{
            position: 'absolute', left: tagX, top: tagTop, transform: `translateY(${((1 - tagIn) * -6).toFixed(2)}px)`,
            opacity: tagIn, height: 52, padding: '0 14px', display: 'flex', alignItems: 'center', borderRadius: 3,
            background: MARK, ...monoLabel(32, '#FFFFFF'),
          }}
        >
          {readout}
        </div>
      )}
    </AbsoluteFill>
  );
};

export const S4_EVENTS = { lock: F0 + LOCK };
