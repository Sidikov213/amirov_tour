// Central audio table: VO gain automation, BGM curve and SFX pins (all derived from SHOTS / VO cues).
import { interpolate } from 'remotion';
import voGain from './data/vo-gain.json';
import { SHOTS, TOTAL } from './timeline';
import { S3_EVENTS } from './scenes/S3Record';
import { S4_EVENTS } from './scenes/S4AutoZoom';
import { S5_EVENTS } from './scenes/S5Styling';
import { S9_EVENTS } from './scenes/S9Outro';

// VO: loudness normalisation as a per-frame volume automation (scripts/vo-gain.py: +6 dB base — Remotion's
// mono→stereo up-mix costs 3 dB — with dips only where a syllable would cross -2.5 dBFS per channel).
const VO_BASE = voGain.gain[voGain.gain.length - 1];
export const voVolume = (f: number) => voGain.gain[f] ?? VO_BASE;

// BGM: fade in 0.5 s → 0.13 under the voice → small swell as the voice ends → gentle fade over the last ~1.4 s.
export const BGM_UNDER = 0.13;
const VO_END = 1226; // last word "сияют." ends at f1224
export const bgmVolume = (f: number) =>
  interpolate(f, [0, 15, VO_END - 2, VO_END + 8, TOTAL - 1], [0, BGM_UNDER, BGM_UNDER, 0.16, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: (t) => t,
  });

// Measured output-audio offset of this render pipeline (Remotion 4.0.484 · AAC · 48 kHz · mp4), in frames.
// Pins subtract it so the audible hit lands on the picture frame (sound-design §4.6).
export const OUTPUT_OFFSET = 1.28; // measured: 2032–2064 samples on 5 pins (scripts/measure-offset.py)

// Where each synthesized file's audible peak sits, in frames from its start (measured from the wav).
const PEAK = { click: 0, whoosh: 13, chime: 4 } as const; // chime: arpeggio (0/45/90/135 ms) peaks at 4.4 f
type Sfx = { id: string; src: string; at: number; peak: number; volume: number; dur: number; note: string };
export type SfxPin = Sfx & { from: number };
const pin = (id: string, kind: keyof typeof PEAK, at: number, volume: number, dur: number, note: string): Sfx => ({
  id, src: `audio/sfx/${kind}.wav`, at, peak: PEAK[kind], volume, dur, note,
});

export const SFX: SfxPin[] = [
  pin('s1-crash', 'whoosh', SHOTS.s2.from, 0.3, 23, 'S1→S2 crash-zoom hand-off: whoosh peaks on the cut'),
  pin('s3-punch', 'whoosh', S3_EVENTS.hit, 0.28, 23, 'S3 crash-zoom lands on «Начать запись» (on «Записать»)'),
  pin('s3-click', 'click', S3_EVENTS.click, 0.5, 4, 'S3 cursor presses the record button (ripple)'),
  pin('s4-lock', 'click', S4_EVENTS.lock, 0.5, 4, 'S4 lock-on corner marks bite onto the card Glint zooms into'),
  pin('s5-click', 'click', S5_EVENTS.click, 0.5, 4, 'S5 «в один клик» — cursor click merges the chips'),
  pin('s9-swoop', 'whoosh', S9_EVENTS.land - 1, 0.24, 23, 'S9 viewfinder brackets close from the frame corners onto the mark'),
  pin('s9-chime', 'chime', S9_EVENTS.land, 0.6, 58, 'S9 focus lock — REC dot switches on (soft chime, -15 dBFS peak)'),
].map((s): SfxPin => ({ ...s, from: Math.max(0, Math.round(s.at - s.peak - OUTPUT_OFFSET)) }));
