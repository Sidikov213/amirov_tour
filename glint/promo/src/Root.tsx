import { Composition, AbsoluteFill, useCurrentFrame } from 'remotion';
const Smoke = () => {
  const f = useCurrentFrame();
  return <AbsoluteFill style={{ background: '#0a0a0f', color: 'white', fontSize: 120, alignItems: 'center', justifyContent: 'center' }}>Glint {f}</AbsoluteFill>;
};
export const Root = () => <Composition id="GlintVertical" component={Smoke} width={1080} height={1920} fps={30} durationInFrames={30} />;
