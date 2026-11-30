// S4 · Auto-zoom (329–480) — Glint's real 9:16 export (auto-zoom on, RU landing) + effects/fui-hud-moves
// A·reticle-lock-on, design v2. The export plays from the section at rest. On «Автозум» four thin solid corner
// marks (Signal blue — selection/focus, 3 px, no glow) fly in from off-frame (10 f out-cubic, ≥1000 px), shrink
// 2.2→0.94→1 (swift then out) and bite onto the card Glint is about to zoom into on «находит»; a small mono
// readout tag hangs off the top-left mark with the true plan of Glint's own zoom (scale and start time from
// footage/autozoom-notes.json, e.g. «АВТОЗУМ 2.6× · 00:10.9»). The marks hold the lock (periphery pressed
// down a touch, a slow anticipation push) until Glint's camera starts its push on «плавно приближает» — the
// marks hand off (expand with the camera, fade) and the live zoomed footage plays to the cut. No freeze.
import React from 'react';
import { AbsoluteFill, Easing, interpolate, OffthreadVideo, staticFile, useCurrentFrame } from 'remotion';
import { C, monoLabel } from '../theme';
import { EASE, SpeedBlur, mix, ramp } from '../lib/polish';
import notes from '../../public/footage/autozoom-notes.json';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s4.from;
const L = (w: string) => cue(w, F0) - F0;
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

const START_FROM = 232; // export frame: camera at rest on the Features grid (recording cut to Features at 230.4)
const ZOOM_START = 329 - START_FROM; // local frame Glint's 2.6× push begins (zoom segment out 10.95 s)

// target: the «Автозум, который следует за действием» card (screen px of the export at rest)
const T = { x: 83, y: 955, w: 451, h: 176, r: 16 };
const PAD = 16;
const TCX = T.x + T.w / 2;
const TCY = T.y + T.h / 2;

// reticle timing (card ratios): fly in on «Автозум», bite on «находит»
const LOCK = L('находит') - 2;
const FLY_IN = Math.max(L('автозум') - 1, LOCK - 30);
const FLY_END = FLY_IN + 10;
const SHRINK0 = FLY_IN + 6;
const UNDER = LOCK - 4;
const ARM = 46;
const THICK = 4;
const MARK = C.signalPaper; // the recorded page is the light landing → the paper-scope signal blue

// readout: the zoom Glint itself found (autozoom-notes.json → the zoom that starts inside this shot)
const Z = notes.zooms[notes.zooms.length - 1];
const fmtT = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const READOUT = `Автозум ${Z.scale.toFixed(1)}× · ${fmtT(Z.outStart)}`;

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
  // hand-off: Glint's camera eases in over 24 f — the marks grow with it (approx.) and fade early
  const camApprox = 1 + (Z.scale - 1) * 0.875 * EASE.smooth(Math.min(1, Math.max(0, (frame - ZOOM_START) / 24)));
  const handoff = ramp(frame, ZOOM_START + 2, 8, EASE.out);
  const bite = interpolate(frame, [LOCK, LOCK + 1, LOCK + 5], [0, 1, 0], clamp);
  // locked-hold breathing: the marks tick in by 1.5 % every ~20 f (a living lock, not a frozen frame)
  const breathe = frame > LOCK + 6 && frame < ZOOM_START ? 1 - 0.015 * Math.max(0, Math.sin(((frame - LOCK - 6) / 20) * Math.PI * 2)) : 1;
  const sc = shrinkAt(frame) * camApprox;
  const hw = ((T.w / 2 + PAD) * sc - 6 * bite) * breathe;
  const hh = ((T.h / 2 + PAD) * sc - 6 * bite) * breathe;
  const focus = interpolate(frame, [LOCK - 2, LOCK + 8], [0, 1], { easing: Easing.out(Easing.cubic), ...clamp }) * (1 - ramp(frame, ZOOM_START, 6, EASE.out));
  const reticleOp = interpolate(frame, [FLY_IN, FLY_IN + 3], [0, 1], clamp) * (1 - handoff);
  const crossOp = 0.9 * (1 - ramp(frame, UNDER, 4, EASE.out));
  const tag = ramp(frame, LOCK + 1, 6, EASE.out) * (1 - handoff);

  // anticipation push on the locked card (before Glint's real zoom takes over; zero velocity at both ends)
  const push = 1 + 0.035 * ramp(frame, LOCK, ZOOM_START - LOCK, EASE.smooth);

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
              position: 'absolute', left: T.x, top: T.y, width: T.w, height: T.h, borderRadius: T.r, pointerEvents: 'none',
              boxShadow: `0 0 0 3000px rgba(17,17,17,${(0.28 * focus).toFixed(3)})`,
            }}
          />
        )}

        {frame >= FLY_IN && reticleOp > 0.001 && (
          <SpeedBlur vx={fly1.x - fly0.x} vy={fly1.y - fly0.y} amount={0.3} max={22}>
            <div style={{ position: 'absolute', left: 0, top: 0, transform: `translate(${fly.x}px, ${fly.y}px)`, opacity: reticleOp }}>
              {corners.map((c, i) => (
                <div key={i} style={{ position: 'absolute', left: c.x, top: c.y, transform: `scale(${c.sx}, ${c.sy})`, transformOrigin: '0 0' }}>
                  <div style={arm(ARM, THICK)} />
                  <div style={arm(THICK, ARM)} />
                </div>
              ))}
              {crossOp > 0.001 &&
                [0, 1].map((k) => (
                  <div
                    key={k}
                    style={{
                      position: 'absolute', left: TCX - (k ? 1 : 14), top: TCY - (k ? 14 : 1), width: k ? 2 : 28, height: k ? 28 : 2,
                      background: MARK, opacity: crossOp,
                    }}
                  />
                ))}
              {/* readout tag hanging off the top-left mark */}
              {tag > 0.001 && (
                <div
                  style={{
                    position: 'absolute', left: TCX - hw, top: TCY - hh - 14, transform: `translateY(-100%) translateY(${((1 - tag) * 6).toFixed(2)}px)`,
                    opacity: tag, height: 44, padding: '0 12px', display: 'flex', alignItems: 'center', borderRadius: 3,
                    background: MARK, ...monoLabel(24, '#FFFFFF'),
                  }}
                >
                  {READOUT}
                </div>
              )}
            </div>
          </SpeedBlur>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const S4_EVENTS = { lock: F0 + LOCK };
