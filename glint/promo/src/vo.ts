// Word-synced cues from the ElevenLabs alignment (src/data/voiceover.json). Cue frame = round(start × 30).
import data from './data/voiceover.json';
import { FPS } from './timeline';

export type VoWord = {
  text: string; // as spoken/written (with punctuation)
  clean: string; // lower-case, punctuation stripped — for lookups
  start: number;
  end: number;
  f: number; // round(start*30)
  fEnd: number; // round(end*30)
  s: number; // sentence index
  i: number; // word index within sentence
};

export const norm = (t: string) => t.toLowerCase().replace(/[«»"“”.,:;!?…]/g, '').trim();

export const WORDS: VoWord[] = data.sentences.flatMap((sent, s) =>
  sent.words.map((w, i) => ({
    text: w.text,
    clean: norm(w.text),
    start: w.start,
    end: w.end,
    f: Math.round(w.start * FPS),
    fEnd: Math.round(w.end * FPS),
    s,
    i,
  })),
);

/** First word matching `word` whose cue frame is >= `after` (absolute frames). Throws if missing. */
export const word = (w: string, after = 0): VoWord => {
  const hit = WORDS.find((x) => x.clean === norm(w) && x.f >= after);
  if (!hit) throw new Error(`voiceover cue not found: "${w}" after ${after}`);
  return hit;
};
export const cue = (w: string, after = 0) => word(w, after).f;
export const cueEnd = (w: string, after = 0) => word(w, after).fEnd;

export const SENTENCES = data.sentences.map((s, si) => WORDS.filter((w) => w.s === si));
