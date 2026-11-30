// S1 · Hook (0–96) — typography/lead-word-zoom-assemble, adapted to 9:16.
// The raw, deliberately boring recording (desaturated, dimmed, flat grey letterbox) sits in the upper half.
// «ХВАТИТ» opens at 2.3× (pushing on to 2.3·1.06 during its 12 f hold), then ONE curve (ZOOM_EASE) both
// recedes it to its final size and lifts it into its slot; pivot = word centre × baseline (measured after the
// fonts are ready). «скучных / записей экрана» are pushed into their slots (0.5 em, 2 f fade) on their spoken
// words. Last 12 f: card's crash-zoom hand-off (scale→1.2, blur→9, ease-in quad) into S2.
import React, { useEffect, useRef, useState } from 'react';
import { AbsoluteFill, continueRender, delayRender, Easing, interpolate, OffthreadVideo, staticFile, useCurrentFrame } from 'remotion';
import { C, FONT, fontsReady } from '../theme';
import { Grain, Vignette } from '../lib/polish';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s1.from;
const DUR = SHOTS.s1.dur;

// ---- card constants (LeadWordZoomAssemble.tsx) ----
const INITIAL_SCALE = 2.0; // card: 2.3 on 1920 w; on a 1080-wide frame 2.0×1.06 keeps the same "slightly too big" overflow
const PUSH_SCALE = 1.06;
const INTRO = 6;
const HOLD = 12;
const RECEDE = 12;
const ASSEMBLE = 24;
const WORD_DURATION = 12;
const WORD_PUSH = 0.5; // em
const WORD_FADE = 2;
const CRASH_FRAMES = 12;
const PUSH_EASE = Easing.bezier(0.25, 1, 0.5, 1);
const ZOOM_EASE = Easing.bezier(0.5, 0, 0.05, 1);
const WORD_EASE = Easing.bezier(0.22, 0.8, 0.36, 1);
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

// ---- 9:16 layout ----
const LEAD_SIZE = 136;
const LEAD_BASELINE = 1092; // final baseline (px)
const START_CENTER_Y = 1215; // where the 2.3× word's optical centre starts (centre of the type area)
const L2_BASELINE = LEAD_BASELINE + 158;
const L3_BASELINE = L2_BASELINE + 122;
const VIDEO = { x: 110, y: 236, w: 860, h: 538 }; // 16:10 raw recording
const LETTERBOX = { x: 110, y: 176, w: 860, h: 658 }; // flat grey bars above/below

const lineScale = (f: number) =>
  interpolate(f, [0, HOLD], [INITIAL_SCALE, INITIAL_SCALE * PUSH_SCALE], { ...clamp, easing: PUSH_EASE }) +
  interpolate(f, [HOLD, HOLD + RECEDE], [0, 1 - INITIAL_SCALE * PUSH_SCALE], { ...clamp, easing: ZOOM_EASE });

// Words pushed into their slots on the spoken cue (2 f before the syllable lands).
const L2 = [{ text: 'скучных', at: cue('скучные', F0) - F0 - 3 }];
const L3 = [
  { text: 'записей', at: cue('записи', F0) - F0 - 3 },
  { text: 'экрана', at: cue('экрана', F0) - F0 - 3 },
];

const Pushed: React.FC<{ text: string; at: number; size: number; frame: number }> = ({ text, at, size, frame }) => (
  <span
    style={{
      display: 'inline-block',
      opacity: interpolate(frame, [at, at + WORD_FADE], [0, 1], clamp),
      translate: `${interpolate(frame, [at, at + WORD_DURATION], [WORD_PUSH * size, 0], { ...clamp, easing: WORD_EASE })}px`,
    }}
  >
    {text}
  </span>
);

export const S1Hook: React.FC = () => {
  const frame = useCurrentFrame();

  // Measure the lead word's baseline offset inside its line box (zero-size inline-block ruler) once the
  // fonts are in — the card's pivot rule. Hold the render until measured.
  const rulerRef = useRef<HTMLSpanElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const [handle] = useState(() => delayRender('S1: measure lead-word baseline'));
  const [m, setM] = useState<{ base: number; capH: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fontsReady.then(() => {
      if (!alive) return;
      const base = rulerRef.current?.offsetTop ?? LEAD_SIZE * 0.9;
      setM({ base, capH: LEAD_SIZE * 0.727 }); // Inter cap-height ≈ 0.727 em
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (m) continueRender(handle);
  }, [m, handle]);

  const base = m?.base ?? LEAD_SIZE * 0.97;
  const s = lineScale(frame);
  // optical centre of the scaled caps sits capH*s/2 above the baseline
  const startBaseline = START_CENTER_Y + ((m?.capH ?? 99) * INITIAL_SCALE) / 2;
  const lift = interpolate(frame, [HOLD, HOLD + ASSEMBLE], [startBaseline - LEAD_BASELINE, 0], { ...clamp, easing: ZOOM_EASE });
  const introBlur = interpolate(frame, [-2, INTRO], [8 / INITIAL_SCALE, 0], { ...clamp, easing: Easing.out(Easing.cubic) });
  const v = Math.abs(lineScale(frame + 0.5) - lineScale(frame - 0.5));
  const blur = Math.min(3.5, v * 10) + introBlur;

  // crash-zoom hand-off
  const crash = interpolate(frame, [DUR - CRASH_FRAMES, DUR - 1], [0, 1], { ...clamp, easing: Easing.in(Easing.quad) });

  // The recording drifts in very slightly (it is the "before" subject; nothing exciting happens to it).
  const vidIn = interpolate(frame, [0, 10], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });

  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      <AbsoluteFill
        style={{
          transform: `scale(${1 + crash * 0.2})`,
          transformOrigin: '540px 760px',
          filter: crash > 0.01 ? `blur(${(crash * 9).toFixed(2)}px)` : undefined,
          opacity: 1 - crash * 0.55,
        }}
      >
        {/* the boring raw recording: flat grey letterbox, no frame, no shadow, washed out */}
        <div
          style={{
            position: 'absolute', left: LETTERBOX.x, top: LETTERBOX.y, width: LETTERBOX.w, height: LETTERBOX.h,
            background: '#2A2A2F', opacity: 0.4 + 0.6 * vidIn,
          }}
        />
        <div
          style={{
            position: 'absolute', left: VIDEO.x, top: VIDEO.y, width: VIDEO.w, height: VIDEO.h, overflow: 'hidden',
            filter: 'saturate(0.4) brightness(0.72) contrast(0.88)', opacity: 0.4 + 0.6 * vidIn,
          }}
        >
          <OffthreadVideo src={staticFile('footage/raw-session.mp4')} startFrom={60} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>

        {/* L1 — the lead word */}
        <div
          ref={lineRef}
          style={{
            position: 'absolute', left: 0, right: 0, top: LEAD_BASELINE - base, textAlign: 'center',
            fontFamily: FONT.sans, fontWeight: 800, fontSize: LEAD_SIZE, lineHeight: 1.1, letterSpacing: '-0.02em',
            color: C.text, whiteSpace: 'nowrap',
          }}
        >
          <span
            style={{
              display: 'inline-block',
              transformOrigin: `50% ${base}px`,
              scale: `${s}`,
              translate: `0px ${lift}px`,
              filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : undefined,
              opacity: (m ? 1 : 0) * interpolate(frame, [-2, INTRO], [0, 1], clamp), // first frame already carries the word
            }}
          >
            ХВАТИТ
            <span ref={rulerRef} style={{ display: 'inline-block', width: 0, height: 0 }} />
          </span>
        </div>

        {/* L2 — the emotional accent word, serif italic, in the "boring" grey */}
        <div
          style={{
            position: 'absolute', left: 0, right: 0, top: L2_BASELINE - 140 * 1.02, textAlign: 'center',
            fontFamily: FONT.serif, fontStyle: 'italic', fontWeight: 400, fontSize: 140, lineHeight: 1.2,
            letterSpacing: '-0.01em', color: C.text2, whiteSpace: 'nowrap',
          }}
        >
          {L2.map((w) => (
            <Pushed key={w.text} {...w} size={140} frame={frame} />
          ))}
        </div>

        {/* L3 */}
        <div
          style={{
            position: 'absolute', left: 0, right: 0, top: L3_BASELINE - 88 * 0.97, textAlign: 'center',
            fontFamily: FONT.sans, fontWeight: 700, fontSize: 88, lineHeight: 1.1, letterSpacing: '-0.02em',
            color: C.text, whiteSpace: 'nowrap',
          }}
        >
          {L3.map((w, i) => (
            <React.Fragment key={w.text}>
              <Pushed {...w} size={88} frame={frame} />
              {i < L3.length - 1 ? ' ' : null}
            </React.Fragment>
          ))}
        </div>
      </AbsoluteFill>
      <Vignette strength={0.45} inner={0.45} cy={0.48} />
      <Grain opacity={0.07} />
    </AbsoluteFill>
  );
};
