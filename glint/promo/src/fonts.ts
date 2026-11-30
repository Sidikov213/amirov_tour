// Font loading. Metadata (family names, unicode-ranges per subset) comes from @remotion/google-fonts;
// the woff2 files themselves are the exact Google Fonts files, self-hosted in public/fonts/ because the
// render browser cannot reach fonts.gstatic.com through this machine's TLS proxy. Every face is loaded
// with its Cyrillic subset and the render is held (delayRender) until all faces are ready.
import { continueRender, delayRender, staticFile } from 'remotion';
import { getInfo as interInfo } from '@remotion/google-fonts/Inter';
import { getInfo as instrumentInfo } from '@remotion/google-fonts/InstrumentSerif';
import { getInfo as playfairInfo } from '@remotion/google-fonts/PlayfairDisplay';

type Face = { family: string; file: string; style: 'normal' | 'italic'; weight: string; range: string };

const ranges = (info: { unicodeRanges: Record<string, string> }, subset: string) => info.unicodeRanges[subset];

const INTER = interInfo().fontFamily; // "Inter"
const INSTRUMENT = instrumentInfo().fontFamily; // "Instrument Serif"
const PLAYFAIR = playfairInfo().fontFamily; // "Playfair Display"

const FACES: Face[] = [
  // Inter (variable file covers 600–800)
  { family: INTER, file: 'fonts/Inter-normal-latin.woff2', style: 'normal', weight: '500 800', range: ranges(interInfo(), 'latin') },
  { family: INTER, file: 'fonts/Inter-normal-cyrillic.woff2', style: 'normal', weight: '500 800', range: ranges(interInfo(), 'cyrillic') },
  // Instrument Serif italic — Latin only (the family ships no Cyrillic)
  { family: INSTRUMENT, file: 'fonts/InstrumentSerif-italic-latin.woff2', style: 'italic', weight: '400', range: ranges(instrumentInfo(), 'latin') },
  // Playfair Display italic — Cyrillic + Latin; carries the Russian accent words
  { family: PLAYFAIR, file: 'fonts/PlayfairDisplay-italic-latin.woff2', style: 'italic', weight: '400 700', range: ranges(playfairInfo(), 'latin') },
  { family: PLAYFAIR, file: 'fonts/PlayfairDisplay-italic-cyrillic.woff2', style: 'italic', weight: '400 700', range: ranges(playfairInfo(), 'cyrillic') },
];

let loaded: Promise<void> | null = null;

export const loadFonts = (): Promise<void> => {
  if (loaded) return loaded;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') {
    loaded = Promise.resolve();
    return loaded;
  }
  const handle = delayRender('glint-promo: fonts (Inter + Playfair cyrillic)', { timeoutInMilliseconds: 60000 });
  loaded = Promise.all(
    FACES.map(async (f) => {
      const face = new FontFace(f.family, `url(${staticFile(f.file)}) format('woff2')`, {
        style: f.style,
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
  sans: `"${INTER}", sans-serif`,
  // Per-glyph fallback: Latin from Instrument Serif, Cyrillic from Playfair Display italic.
  serif: `"${INSTRUMENT}", "${PLAYFAIR}", serif`,
  serifCyr: `"${PLAYFAIR}", serif`,
};
