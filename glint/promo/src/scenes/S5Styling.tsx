// S5 · Styling (480–634) — word-synced build-up of real Glint compositor stills (all 1080×1920, same moment):
// on «Красивый» the bare full-width recording morphs (scale, expo-out) into the inset window while Glint's
// background presets flick behind it and settle on «фон»; then window frame (on «рамка окна», the old frame
// slides down with the new title bar), shadow (on «тень»), webcam bubble (on «кружок с веб-камерой») — short
// 4 f dissolves between aligned stills plus a tiny whole-frame pulse. Design v2: each feature lands as a plain
// mono tag (solid graphite, 1 px hairline, radius 4 — no icons, no pills, no gradient) in a left-aligned stack
// on the gutter, carrying the real setting it applies. On «в один клик» the cursor clicks the stack and the
// four tags collapse into one solid light tag «✓ В один клик», which settles ≥14 f before the cut.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { C, EXPO_OUT, monoLabel } from '../theme';
import { EASE, bezier, mix, ramp } from '../lib/polish';
import { Cursor, Ripple, pressAt } from '../components/Cursor';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s5.from;
const L = (w: string) => cue(w, F0) - F0;

// bare recording → inset window (v2 stills, padding 0.08: build-1-bg content x 86.4–993.6, y 676.5–1243.5;
// bare content x 0–1080, y 622.5–1297.5; both centred on 540,960 → a pure scale)
const MORPH = L('красивый');
const MORPH_DUR = 10;
const BARE = { y: 622.5, h: 675 };
const BARE_SCALE = 907.2 / 1080;

type Layer = { src: string; at: number; fade: number; shiftPrev?: number; pulse?: boolean };
const LAYERS: Layer[] = [
  // calm v2 presets flick behind the window (Студия → Сланец → Глина), settling on Шалфей
  { src: 'stills/build-1-flick-studio.png', at: MORPH, fade: 6 },
  { src: 'stills/build-1-flick-slate.png', at: MORPH + 5, fade: 2 },
  { src: 'stills/build-1-flick-clay.png', at: MORPH + 9, fade: 2 },
  { src: 'stills/build-1-bg.png', at: L('фон') - 2, fade: 3, pulse: true },
  { src: 'stills/build-2-chrome.png', at: L('рамка') - 3, fade: 4, shiftPrev: 19.05, pulse: true }, // the macOS bar pushes content 19.05 px down
  { src: 'stills/build-3-shadow.png', at: L('тень') - 3, fade: 4, pulse: true },
  { src: 'stills/build-4-webcam.png', at: L('кружок') - 3, fade: 4, pulse: true },
];


// the real settings in the stills (ASSETS_READY notes.looks), worded as Glint's RU inspector shows them
const BG_NAME = 'Шалфей'; // preset «sage»
const CHROME_NAME = 'macOS тёмное'; // chrome «macos-dark»
const SHADOW_VAL = '50 %'; // frame shadow 0.5 (slider ×100, unit %)
const CAM_VAL = '24 %'; // webcam size 0.24

type Tag = { label: string; meta?: string; at: number };
const TAGS: Tag[] = [
  { label: 'Фон', meta: BG_NAME, at: L('фон') - 2 },
  { label: 'Рамка окна', meta: CHROME_NAME, at: L('рамка') - 2 },
  { label: 'Тень', meta: SHADOW_VAL, at: L('тень') - 2 },
  { label: 'Веб-камера', meta: CAM_VAL, at: L('кружок') - 2 },
];
// left-aligned stack on the gutter (tag top-left corners)
const STACK = { x: 72, y: 214, h: 64, gap: 12 };
const SLOT = TAGS.map((_, i) => ({ x: STACK.x, y: STACK.y + i * (STACK.h + STACK.gap) }));
const STACK_MID = STACK.y + (TAGS.length * (STACK.h + STACK.gap) - STACK.gap) / 2;
const MERGE_AT = { x: STACK.x, y: STACK_MID - 40 }; // merged tag top-left (80 px tall)
const CLICK = L('один') + 3; // on «один» — the merged tag has settled by ~MERGE+11, ≥14 f before the cut
const MERGE = CLICK + 1;
const POP = bezier(0.34, 1.12, 0.64, 1); // a whisper of overshoot (≤ ~1.02 at this travel)

const TagView: React.FC<{ tag: Tag; style?: React.CSSProperties }> = ({ tag, style }) => (
  <div
    style={{
      position: 'absolute', display: 'flex', alignItems: 'center', gap: 16, height: STACK.h, padding: '0 18px', borderRadius: 4,
      background: 'rgba(24,24,26,0.92)', boxShadow: `inset 0 0 0 1px ${C.line}`, transformOrigin: '0 50%',
      ...style,
    }}
  >
    <span style={monoLabel(32, C.text)}>{tag.label}</span>
    {tag.meta ? <span style={{ ...monoLabel(32, C.text2), textTransform: 'none', letterSpacing: '0.02em' }}>{tag.meta}</span> : null}
  </div>
);

export const S5Styling: React.FC = () => {
  const frame = useCurrentFrame();

  // which still is on top: the current one dissolving in over the previous (aligned stills)
  let cur = -1;
  LAYERS.forEach((b, i) => {
    if (frame >= b.at) cur = i;
  });
  const t = cur >= 0 ? ramp(frame, LAYERS[cur].at, LAYERS[cur].fade, EASE.out) : 0;
  // both layers ride together: the old frame slides down as the new title bar arrives, the new content starts
  // where the old content is — the window content stays registered through the dissolve (no double image)
  const shiftPrev = cur >= 0 ? (LAYERS[cur].shiftPrev ?? 0) * t : 0;
  const shiftNew = cur >= 0 ? -(LAYERS[cur].shiftPrev ?? 0) * (1 - t) : 0;
  let pulse = 0;
  LAYERS.forEach((b) => {
    if (b.pulse && frame >= b.at) pulse = Math.max(pulse, 1 - ramp(frame, b.at, 12, EASE.out));
  });
  const groupScale = 1 + 0.012 * pulse;

  // bare → window morph
  const morph = ramp(frame, MORPH, MORPH_DUR, EXPO_OUT);
  const bareScale = mix(1, BARE_SCALE, morph);
  const bareOp = 1 - ramp(frame, MORPH + MORPH_DUR, 3, EASE.linear);

  // merge on the click
  const m = ramp(frame, MERGE, 6, bezier(0.55, 0, 0.2, 1));
  const done = ramp(frame, MERGE + 3, 8, POP);

  // cursor travels in from the lower right and clicks the stack
  const target = { x: STACK.x + 250, y: STACK_MID + 6 };
  const u = ramp(frame, CLICK - 18, 16, EASE.swift);
  const cx = mix(930, target.x, u) - Math.sin(Math.PI * u) * 60;
  const cy = mix(1060, target.y, u);
  const curOp = ramp(frame, CLICK - 18, 5, EASE.out) * (1 - ramp(frame, CLICK + 4, 6, EASE.out));

  return (
    <AbsoluteFill style={{ background: C.black, overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${groupScale.toFixed(5)})` }}>
        {/* the previous still, unshifted, under the sliding pair: the band a shifted layer uncovers at the frame
            edge shows the same background instead of the black stage (no grey seam) */}
        {cur > 0 && t < 1 && shiftPrev !== 0 && <Img src={staticFile(LAYERS[cur - 1].src)} style={{ position: 'absolute', width: 1080, height: 1920 }} />}
        {cur > 0 && t < 1 && (
          <AbsoluteFill style={{ transform: `translateY(${shiftPrev.toFixed(2)}px)` }}>
            <Img src={staticFile(LAYERS[cur - 1].src)} style={{ width: 1080, height: 1920 }} />
          </AbsoluteFill>
        )}
        {cur >= 0 && (
          <AbsoluteFill style={{ opacity: t, transform: shiftNew ? `translateY(${shiftNew.toFixed(2)}px)` : undefined }}>
            <Img src={staticFile(LAYERS[cur].src)} style={{ width: 1080, height: 1920 }} />
          </AbsoluteFill>
        )}
        {bareOp > 0.001 && (
          <div
            style={{
              position: 'absolute', left: 0, top: BARE.y, width: 1080, height: BARE.h, overflow: 'hidden', opacity: bareOp,
              transform: `scale(${bareScale.toFixed(5)})`, transformOrigin: `540px ${960 - BARE.y}px`,
            }}
          >
            <Img src={staticFile('stills/build-0-bare.png')} style={{ position: 'absolute', left: 0, top: -BARE.y, width: 1080, height: 1920 }} />
          </div>
        )}
      </AbsoluteFill>

      {/* tag stack */}
      {TAGS.map((tag, i) => {
        const p = ramp(frame, tag.at, 12, POP);
        if (p <= 0.001) return null;
        const into = ramp(frame, tag.at, 8, EASE.out);
        const x = mix(SLOT[i].x, MERGE_AT.x, m);
        const y = mix(SLOT[i].y, MERGE_AT.y + 11, m);
        return (
          <TagView
            key={tag.label}
            tag={tag}
            style={{
              left: x, top: y,
              transform: `translateX(${((1 - into) * -18).toFixed(2)}px) scale(${(mix(0.96, 1, p) * mix(1, 0.9, m)).toFixed(4)})`,
              opacity: into * (1 - ramp(frame, MERGE + 2, 4, EASE.linear)),
            }}
          />
        );
      })}
      {done > 0.001 && (
        <div
          style={{
            position: 'absolute', left: MERGE_AT.x, top: MERGE_AT.y, height: 80, padding: '0 28px 0 22px', borderRadius: 4,
            display: 'flex', alignItems: 'center', gap: 16, background: C.text, transformOrigin: '0 50%',
            transform: `scale(${mix(0.92, 1, done).toFixed(4)})`, opacity: Math.min(1, done * 1.4),
          }}
        >
          <svg width={36} height={36} viewBox="0 0 24 24" fill="none" stroke={C.black} strokeWidth={2.4} strokeLinecap="square" strokeLinejoin="miter">
            <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - ramp(frame, MERGE + 5, 6, EASE.out)} />
          </svg>
          <span style={monoLabel(34, C.black)}>В один клик</span>
        </div>
      )}

      <Ripple x={cx + 4} y={cy + 4} progress={(frame - CLICK) / 12} size={120} />
      {curOp > 0.001 && <Cursor x={cx} y={cy} press={pressAt(frame, CLICK)} size={50} opacity={curOp} />}
    </AbsoluteFill>
  );
};

export const S5_EVENTS = { click: F0 + CLICK };
