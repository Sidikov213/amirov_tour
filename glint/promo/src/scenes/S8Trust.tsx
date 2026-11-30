// S8 · Trust (935–1120) — typography/blur-slide (+ the draw-svg-trace pen for the browser outline), design v2.
// Paper. A plain, left-aligned spec list: each statement is Onest 700 ink with a small mono label above it that
// states the fact as data (the landing's comparison table: «ЦЕНА 0 ₽», «АККАУНТ НЕ НУЖЕН», «НА СЕРВЕР 0 МБ»),
// rows separated by 1 px hairlines — no icon tiles, no glow, no gradient word. Statements land word-by-word on
// their spoken words: y 0.38 em→0 + blur + opacity share ONE progress p (EASE.out, 22 f per word). On «всё» a
// thin ink outline of a browser window (radius 8) is drawn around the list (pen head, in-out), its neutral
// chrome fades in, and «Всё — прямо в браузере» blur-slides in underneath. No captions (type is the caption).
import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion';
import { C, FONT, monoLabel } from '../theme';
import { EASE, ramp } from '../lib/polish';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s8.from;
const L = (w: string) => cue(w, F0) - F0; // local cue frame

const TEXT_SIZE = 66;
const BLUR = 6;
const WORD_DUR = 22;

type Word = { text: string; start: number; dur?: number };

const Words: React.FC<{ words: Word[]; size?: number; style?: React.CSSProperties }> = ({ words, size = TEXT_SIZE, style }) => {
  const frame = useCurrentFrame();
  const dy = 0.38 * size;
  const blur = (BLUR * size) / TEXT_SIZE;
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.25em', whiteSpace: 'nowrap', ...style }}>
      {words.map((w, i) => {
        const p = ramp(frame, w.start, w.dur ?? WORD_DUR, EASE.out);
        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              opacity: p,
              transform: `translateY(${((1 - p) * dy).toFixed(2)}px)`,
              filter: p >= 0.999 ? undefined : `blur(${((1 - p) * blur).toFixed(2)}px)`,
            }}
          >
            {w.text}
          </span>
        );
      })}
    </div>
  );
};

// browser window outline (rounded rect, drawn from the top-left corner clockwise)
// inset so that, with the shot's slow 1.02 push, the outline stays inside x 70–1010 and the tagline (at WIN.x) sits on the 72 px gutter
const WIN = { x: 80, y: 440, w: 920, h: 664, r: 8 };
const CHROME = 76;
const PADX = 52;
const ROW_H = (WIN.h - CHROME) / 3;

const rrPoint = (u: number, x: number, y: number, w: number, h: number, r: number): [number, number] => {
  const sx = w - 2 * r, sy = h - 2 * r, arc = (Math.PI * r) / 2;
  const Ltot = 2 * sx + 2 * sy + 4 * arc;
  let s = (((u % 1) + 1) % 1) * Ltot;
  const segs: Array<[number, (k: number) => [number, number]]> = [
    [sx, (k) => [x + r + k * sx, y]],
    [arc, (k) => [x + w - r + r * Math.sin((k * Math.PI) / 2), y + r - r * Math.cos((k * Math.PI) / 2)]],
    [sy, (k) => [x + w, y + r + k * sy]],
    [arc, (k) => [x + w - r + r * Math.cos((k * Math.PI) / 2), y + h - r + r * Math.sin((k * Math.PI) / 2)]],
    [sx, (k) => [x + w - r - k * sx, y + h]],
    [arc, (k) => [x + r - r * Math.sin((k * Math.PI) / 2), y + h - r + r * Math.cos((k * Math.PI) / 2)]],
    [sy, (k) => [x, y + h - r - k * sy]],
    [arc, (k) => [x + r - r * Math.cos((k * Math.PI) / 2), y + r - r * Math.sin((k * Math.PI) / 2)]],
  ];
  for (const [len, f] of segs) {
    if (s <= len) return f(len > 0 ? s / len : 0);
    s -= len;
  }
  return [x + r, y];
};

export const S8Trust: React.FC = () => {
  const frame = useCurrentFrame();

  // statements — each word starts 3 f before it is spoken
  const rows: { label: string; words: Word[] }[] = [
    { label: 'Цена · 0 ₽', words: [{ text: 'Бесплатно', start: L('бесплатно') - 3 }] },
    {
      label: 'Аккаунт · не нужен',
      words: [
        { text: 'Без', start: L('без') - 3 },
        { text: 'регистрации', start: L('регистрации') - 3 },
      ],
    },
    {
      label: 'На сервер · 0 МБ',
      words: [
        { text: 'Ничего', start: L('никуда') - 3 },
        { text: 'не', start: L('не') - 3 },
        { text: 'загружается', start: L('загружается') - 3 },
      ],
    },
  ];
  const all = L('всё');
  const sum: Word[] = [
    { text: 'Всё', start: all - 3 },
    { text: '—', start: all + 1 },
    { text: 'прямо', start: L('прямо') - 3 },
    // animated as a unit; settles ≥15 f before the cut
    { text: 'в браузере', start: L('браузере') - 9, dur: 20 },
  ];

  // outline trace: starts just before «всё», closes on «в»
  const T0 = all - 6;
  const T1 = L('браузере') - 5;
  const p = interpolate(frame, [T0, T1], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) });
  const chrome = ramp(frame, T1 - 2, 12, EASE.out);
  const penOp = interpolate(p, [0, 0.02, 0.97, 0.995], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const [nx, ny] = rrPoint(p, WIN.x, WIN.y, WIN.w, WIN.h, WIN.r);

  // the statements settle up a touch while the window forms around them (one breath, no second motion)
  const settle = ramp(frame, T0, 30, EASE.smooth);
  const push = 1 + 0.02 * ramp(frame, 0, SHOTS.s8.dur - 1, EASE.smooth);

  return (
    <AbsoluteFill style={{ background: C.paper, overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${push.toFixed(5)})`, transformOrigin: '540px 820px' }}>
        {/* browser window: white body + neutral chrome appear as the outline closes */}
        <div
          style={{
            position: 'absolute', left: WIN.x, top: WIN.y, width: WIN.w, height: WIN.h, borderRadius: WIN.r,
            background: C.surface, opacity: chrome,
          }}
        >
          <div style={{ position: 'absolute', left: 0, right: 0, top: CHROME, height: 1.5, background: C.rule }} />
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ position: 'absolute', left: 32 + i * 30, top: CHROME / 2 - 8, width: 16, height: 16, borderRadius: 8, background: '#D4D4D0' }} />
          ))}
          <div
            style={{
              position: 'absolute', left: 190, right: 190, top: 18, height: 40, borderRadius: 6, background: C.paper,
              boxShadow: `inset 0 0 0 1px ${C.rule}`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
              ...monoLabel(28, C.ink3), textTransform: 'none', letterSpacing: '0.02em',
            }}
          >
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={C.ink3} strokeWidth={2.2} strokeLinecap="round">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            glint
          </div>
        </div>

        {/* the spec list */}
        <div style={{ position: 'absolute', left: WIN.x + PADX, right: 1080 - WIN.x - WIN.w + PADX, top: WIN.y + CHROME, transform: `translateY(${(-4 * settle).toFixed(2)}px)` }}>
          {rows.map((row, i) => {
            const at = row.words[0].start;
            const lp = ramp(frame, at - 2, 16, EASE.out);
            const rule = ramp(frame, at + 4, 18, EASE.out);
            return (
              <div key={row.label} style={{ position: 'relative', height: ROW_H, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 14 }}>
                <div style={{ ...monoLabel(32, C.ink3), opacity: lp, transform: `translateY(${((1 - lp) * 8).toFixed(2)}px)` }}>{row.label}</div>
                <Words
                  words={row.words}
                  style={{ fontFamily: FONT.sans, fontWeight: 700, fontSize: TEXT_SIZE, letterSpacing: '-0.025em', color: C.ink, lineHeight: 1.05 }}
                />
                {i < rows.length - 1 && (
                  <div
                    style={{
                      position: 'absolute', left: 0, right: 0, bottom: 0, height: 1.5, background: C.rule,
                      transform: `scaleX(${rule.toFixed(4)})`, transformOrigin: '0 50%',
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* outline trace: thin ink stroke + a small ink nib (no flash, no glow) */}
        {frame >= T0 && (
          <svg width={1080} height={1920} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
            <rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx={WIN.r} fill="none" stroke={C.ink}
              strokeWidth={2} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - p} strokeLinecap="round"
              opacity={1 - 0.75 * chrome} />
            {/* once closed, the window keeps a quiet hairline edge */}
            <rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx={WIN.r} fill="none" stroke={C.rule} strokeWidth={1.5} opacity={chrome} />
            {penOp > 0 && <circle cx={nx} cy={ny} r={5} fill={C.ink} opacity={penOp} />}
          </svg>
        )}

        {/* the summary line */}
        <Words
          words={sum}
          size={68}
          style={{
            position: 'absolute', left: WIN.x, right: 0, top: WIN.y + WIN.h + 84,
            fontFamily: FONT.sans, fontWeight: 700, fontSize: 68, letterSpacing: '-0.025em', color: C.ink, lineHeight: 1.1,
          }}
        />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
