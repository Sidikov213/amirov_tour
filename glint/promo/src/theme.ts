// Glint promo — shared design tokens, design language v2 «Studio instrument» (glint/DESIGN.md,
// glint/src/styles/tokens.css) + fonts + motion tokens.
//
// Rules this file encodes for every scene: neutral surfaces only (paper / graphite); exactly two functional
// colors — REC red (recording, live) and Signal blue (selection, focus); no gradients in type / captions /
// tags, no glows, no sparkles, no serif accent; small radii, 1 px hairlines; mono for real metadata.
import { Easing } from 'remotion';
import { FAMILY, loadFonts } from './fonts';

// ───────── Fonts ─────────
// Onest 400–700 for everything you read; JetBrains Mono 400/500 for timecodes, resolutions, labels.
export const fontsReady = loadFonts();
export const FONT = FAMILY;

// ───────── Colors ─────────
export const C = {
  // graphite (app scope) — the default stage of the promo
  bg: '#18181A', // app background / stage
  panel: '#202023',
  panel2: '#28282C',
  panel3: '#323237',
  line: '#34343A', // hairlines on graphite
  text: '#ECECEE',
  text2: '#A3A3AA',
  text3: '#71717A',
  black: '#111111',
  // paper (landing scope)
  paper: '#F6F6F4',
  surface: '#FFFFFF',
  ink: '#111111',
  ink2: '#55565A',
  ink3: '#8B8C90',
  rule: '#E3E3DF',
  // functional
  rec: '#E5322D', // REC dot, record button — recording / live moments only
  signal: '#4C82FF', // selection / focus on graphite
  signalPaper: '#2F6BFF', // selection / focus on paper / light content
};

// Mono label style (DESIGN.md: small uppercase labels, letter-spacing 0.04–0.08em).
export const monoLabel = (size: number, color: string = C.text2) => ({
  fontFamily: FONT.mono,
  fontWeight: 500 as const,
  fontSize: size,
  letterSpacing: '0.06em',
  textTransform: 'uppercase' as const,
  color,
  fontVariantNumeric: 'tabular-nums' as const,
  whiteSpace: 'nowrap' as const,
});

// Timecode HH:MM:SS:FF (30 fps) — real information, never decoration.
export const timecode = (frames: number, fps = 30) => {
  const f = Math.max(0, Math.floor(frames));
  const s = Math.floor(f / fps);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f % fps)}`;
};

// The product's REC tally blink (global.css g-blink: 1.2 s period, on for 55 %, then 25 % opacity).
export const tallyBlink = (frame: number, period = 36) => (((frame % period) + period) % period < period * 0.56 ? 1 : 0.25);

// ───────── Motion personality ─────────
// Calm and exact: expo-out entrances, no squash, overshoot ≤ 1.02.
export const EXPO_OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const MAIN_DUR = 20; // f — main entrance duration (18–24)

// ───────── Frame / safe zones (vertical social) ─────────
export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const SAFE = { left: 60, right: 1020, top: 180, bottom: 1560 };
export const GUTTER = 72; // left text edge for left-aligned typography
export const CAPTION_Y = 1405; // caption line centre (band 1330–1480)
