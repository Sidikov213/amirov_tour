// Glint promo — shared design tokens (from glint/src/styles/tokens.css) + fonts + motion tokens.
import type React from 'react';
import { Easing } from 'remotion';
import { FAMILY, loadFonts } from './fonts';

// ───────── Fonts ─────────
// Inter 600/700/800 (Latin + Cyrillic) for everything; the single emotional accent word per title uses the
// serif italic stack (Instrument Serif for Latin glyphs, Playfair Display italic for Cyrillic glyphs —
// Instrument Serif ships no Cyrillic). See fonts.ts; the render waits for all faces.
export const fontsReady = loadFonts();
export const FONT = FAMILY;

// ───────── Colors ─────────
export const C = {
  bg: '#0A0A0F',
  surface1: '#111118',
  surface2: '#17171F',
  surface3: '#1E1E28',
  hairline: 'rgba(255,255,255,0.08)',
  hairlineStrong: 'rgba(255,255,255,0.14)',
  text: '#EDEDF3',
  text2: '#A1A1B5',
  text3: '#6B6B80',
  gold: '#FFD36E',
  coral: '#FF7A59',
  violet: '#B45CFF',
  accent: '#FF7A59',
  success: '#3DD68C',
};

export const GLINT_GRADIENT = 'linear-gradient(90deg, #FFD36E 0%, #FF7A59 52%, #B45CFF 100%)';
export const GLINT_GRADIENT_135 = 'linear-gradient(135deg, #FFD36E 0%, #FF7A59 52%, #B45CFF 100%)';

// Gradient text (background-clip). Use drop-shadow on a wrapper, never text-shadow, with this.
export const gradientText = (bg = GLINT_GRADIENT): React.CSSProperties => ({
  backgroundImage: bg,
  WebkitBackgroundClip: 'text',
  backgroundClip: 'text',
  color: 'transparent',
  WebkitTextFillColor: 'transparent',
});

// ───────── Motion personality ─────────
export const EXPO_OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const MAIN_DUR = 20; // f — main entrance duration (18–24)

// ───────── Frame / safe zones (vertical social) ─────────
export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const SAFE = { left: 60, right: 1020, top: 180, bottom: 1560 };
export const CAPTION_Y = 1405; // caption line centre (band 1330–1480)
