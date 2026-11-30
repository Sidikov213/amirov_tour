// S4 · Auto-zoom (334–480) — Glint's real 9:16 export (auto-zoom on) + effects/fui-hud-moves A·reticle-lock-on.
// The export plays from the Features grid at rest (out frame 223). On «Авто-зум» four L corners fly in from
// off-frame (10 f out-cubic, ≥1000 px), shrink 2.2→0.94→1 (swift then out) and bite onto the card where the
// activity is (the live typing demo), just before Glint's own camera starts its 2.6× push (out frame 252 ≈
// «находит»). Bite frame: target lifts (clipped, top-lit), the «Авто-зум» chip pops. As the camera moves the
// reticle hands off (expands + fades) and the chip glides to the top. The zoom's hold is held (freeze of the
// export's zoomed frame) under a slow push for «плавно приближает камеру».
import React from 'react';
import { AbsoluteFill, Easing, Freeze, interpolate, OffthreadVideo, staticFile, useCurrentFrame } from 'remotion';
import { C, FONT, GLINT_GRADIENT } from '../theme';
import { EASE, Grain, SpeedBlur, alpha, mix, ramp } from '../lib/polish';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s4.from;
const L = (w: string) => cue(w, F0) - F0;
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

const START_FROM = 223; // export frame: camera at rest on the Features grid (just after the recording's own cut)
const ZOOM_START = 252 - START_FROM; // local frame Glint's 2.6× push begins
const HOLD_END = 293 - START_FROM; // last zoomed frame before Glint eases back out → freeze from here

// target: the «Auto-zoom that follows the action» card (screen px of the export at rest)
const T = { x: 84, y: 948, w: 449, h: 160, r: 16 };
const PAD = 16;
const TCX = T.x + T.w / 2;
const TCY = T.y + T.h / 2;

// reticle timing (card ratios), biting 2 f before the camera moves
const LOCK = ZOOM_START - 2;
const FLY_IN = Math.max(L('авто-зум') - 1, LOCK - 20);
const FLY_END = FLY_IN + 10;
const SHRINK0 = FLY_IN + 6;
const UNDER = LOCK - 4;
const ARM = 54;
const THICK = 6;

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
  // hand-off: Glint's camera eases in over 24 f — the reticle grows with it (approx.) and fades early
  const camApprox = 1 + 1.4 * EASE.smooth(Math.min(1, Math.max(0, (frame - ZOOM_START) / 24)));
  const handoff = ramp(frame, ZOOM_START + 2, 8, EASE.out);
  const bite = interpolate(frame, [LOCK, LOCK + 1, LOCK + 5], [0, 1, 0], clamp);
  const sc = shrinkAt(frame) * camApprox;
  const hw = (T.w / 2 + PAD) * sc - 6 * bite;
  const hh = (T.h / 2 + PAD) * sc - 6 * bite;
  const glow = interpolate(frame, [LOCK, LOCK + 3, LOCK + 10], [0, 0.22, 0.08], clamp) * (1 - handoff);
  const focus = interpolate(frame, [LOCK - 2, LOCK + 8], [0, 1], { easing: Easing.out(Easing.cubic), ...clamp }) * (1 - ramp(frame, ZOOM_START, 6, EASE.out));
  const reticleOp = interpolate(frame, [FLY_IN, FLY_IN + 3], [0, 1], clamp) * (1 - handoff);

  // chip: pops on the bite above the reticle, then glides to the top-centre and stays
  const chipPop = interpolate(frame, [LOCK + 1, LOCK + 11], [0, 1], { easing: Easing.out(Easing.back(1.6)), ...clamp });
  const glide = ramp(frame, ZOOM_START + 2, 16, EASE.smooth);
  const chipX = mix(T.x - PAD + 2, 540, glide);
  const chipY = mix(T.y - PAD - 92, 236, glide);

  // slow push on the held zoom ("плавно приближает камеру")
  const push = 1 + 0.07 * ramp(frame, L('плавно') - 6, SHOTS.s4.dur - (L('плавно') - 6), EASE.smooth);

  const corners = [
    { x: TCX - hw, y: TCY - hh, sx: 1, sy: 1 },
    { x: TCX + hw, y: TCY - hh, sx: -1, sy: 1 },
    { x: TCX - hw, y: TCY + hh, sx: 1, sy: -1 },
    { x: TCX + hw, y: TCY + hh, sx: -1, sy: -1 },
  ];
  const arm = (w: number, h: number): React.CSSProperties => ({
    position: 'absolute', left: 0, top: 0, width: w, height: h, borderRadius: 3,
    background: C.coral, boxShadow: `0 0 0 1.5px rgba(10,10,15,0.65), 0 0 14px ${alpha(C.coral, 0.55)}`,
  });

  const video = <OffthreadVideo src={staticFile('footage/glint-autozoom-9x16.mp4')} startFrom={START_FROM} muted style={{ width: 1080, height: 1920 }} />;

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${push.toFixed(5)})`, transformOrigin: '540px 1010px' }}>
        {frame < HOLD_END ? video : <Freeze frame={HOLD_END}>{video}</Freeze>}
      </AbsoluteFill>

      {/* focus: everything but the target pressed down a touch */}
      {focus > 0.001 && (
        <div
          style={{
            position: 'absolute', left: T.x, top: T.y, width: T.w, height: T.h, borderRadius: T.r, pointerEvents: 'none',
            boxShadow: `0 0 0 3000px rgba(6,6,10,${(0.32 * focus).toFixed(3)})`,
          }}
        />
      )}
      {/* bite: the target lifts (top-lit, clipped to its radius) */}
      {glow > 0.001 && (
        <div
          style={{
            position: 'absolute', left: T.x, top: T.y, width: T.w, height: T.h, borderRadius: T.r, overflow: 'hidden',
            boxShadow: `0 0 0 1.5px ${alpha(C.coral, 0.7 * (1 - handoff))}`,
          }}
        >
          <div style={{ position: 'absolute', inset: 0, opacity: glow, background: 'linear-gradient(180deg, #fff 0%, rgba(255,255,255,0.4) 60%, rgba(255,255,255,0.15) 100%)' }} />
        </div>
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
            {[0, 1].map((k) => (
              <div
                key={k}
                style={{
                  position: 'absolute', left: TCX - (k ? 1.5 : 15), top: TCY - (k ? 15 : 1.5), width: k ? 3 : 30, height: k ? 30 : 3,
                  borderRadius: 2, background: C.coral, opacity: 0.85 * (1 - focus),
                }}
              />
            ))}
          </div>
        </SpeedBlur>
      )}

      {frame > LOCK && (
        <div
          style={{
            position: 'absolute', left: chipX, top: chipY,
            transform: `translateX(${(-50 * glide).toFixed(2)}%) scale(${chipPop.toFixed(4)})`, transformOrigin: glide > 0.5 ? '50% 100%' : '0% 100%',
            opacity: Math.min(1, chipPop * 1.5),
            display: 'flex', alignItems: 'center', gap: 14, height: 72, padding: '0 30px 0 22px', borderRadius: 36,
            background: GLINT_GRADIENT, color: '#160B06', whiteSpace: 'nowrap',
            boxShadow: `inset 0 1px 0 rgba(255,255,255,0.45), 0 0 0 1px rgba(255,255,255,0.12), 0 18px 40px -12px ${alpha(C.coral, 0.55)}`,
            fontFamily: FONT.sans, fontWeight: 800, fontSize: 36, letterSpacing: '-0.02em',
          }}
        >
          <svg width={34} height={34} viewBox="0 0 24 24" fill="none" stroke="#160B06" strokeWidth={2.4} strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5L20 20M10.5 8v5M8 10.5h5" />
          </svg>
          Авто-зум
        </div>
      )}
      <Grain opacity={0.035} />
    </AbsoluteFill>
  );
};

export const S4_EVENTS = { lock: F0 + LOCK };
