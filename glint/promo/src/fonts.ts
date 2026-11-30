// Font loading — design language v2: Onest (UI + headlines, 400–700) and JetBrains Mono (data, labels,
// timecodes, 400/500), both with their Cyrillic subset. Metadata (family names, unicode-ranges per subset)
// comes from @remotion/google-fonts; the woff2 files themselves are the exact Google Fonts files (variable
// fonts: one file per subset covers every weight), self-hosted in public/fonts/ because the render browser
// cannot reach fonts.gstatic.com through this machine's TLS proxy. The render is held (delayRender) until
// every face is ready.
import { continueRender, delayRender, staticFile } from 'remotion';
import { getInfo as onestInfo } from '@remotion/google-fonts/Onest';
import { getInfo as monoInfo } from '@remotion/google-fonts/JetBrainsMono';

type Face = { family: string; file: string; weight: string; range: string };

const ranges = (info: { unicodeRanges: Record<string, string> }, subset: string) => info.unicodeRanges[subset];

const ONEST = onestInfo().fontFamily; // "Onest"
const MONO = monoInfo().fontFamily; // "JetBrains Mono"

const FACES: Face[] = [
  { family: ONEST, file: 'fonts/Onest-normal-latin.woff2', weight: '400 700', range: ranges(onestInfo(), 'latin') },
  { family: ONEST, file: 'fonts/Onest-normal-cyrillic.woff2', weight: '400 700', range: ranges(onestInfo(), 'cyrillic') },
  { family: MONO, file: 'fonts/JetBrainsMono-normal-latin.woff2', weight: '400 500', range: ranges(monoInfo(), 'latin') },
  { family: MONO, file: 'fonts/JetBrainsMono-normal-cyrillic.woff2', weight: '400 500', range: ranges(monoInfo(), 'cyrillic') },
];

let loaded: Promise<void> | null = null;

export const loadFonts = (): Promise<void> => {
  if (loaded) return loaded;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') {
    loaded = Promise.resolve();
    return loaded;
  }
  const handle = delayRender('glint-promo: fonts (Onest + JetBrains Mono, cyrillic)', { timeoutInMilliseconds: 60000 });
  loaded = Promise.all(
    FACES.map(async (f) => {
      const face = new FontFace(f.family, `url(${staticFile(f.file)}) format('woff2')`, {
        style: 'normal',
        weight: f.weight,
        unicodeRange: f.range,
      });
      await face.load();
      (document.fonts as unknown as { add: (f: FontFace) => void }).add(face);
    }),
  )
    .then(() => document.fonts.ready)
    .then(() => {
      continueRender(handle);
    });
  return loaded;
};

loadFonts();

export const FAMILY = {
  sans: `"${ONEST}", ui-sans-serif, system-ui, sans-serif`,
  mono: `"${MONO}", ui-monospace, monospace`,
};
