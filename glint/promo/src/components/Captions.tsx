// Reels-style karaoke captions (shots 2–7). Chunks of 2–4 words from voiceover.json; the chunk pops in
// over 6 f, the word being spoken is filled with the glint gradient (and lifts 1.04×).
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { C, CAPTION_Y, FONT, gradientText } from '../theme';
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
  6: [3, 4, 2, 4], // Экспорт в MP4 | или GIF до 4K | и вертикально, | для Reels и TikTok.
};

const LEAD = 3; // chunk appears this many frames before its first word
const LINGER = 10; // after the last word ends, if nothing follows soon
const POP = 6;

type Chunk = { words: VoWord[]; from: number; to: number };

const buildChunks = (): Chunk[] => {
  const raw: VoWord[][] = [];
  Object.entries(CHUNKING).forEach(([si, sizes]) => {
    const ws = SENTENCES[Number(si)];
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
    const f0 = Math.max(CAPTION_WINDOW.from, from);
    // never spill across a cut: a chunk ends with the shot it starts in
    const shot = shotAt(words[0].f);
    const shotEnd = shot.from + shot.dur;
    return { words, from: f0, to: Math.min(CAPTION_WINDOW.to, shotEnd, Math.max(to, lastEnd)) };
  });
};

const shotAt = (f: number) => SHOT_LIST.find((s) => f >= s.from && f < s.from + s.dur) ?? SHOT_LIST[SHOT_LIST.length - 1];
// Shots whose picture is dark UI (frozen/zoomed cards, the editor): the pill needs more body to separate.
const DENSE_PILL = new Set(['s4', 's6']);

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
  // active word = last word whose cue has passed
  let active = -1;
  chunk.words.forEach((w, i) => {
    if (frame >= w.f) active = i; // the rendered VO sounds ~1.3 f late (AAC priming), so this still leads slightly
  });
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: CAPTION_Y,
        display: 'flex',
        justifyContent: 'center',
        transform: `translateY(-50%) translateY(${((1 - p) * 16).toFixed(2)}px) scale(${(0.9 + 0.1 * p).toFixed(4)})`,
        transformOrigin: '50% 50%',
        opacity: p * out,
      }}
    >
    <div
      style={{
        maxWidth: 960,
        padding: '16px 30px 20px',
        borderRadius: 30,
        background: DENSE_PILL.has(shotAt(chunk.words[0].f).key) ? 'rgba(10,10,15,0.86)' : 'rgba(10,10,15,0.66)',
        backdropFilter: 'blur(18px) saturate(1.2)',
        WebkitBackdropFilter: 'blur(18px) saturate(1.2)',
        boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.08), 0 18px 40px -16px rgba(0,0,0,0.55)',
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'baseline',
        columnGap: '0.26em',
        rowGap: 0,
        fontFamily: FONT.sans,
        fontWeight: 800,
        fontSize: 62,
        lineHeight: 1.12,
        letterSpacing: '-0.02em',
        color: C.text,
        textAlign: 'center',
      }}
    >
      {chunk.words.map((w, i) => {
        const on = i === active;
        const lift = on ? ramp(frame, w.f, 4, EASE.snappy) : 0;
        return (
          <span
            key={`${chunk.from}-${i}`}
            style={{
              display: 'inline-block',
              transform: `scale(${(1 + 0.04 * lift).toFixed(4)})`,
              transformOrigin: '50% 80%',
              ...(on ? gradientText() : null),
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
