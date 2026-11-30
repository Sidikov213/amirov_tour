import React from 'react';
import { Composition } from 'remotion';
import { Main, MainProps } from './Main';
import { TOTAL, FPS } from './timeline';
import { H, W } from './theme';

export const Root: React.FC = () => (
  <Composition
    id="GlintVertical"
    component={Main}
    width={W}
    height={H}
    fps={FPS}
    durationInFrames={TOTAL}
    defaultProps={{ bgm: true }}
  />
);
