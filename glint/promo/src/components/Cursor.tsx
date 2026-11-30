// macOS-style arrow cursor (from cursor-flyover's demo) drawn in screen space at a constant size,
// plus the click ripple (18 f, scale 0.3→1.5, fading) in Glint's accent.
import React from 'react';
import { EASE, alpha } from '../lib/polish';
import { C } from '../theme';

export const Cursor: React.FC<{ x: number; y: number; press?: number; size?: number; opacity?: number }> = ({
  x, y, press = 0, size = 46, opacity = 1,
}) => (
  <div style={{ position: 'absolute', left: x, top: y, opacity, pointerEvents: 'none' }}>
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      style={{
        position: 'absolute', left: -size * 0.075, top: -size * 0.05, overflow: 'visible',
        filter: 'drop-shadow(0 2px 2px rgba(0,0,0,0.45)) drop-shadow(0 8px 14px rgba(0,0,0,0.35))',
        transform: `scale(${(1 - 0.16 * press).toFixed(3)})`, transformOrigin: '3px 2px',
      }}
    >
      <path d="M4.5 2.5 L4.5 19.2 L8.9 15 L11.9 21.6 L14.9 20.3 L11.9 13.8 L18.2 13.4 Z" fill="#0d0d12" stroke="#ffffff" strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  </div>
);

/** progress 0..1 over the ripple's 18 f life */
export const Ripple: React.FC<{ x: number; y: number; progress: number; size?: number; color?: string }> = ({
  x, y, progress, size = 96, color = C.coral,
}) => {
  if (progress < 0 || progress >= 1) return null;
  const s = 0.3 + EASE.out(progress) * 1.2;
  return (
    <div
      style={{
        position: 'absolute', left: x - size / 2, top: y - size / 2, width: size, height: size, borderRadius: size / 2,
        border: `3px solid ${alpha(color, (1 - progress) * 0.9)}`, background: alpha(color, (1 - progress) * 0.14),
        transform: `scale(${s.toFixed(3)})`, pointerEvents: 'none',
      }}
    />
  );
};

/** press curve around a click frame: dips over 3 f, springs back with a small overshoot */
export const pressAt = (frame: number, clickAt: number) => {
  const pf = frame - clickAt;
  if (pf <= -2 || pf >= 8) return 0;
  if (pf < 1) return Math.min(1, (pf + 2) / 3);
  return 1 - EASE.overshoot(Math.min(1, (pf - 1) / 6));
};
