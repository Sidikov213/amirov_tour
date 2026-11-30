// S8 · Trust (935–1120) — typography/blur-slide (+ the draw-svg-trace pen for the browser outline).
// Three statements land word-by-word on their spoken words: y 0.38 em→0 + blur + opacity share ONE progress
// p (EASE.out, 22 f per word, 4 f stagger). Each statement's line icon draws itself with the first word.
// On «всё» a browser-window outline is drawn around the three (pen head, 34 f in-out, closing flash), its
// chrome fades in, and «Всё — прямо в браузере» blur-slides in underneath. No captions (type is the caption).
import React from 'react';
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion';
import { C, FONT, GLINT_GRADIENT_135, gradientText } from '../theme';
import { EASE, Grain, Vignette, alpha, mix, ramp } from '../lib/polish';
import { SHOTS } from '../timeline';
import { cue } from '../vo';

const F0 = SHOTS.s8.from;
const L = (w: string) => cue(w, F0) - F0; // local cue frame

const TEXT_SIZE = 62;
const DY = 0.38 * TEXT_SIZE;
const BLUR = 7; // ≈ 0.11 em (card: 18 px on 170 px)
const WORD_DUR = 22;

type Word = { text: string; start: number; dur?: number; grad?: boolean };

const Words: React.FC<{ words: Word[]; size?: number; style?: React.CSSProperties }> = ({ words, size = TEXT_SIZE, style }) => {
  const frame = useCurrentFrame();
  const dy = 0.38 * size;
  const blur = (BLUR * size) / TEXT_SIZE;
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.26em', whiteSpace: 'nowrap', ...style }}>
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
              ...(w.grad ? gradientText() : null),
            }}
          >
            {w.text}
          </span>
        );
      })}
    </div>
  );
};

// ── line icons (24-unit grid), drawn with pathLength=1 ──
const ICONS: Record<string, string[]> = {
  // price tag
  free: ['M3 12.5V4.5a1.5 1.5 0 0 1 1.5-1.5h8L21 11.5a1.6 1.6 0 0 1 0 2.2l-7.3 7.3a1.6 1.6 0 0 1-2.2 0L3 12.5Z', 'M8 7.6h.01'],
  // user with a slash
  noSignup: ['M12 12.2a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4.5 20.5c.9-3.4 3.9-5.6 7.5-5.6s6.6 2.2 7.5 5.6', 'M3.5 3.5l17 17'],
  // cloud-off
  noUpload: ['M7 18.5h9.5a4 4 0 0 0 1.6-7.7 6 6 0 0 0-10.4-2.6', 'M5.2 10.6A4 4 0 0 0 7 18.5', 'M12 15.5v-5m-2.2 2.2L12 10.5l2.2 2.2', 'M3.5 3.5l17 17'],
};

const Icon: React.FC<{ name: keyof typeof ICONS; start: number; id: string }> = ({ name, start, id }) => {
  const frame = useCurrentFrame();
  const p = ramp(frame, start, 18, EASE.out);
  const draw = ramp(frame, start + 2, 20, Easing.inOut(Easing.cubic));
  return (
    <div
      style={{
        width: 84, height: 84, borderRadius: 23, flex: 'none',
        background: `linear-gradient(180deg, ${C.surface3}, ${C.surface2})`,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.08), 0 0 0 1px ${C.hairline}, 0 14px 30px -12px rgba(0,0,0,0.7)`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        opacity: p, transform: `translateY(${((1 - p) * DY * 0.6).toFixed(2)}px) scale(${(0.92 + 0.08 * p).toFixed(4)})`,
        filter: p >= 0.999 ? undefined : `blur(${((1 - p) * 5).toFixed(2)}px)`,
      }}
    >
      <svg width={48} height={48} viewBox="0 0 24 24" fill="none">
        <defs>
          <linearGradient id={`ig-${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={C.gold} />
            <stop offset="0.52" stopColor={C.coral} />
            <stop offset="1" stopColor={C.violet} />
          </linearGradient>
        </defs>
        {ICONS[name].map((d, i) => (
          <path
            key={i}
            d={d}
            stroke={`url(#ig-${id})`}
            strokeWidth={1.9}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - Math.min(1, Math.max(0, draw * 1.25 - i * 0.12))}
          />
        ))}
      </svg>
    </div>
  );
};

// browser window outline (rounded rect, drawn from the top-left corner clockwise)
const WIN = { x: 64, y: 448, w: 952, h: 700, r: 40 };
const CHROME = 76;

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
  const s1: Word[] = [{ text: 'Бесплатно', start: L('бесплатно') - 3 }];
  const s2: Word[] = [
    { text: 'Без', start: L('без') - 3 },
    { text: 'регистрации', start: L('регистрации') - 3 },
  ];
  const s3: Word[] = [
    { text: 'Ничего', start: L('никуда') - 3 },
    { text: 'не', start: L('не') - 3 },
    { text: 'загружается', start: L('загружается') - 3 },
  ];
  const all = L('всё');
  const sum: Word[] = [
    { text: 'Всё', start: all - 3 },
    { text: '—', start: all + 1 },
    { text: 'прямо', start: L('прямо') - 3 },
    // one gradient span (the gradient starts gold on «в»), animated as a unit; settles 15 f before the cut
    { text: 'в браузере', start: L('браузере') - 9, dur: 20, grad: true },
  ];

  // outline trace: starts just before «всё», closes on «браузере»
  const T0 = all - 6;
  const T1 = L('браузере') - 5; // closes on «в»; chrome + trace fade settle ≥15 f before the cut
  const p = interpolate(frame, [T0, T1], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic) });
  const flash = frame < T1 + 2 ? ramp(frame, T1, 2, EASE.linear) : 1 - ramp(frame, T1 + 2, 6, EASE.out);
  const traceOp = 1 - ramp(frame, T1 + 6, 10, EASE.linear);
  const chrome = ramp(frame, T1, 14, EASE.out);
  const penOp = interpolate(p, [0, 0.02, 0.97, 0.995], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const [nx, ny] = rrPoint(p, WIN.x, WIN.y, WIN.w, WIN.h, WIN.r);

  // the statements settle up a touch while the window forms around them (one breath, no second motion)
  const settle = ramp(frame, T0, 30, EASE.smooth);
  const push = 1 + 0.02 * ramp(frame, 0, SHOTS.s8.dur - 1, EASE.smooth);

  // faint glint glow, drifting slowly
  const drift = frame / SHOTS.s8.dur;
  return (
    <AbsoluteFill style={{ background: C.bg, overflow: 'hidden' }}>
      {/* faint glint glow: one soft gradient bloom behind the window, breathing very slowly */}
      <div
        style={{
          position: 'absolute', left: 140, top: 560, width: 800, height: 520, borderRadius: '50%',
          background: GLINT_GRADIENT_135, filter: 'blur(140px)', opacity: mix(0.2, 0.28, ramp(frame, 0, SHOTS.s8.dur, EASE.smooth)),
          transform: `translateY(${mix(10, -10, drift).toFixed(2)}px)`,
        }}
      />
      <AbsoluteFill style={{ transform: `scale(${push.toFixed(5)})`, transformOrigin: '540px 820px' }}>
        {/* browser window: body fill + chrome appear after the outline closes */}
        <div
          style={{
            position: 'absolute', left: WIN.x, top: WIN.y, width: WIN.w, height: WIN.h, borderRadius: WIN.r,
            background: `linear-gradient(180deg, ${alpha('#17171F', 0.72)}, ${alpha('#111118', 0.55)})`,
            boxShadow: `inset 0 0 0 1.5px ${C.hairlineStrong}, 0 40px 90px -30px rgba(0,0,0,0.8)`,
            opacity: chrome,
          }}
        >
          <div style={{ position: 'absolute', left: 0, right: 0, top: CHROME, height: 1.5, background: C.hairline }} />
          {['#FF5F57', '#FEBC2E', '#28C840'].map((c, i) => (
            <div key={c} style={{ position: 'absolute', left: 36 + i * 32, top: CHROME / 2 - 9, width: 18, height: 18, borderRadius: 9, background: alpha(c, 0.85) }} />
          ))}
          <div
            style={{
              position: 'absolute', left: 200, right: 200, top: 18, height: 40, borderRadius: 20, background: alpha('#FFFFFF', 0.05),
              boxShadow: `inset 0 0 0 1px ${C.hairline}`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
              fontFamily: FONT.sans, fontWeight: 600, fontSize: 24, color: C.text3, letterSpacing: '0.01em',
            }}
          >
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={C.text3} strokeWidth={2.2} strokeLinecap="round">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            Glint
          </div>
        </div>

        {/* statements */}
        <div
          style={{
            position: 'absolute', left: 0, right: 0, top: WIN.y + CHROME, height: WIN.h - CHROME,
            display: 'flex', justifyContent: 'center', alignItems: 'center',
            transform: `translateY(${(-6 * settle).toFixed(2)}px)`,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 66 }}>
            {[
              { icon: 'free' as const, words: s1 },
              { icon: 'noSignup' as const, words: s2 },
              { icon: 'noUpload' as const, words: s3 },
            ].map((row) => (
              <div key={row.icon} style={{ display: 'flex', alignItems: 'center', gap: 30 }}>
                <Icon name={row.icon} start={row.words[0].start} id={row.icon} />
                <Words
                  words={row.words}
                  style={{ fontFamily: FONT.sans, fontWeight: 800, fontSize: TEXT_SIZE, letterSpacing: '-0.025em', color: C.text, lineHeight: 1 }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* outline trace: main stroke + tapered pen + nib */}
        {traceOp > 0.001 && frame >= T0 && (
          <svg width={1080} height={1920} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', opacity: traceOp }}>
            <defs>
              <linearGradient id="s8-trace" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor={C.gold} />
                <stop offset="0.52" stopColor={C.coral} />
                <stop offset="1" stopColor={C.violet} />
              </linearGradient>
            </defs>
            <rect x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx={WIN.r} fill="none" stroke="url(#s8-trace)"
              strokeWidth={3 + flash * 2.5} pathLength={1} strokeDasharray="1" strokeDashoffset={1 - p} strokeLinecap="round"
              opacity={0.85 + 0.15 * flash} />
            {penOp > 0 &&
              [
                { len: 0.03, w: 4.5 },
                { len: 0.018, w: 6 },
                { len: 0.008, w: 7.5 },
              ].map(({ len, w }, k) => (
                <rect key={k} x={WIN.x} y={WIN.y} width={WIN.w} height={WIN.h} rx={WIN.r} fill="none" stroke="url(#s8-trace)"
                  strokeWidth={w} opacity={penOp} pathLength={1} strokeDasharray={`${len} ${1 - len}`} strokeDashoffset={len - p} strokeLinecap="round" />
              ))}
            {penOp > 0 && (
              <g opacity={penOp}>
                <circle cx={nx} cy={ny} r={13} fill={alpha('#FFFFFF', 0.12)} />
                <circle cx={nx} cy={ny} r={6} fill="#FFF4E6" />
              </g>
            )}
          </svg>
        )}

        {/* the summary line */}
        <Words
          words={sum}
          size={68}
          style={{
            position: 'absolute', left: 0, right: 0, top: WIN.y + WIN.h + 92, justifyContent: 'center',
            fontFamily: FONT.sans, fontWeight: 800, fontSize: 68, letterSpacing: '-0.025em', color: C.text, lineHeight: 1.1,
          }}
        />
      </AbsoluteFill>
      <Vignette strength={0.5} inner={0.5} />
      <Grain opacity={0.08} />
    </AbsoluteFill>
  );
};

