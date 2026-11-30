// S1 · Hook (0–96) — typography/lead-word-zoom-assemble, adapted to 9:16 and to design v2.
// Graphite stage. The raw, deliberately boring recording (desaturated, dimmed, no frame, no shadow) sits in the
// upper half with a mono metadata bar under it — true information about what we are looking at:
// «● REC 00:00:02:00 · 1280×800 · без монтажа» (the timecode runs with the footage).
// Type is plain Onest 700, left-aligned on the 72 px gutter: «Хватит» opens at 1.6× centred on the frame
// (pushing on ×1.06 during its 12 f hold), then ONE curve (ZOOM_EASE) both recedes it to its final size and
// carries it into its left-aligned slot; pivot = word centre × baseline (measured after the fonts are ready).
// «скучных» (in the dull grey) / «записей экрана» are pushed into their slots (0.5 em, 2 f fade) on their
// spoken words. Last 12 f: card's crash-zoom hand-off (scale→1.2, blur→9, ease-in quad) into S2.
import React, { useEffect, useRef, useState } from 'react';
import { AbsoluteFill, continueRender, delayRender, Easing, interpolate, OffthreadVideo, staticFile, useCurrentFrame } from 'remotion';
import { C, FONT, GUTTER, fontsReady, monoLabel, timecode } from '../theme';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s1.from;
const DUR = SHOTS.s1.dur;

// ---- card constants (LeadWordZoomAssemble.tsx) ----
const INITIAL_SCALE = 1.6; // a 200 px word at 1.6× slightly overflows the 1080 frame — the card's "too big" start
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

// ---- 9:16 layout (left-aligned grid) ----
const LEAD_SIZE = 200;
const LEAD_BASELINE = 1196; // final baseline (px)
const START_CENTER_Y = 1215; // where the scaled word's optical centre starts
const SUB_SIZE = 104;
const L2_BASELINE = LEAD_BASELINE + 136;
const L3_BASELINE = L2_BASELINE + 116;
const VIDEO = { x: GUTTER, y: 300, w: 1080 - 2 * GUTTER, h: Math.round(((1080 - 2 * GUTTER) * 800) / 1280) }; // 16:10
const META_Y = VIDEO.y + VIDEO.h + 22;
const SOURCE_START = 60; // composition frames into raw-session.mp4 (2.0 s)
const RAW_RES = '1280×800';

const lineScale = (f: number) =>
  interpolate(f, [0, HOLD], [INITIAL_SCALE, INITIAL_SCALE * PUSH_SCALE], { ...clamp, easing: PUSH_EASE }) +
  interpolate(f, [HOLD, HOLD + RECEDE], [0, 1 - INITIAL_SCALE * PUSH_SCALE], { ...clamp, easing: ZOOM_EASE });

// Words pushed into their slots on the spoken cue (3 f before the syllable lands).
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

  // Measure the lead word's baseline offset and width (zero-size inline-block ruler) once the fonts are in —
  // the card's pivot rule. Hold the render until measured.
  const rulerRef = useRef<HTMLSpanElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const [handle] = useState(() => delayRender('S1: measure lead-word baseline'));
  const [m, setM] = useState<{ base: number; capH: number; w: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fontsReady.then(() => {
      if (!alive) return;
      const base = rulerRef.current?.offsetTop ?? LEAD_SIZE * 0.9;
      const w = wordRef.current?.offsetWidth ?? LEAD_SIZE * 3.4;
      setM({ base, capH: LEAD_SIZE * 0.7, w }); // Onest cap-height ≈ 0.70 em
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (m) continueRender(handle);
  }, [m, handle]);

  const base = m?.base ?? LEAD_SIZE * 0.97;
  const ww = m?.w ?? LEAD_SIZE * 3.4;
  const s = lineScale(frame);
  // optical centre of the scaled caps sits capH*s/2 above the baseline
  const startBaseline = START_CENTER_Y + ((m?.capH ?? 140) * INITIAL_SCALE) / 2;
  const moveY = interpolate(frame, [HOLD, HOLD + ASSEMBLE], [startBaseline - LEAD_BASELINE, 0], { ...clamp, easing: ZOOM_EASE });
  // starts centred on the frame, lands on the left gutter
  const moveX = interpolate(frame, [HOLD, HOLD + ASSEMBLE], [540 - (GUTTER + ww / 2), 0], { ...clamp, easing: ZOOM_EASE });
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
        {/* the boring raw recording: no frame, no shadow, washed out */}
        <div
          style={{
            position: 'absolute', left: VIDEO.x, top: VIDEO.y, width: VIDEO.w, height: VIDEO.h, overflow: 'hidden',
            filter: 'saturate(0.35) brightness(0.78) contrast(0.9)', opacity: 0.4 + 0.6 * vidIn,
            boxShadow: `0 0 0 1px ${C.line}`,
          }}
        >
          <OffthreadVideo src={staticFile('footage/raw-session.mp4')} startFrom={SOURCE_START} muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>

        {/* mono metadata bar — true facts about the clip */}
        <div
          style={{
            position: 'absolute', left: VIDEO.x, width: VIDEO.w, top: META_Y, display: 'flex', alignItems: 'center',
            justifyContent: 'space-between', ...monoLabel(32, C.text2), opacity: vidIn,
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ width: 14, height: 14, borderRadius: 7, background: C.rec }} />
            <span style={{ color: C.text }}>REC</span>
            <span>{timecode(SOURCE_START + frame)}</span>
          </span>
          <span>
            {RAW_RES} · без монтажа
          </span>
        </div>

        {/* L1 — the lead word */}
        <div
          style={{
            position: 'absolute', left: GUTTER, right: 0, top: LEAD_BASELINE - base, textAlign: 'left',
            fontFamily: FONT.sans, fontWeight: 700, fontSize: LEAD_SIZE, lineHeight: 1.1, letterSpacing: '-0.035em',
            color: C.text, whiteSpace: 'nowrap',
          }}
        >
          <span
            ref={wordRef}
            style={{
              display: 'inline-block',
              transformOrigin: `50% ${base}px`,
              scale: `${s}`,
              translate: `${moveX}px ${moveY}px`,
              filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : undefined,
              opacity: (m ? 1 : 0) * interpolate(frame, [-2, INTRO], [0, 1], clamp), // first frame already carries the word
            }}
          >
            Хватит
            <span ref={rulerRef} style={{ display: 'inline-block', width: 0, height: 0 }} />
          </span>
        </div>

        {/* L2 — «скучных» in the dull grey (the typographic accent is value, not a second typeface) */}
        <div
          style={{
            position: 'absolute', left: GUTTER, right: 0, top: L2_BASELINE - SUB_SIZE * 0.97, textAlign: 'left',
            fontFamily: FONT.sans, fontWeight: 700, fontSize: SUB_SIZE, lineHeight: 1.1, letterSpacing: '-0.03em',
            color: C.text3, whiteSpace: 'nowrap',
          }}
        >
          {L2.map((w) => (
            <Pushed key={w.text} {...w} size={SUB_SIZE} frame={frame} />
          ))}
        </div>

        {/* L3 */}
        <div
          style={{
            position: 'absolute', left: GUTTER, right: 0, top: L3_BASELINE - SUB_SIZE * 0.97, textAlign: 'left',
            fontFamily: FONT.sans, fontWeight: 700, fontSize: SUB_SIZE, lineHeight: 1.1, letterSpacing: '-0.03em',
            color: C.text, whiteSpace: 'nowrap',
          }}
        >
          {L3.map((w, i) => (
            <React.Fragment key={w.text}>
              <Pushed {...w} size={SUB_SIZE} frame={frame} />
              {i < L3.length - 1 ? ' ' : null}
            </React.Fragment>
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
