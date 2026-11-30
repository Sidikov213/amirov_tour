import React from 'react';
import { AbsoluteFill, continueRender, delayRender, staticFile } from 'remotion';
import { FONT, gradientText } from './theme';
const extra: [string, string][] = [['Cormorant Garamond', 'CormorantGaramond'], ['Noto Serif Display', 'NotoSerifDisplay']];
const h = delayRender('extra');
Promise.all(extra.flatMap(([fam, f]) => ['latin', 'cyrillic'].map(async (s) => {
  const ff = new FontFace(fam, `url(${staticFile(`fonts/${f}-italic-${s}.woff2`)})`, { style: 'italic', weight: '400 700' });
  await ff.load(); document.fonts.add(ff);
}))).then(() => continueRender(h));
const rows: [string, string, number][] = [
  ['Instrument+Playfair 400', FONT.serif, 400],
  ['Instrument+Playfair 500', FONT.serif, 500],
  ['Cormorant 600', '"Instrument Serif", "Cormorant Garamond"', 600],
  ['NotoSerifDisp 400', '"Instrument Serif", "Noto Serif Display"', 400],
];
export const FontTest: React.FC = () => (
  <AbsoluteFill style={{ background: '#0A0A0F', padding: 50, color: '#EDEDF3', gap: 18 }}>
    <div style={{ fontFamily: FONT.sans, fontWeight: 800, fontSize: 80, letterSpacing: '-0.02em' }}>Записи экрана, Ёё «Glint»</div>
    <div style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: 50 }}>Бесплатно · без регистрации 600</div>
    {rows.map(([n, fam, w]) => (
      <div key={n}>
        <div style={{ fontFamily: FONT.sans, fontWeight: 600, fontSize: 22, color: '#6B6B80' }}>{n}</div>
        <span style={{ fontFamily: fam, fontStyle: 'italic', fontWeight: w, fontSize: 150, lineHeight: 1.1, ...gradientText() }}>shine. сияют.</span>
      </div>
    ))}
  </AbsoluteFill>
);
