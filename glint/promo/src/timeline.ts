// The single timeline table (frames @30 fps). Every scene, caption window and SFX pin derives from it.
export const FPS = 30;
export const TOTAL = 1275;

export const SHOTS = {
  s1: { from: 0, dur: 96, name: 'S1 Hook' },
  s2: { from: 96, dur: 136, name: 'S2 Before/After' },
  s3: { from: 232, dur: 102, name: 'S3 Record' },
  s4: { from: 334, dur: 146, name: 'S4 Auto-zoom' },
  s5: { from: 480, dur: 154, name: 'S5 Styling' },
  s6: { from: 634, dur: 136, name: 'S6 Editing' },
  s7: { from: 770, dur: 165, name: 'S7 Export' },
  s8: { from: 935, dur: 185, name: 'S8 Trust' },
  s9: { from: 1120, dur: 155, name: 'S9 Outro' },
} as const;

export type ShotKey = keyof typeof SHOTS;
export const SHOT_LIST = (Object.keys(SHOTS) as ShotKey[]).map((k) => ({ key: k, ...SHOTS[k] }));

// Captions run over shots 2–7 only.
export const CAPTION_WINDOW = { from: SHOTS.s2.from, to: SHOTS.s7.from + SHOTS.s7.dur };
