// Reels-style karaoke captions (shots 2–7). Chunks of 2–4 words from voiceover.json; the chunk fades/rises in
// over 6 f. Design v2: Onest 700 #ECECEE on a quiet solid graphite backing (radius 6, 1 px hairline, no blur,
// no glow); the word being spoken is marked by a solid light chip with near-black text (same treatment in
// every shot) — no gradients, no scale bounce.
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { C, CAPTION_Y, FONT } from '../theme';
import { EASE, ramp } from '../lib/polish';
import { CAPTION_WINDOW, SHOT_LIST } from '../timeline';
import { SENTENCES, VoWord } from '../vo';

// Chunk sizes per sentence (sentence index → word counts). Sentences 0, 7, 8 are type-on-screen shots.
const CHUNKING: Record<number, number[]> = {
  1: [2, 2, 3, 2], // Glint превращает | обычную запись | в видео, которое | хочется досмотреть.
  2: [2, 3], // Нажимаете «Записать» | и просто работаете.
  3: [3, 3, 2, 2], // Автозум сам находит, | где происходит действие, | и плавно | приближает камеру.
  4: [2, 3, 4, 3], // Красивый фон, | рамка окна, тень | и кружок с веб-камерой | в один клик.
  5: [2, 3, 2], // Обрезаете лишнее, | ускоряете скучные моменты, | добавляете подписи.
  // «GIF» stands alone: Glint's GIF export has no 4K (GIF hides the resolution row, max width 1080), so the
  // caption never pairs «GIF» with «до 4K».
  6: [3, 2, 4, 4], // Экспорт в MP4 | или GIF | до 4K и вертикально, | для Reels и TikTok.
};

// Caption-only onset corrections (seconds): a few scribe starts sit 2–4 f after the audible onset (measured on
// the rendered voice energy, final review). voiceover.json — which also drives the shots and SFX — stays as is;
// only the karaoke chips use these. Key: `${sentence}:${word}`.
const ONSET: Record<string, number> = {
  '4:9': 19.95, // в (один клик)
  '4:10': 20.07, // один
  '5:0': 21.21, // Обрезаете
  '5:5': 24.17, // добавляете
  '6:9': 29.66, // для
};
const capWords = (si: number): VoWord[] =>
  SENTENCES[si].map((w) => (ONSET[`${si}:${w.i}`] !== undefined ? { ...w, f: Math.round(ONSET[`${si}:${w.i}`] * 30) } : w));

const LEAD = 3; // chunk appears this many frames before its first word
const LINGER = 10; // after the last word ends, if nothing follows soon
const POP = 6;

type Chunk = { words: VoWord[]; from: number; to: number };

const buildChunks = (): Chunk[] => {
  const raw: VoWord[][] = [];
  Object.entries(CHUNKING).forEach(([si, sizes]) => {
    const ws = capWords(Number(si));
    let k = 0;
    sizes.forEach((n) => {
      raw.push(ws.slice(k, k + n));
      k += n;
    });
    if (k !== ws.length) throw new Error(`chunking for sentence ${si} covers ${k}/${ws.length} words`);
  });
  return raw.map((words, i) => {
    const from = words[0].f - LEAD;
    const next = raw[i + 1];
    const lastEnd = words[words.length - 1].fEnd;
    const to = next ? Math.min(next[0].f - LEAD, lastEnd + LINGER) : lastEnd + LINGER;
    // never spill across a cut: a chunk lives inside the shot its first word belongs to
    const shot = shotAt(words[0].f);
    const shotEnd = shot.from + shot.dur;
    const f0 = Math.max(CAPTION_WINDOW.from, shot.from, from);
    return { words, from: f0, to: Math.min(CAPTION_WINDOW.to, shotEnd, Math.max(to, lastEnd)) };
  });
};

const shotAt = (f: number) => SHOT_LIST.find((s) => f >= s.from && f < s.from + s.dur) ?? SHOT_LIST[SHOT_LIST.length - 1];
// Shots whose picture is dark graphite UI (recorder, editor, export): the backing is the darker ink so it
// separates from panels of nearly the same value. The backing is always opaque (SPEC: quiet solid graphite).
const ON_GRAPHITE = new Set(['s3', 's6', 's7']);
// Caption line centre per shot. Default band ≈ 1355–1455. S2/S5: one row lower (box ≈ 1412–1512, inside the
// 1560 safe line) so it clears the webcam bubble (bottom ≈ y1385). S4: up over the invoice rows (box ≈
// 1190–1290) so the landing demo's own hint chip, cropped by Glint's 2.6× punch at y ≈ 1460–1538, never reads
// as a second caption line.
const SHOT_Y: Record<string, number> = { s2: 1462, s4: 1240, s5: 1462 };

export const CHUNKS = buildChunks();

// Reels style: no full stop at the end of a chunk, but commas inside a chunk stay («в видео, которое»).
const display = (t: string, last: boolean) => (last ? t.replace(/[.,:;!?]+$/u, '') : t.replace(/[.:;!?]+$/u, ''));

export const Captions: React.FC = () => {
  const frame = useCurrentFrame();
  const chunk = CHUNKS.find((c) => frame >= c.from && frame < c.to);
  if (!chunk) return null;
  const local = frame - chunk.from;
  const p = ramp(local, 0, POP, EASE.snappy);
  const out = 1 - ramp(frame, chunk.to - 3, 3, EASE.linear);
  // active word = last word whose cue has passed. Its chip is half on at the cue and fully on at cue + 1; the
  // rendered voice sounds at ≈ cue + 1.3 (AAC priming), so the chip is full just as the word is heard (and the
  // hand-over frame between two words is never chip-less).
  let active = -1;
  chunk.words.forEach((w, i) => {
    if (frame >= w.f) active = i;
  });
  const shotKey = shotAt(chunk.words[0].f).key;
  const graphite = ON_GRAPHITE.has(shotKey);
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: SHOT_Y[shotKey] ?? CAPTION_Y,
        display: 'flex',
        justifyContent: 'center',
        transform: `translateY(-50%) translateY(${((1 - p) * 12).toFixed(2)}px)`,
        opacity: p * out,
      }}
    >
      <div
        style={{
          maxWidth: 960,
          padding: '14px 22px 16px',
          borderRadius: 6,
          background: graphite ? C.black : C.bg,
          boxShadow: `inset 0 0 0 1px ${graphite ? 'rgba(236,236,238,0.14)' : 'rgba(236,236,238,0.08)'}`,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          alignItems: 'baseline',
          columnGap: '0.06em',
          rowGap: 4,
          fontFamily: FONT.sans,
          fontWeight: 700,
          fontSize: 60,
          lineHeight: 1.16,
          letterSpacing: '-0.02em',
          color: C.text,
          textAlign: 'center',
        }}
      >
        {chunk.words.map((w, i) => {
          const on = i === active;
          // the chip switches on around the cue (a 2 f fade keeps it from strobing)
          const k = on ? ramp(frame, w.f - 1, 2, EASE.linear) : 0;
          return (
            <span
              key={`${chunk.from}-${i}`}
              style={{
                display: 'inline-block',
                padding: '0 0.1em 0.04em',
                borderRadius: 4,
                background: k > 0 ? `rgba(236,236,238,${k.toFixed(3)})` : 'transparent',
                color: k > 0.5 ? C.black : C.text,
              }}
            >
              {display(w.text, i === chunk.words.length - 1)}
            </span>
          );
        })}
      </div>
    </div>
  );
};
