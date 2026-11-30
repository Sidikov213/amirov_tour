// GlintVertical — 1080×1920 · 30 fps · 1275 f. One timeline table (timeline.ts) drives every shot,
// the captions and the audio pins.
import React from 'react';
import { AbsoluteFill, Audio, Sequence, staticFile } from 'remotion';
import { C } from './theme';
import { SHOTS } from './timeline';
import { SFX, bgmVolume, voVolume } from './audio';
import { Captions } from './components/Captions';
import { S1Hook } from './scenes/S1Hook';
import { S2BeforeAfter } from './scenes/S2BeforeAfter';
import { S3Record } from './scenes/S3Record';
import { S4AutoZoom } from './scenes/S4AutoZoom';
import { S5Styling } from './scenes/S5Styling';
import { S6Editing } from './scenes/S6Editing';
import { S7Export } from './scenes/S7Export';
import { S8Trust } from './scenes/S8Trust';
import { S9Outro } from './scenes/S9Outro';

export type MainProps = { bgm: boolean };

const SCENES: { shot: keyof typeof SHOTS; C: React.FC }[] = [
  { shot: 's1', C: S1Hook },
  { shot: 's2', C: S2BeforeAfter },
  { shot: 's3', C: S3Record },
  { shot: 's4', C: S4AutoZoom },
  { shot: 's5', C: S5Styling },
  { shot: 's6', C: S6Editing },
  { shot: 's7', C: S7Export },
  { shot: 's8', C: S8Trust },
  { shot: 's9', C: S9Outro },
];

export const Main: React.FC<MainProps> = ({ bgm }) => (
  <AbsoluteFill style={{ background: C.bg }}>
    {SCENES.map(({ shot, C: Scene }) => (
      <Sequence key={shot} name={SHOTS[shot].name} from={SHOTS[shot].from} durationInFrames={SHOTS[shot].dur}>
        <Scene />
      </Sequence>
    ))}
    <Captions />

    <Audio src={staticFile('audio/voiceover.mp3')} volume={voVolume} name="VO" />
    {bgm ? <Audio src={staticFile('audio/bgm-house-vibez.mp3')} volume={bgmVolume} name="BGM" /> : null}
    {SFX.map((s) => (
      <Sequence key={s.id} name={`sfx:${s.id}`} from={s.from} durationInFrames={s.dur}>
        <Audio src={staticFile(s.src)} volume={s.volume} />
      </Sequence>
    ))}
  </AbsoluteFill>
);
