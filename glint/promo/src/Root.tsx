import { Composition } from 'remotion';
import { FontTest } from './FontTest';
export const Root = () => (
  <>
    <Composition id="FontTest" component={FontTest} width={1080} height={1920} fps={30} durationInFrames={1} />
  </>
);
