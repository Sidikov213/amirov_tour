// PageCam — adapted from video-shotcraft assets/lib/PageCam.tsx for a 1080×1920 viewport.
// A camera over a full-page 2x screenshot: (cx, cy) is the page-space CSS point placed at the screen anchor
// (default: viewport centre), zoom = output px per CSS px. Children are page-space overlays positioned in
// CSS px (same coordinate system as layout.json). Flat mode only (the vertical promo keeps UI frontal, Q6).
import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, staticFile } from 'remotion';

export type Cam = { cx: number; cy: number; zoom: number };
export type CamKey = Cam & { frame: number };

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Piecewise camera from keyframes (each segment eased; default = the template's bezier(.33,0,.15,1)). */
export const camFromKeys = (keys: CamKey[], frame: number, ease: (t: number) => number = Easing.bezier(0.33, 0, 0.15, 1)): Cam => {
  let a = keys[0], b = keys[keys.length - 1];
  if (frame <= keys[0].frame) return keys[0];
  if (frame >= b.frame) return b;
  for (let i = 0; i < keys.length - 1; i++) {
    if (frame >= keys[i].frame && frame <= keys[i + 1].frame) {
      a = keys[i];
      b = keys[i + 1];
      break;
    }
  }
  const t = a.frame === b.frame ? 1 : interpolate(frame, [a.frame, b.frame], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });
  // zoom interpolates in log space so perceived push speed is even
  return { cx: lerp(a.cx, b.cx, t), cy: lerp(a.cy, b.cy, t), zoom: Math.exp(lerp(Math.log(a.zoom), Math.log(b.zoom), t)) };
};

export const PageLayer: React.FC<{
  src: string; // staticFile path
  pageW: number; // CSS page width (image is 2x)
  pageH: number;
  cam: Cam;
  vw?: number;
  vh?: number;
  anchor?: { x: number; y: number }; // screen point the cam centre lands on
  filter?: string;
  bg?: string;
  children?: React.ReactNode;
}> = ({ src, pageW, pageH, cam, vw = 1080, vh = 1920, anchor, filter, bg = 'transparent', children }) => {
  const ax = anchor?.x ?? vw / 2;
  const ay = anchor?.y ?? vh / 2;
  return (
    <AbsoluteFill style={{ overflow: 'hidden', backgroundColor: bg }}>
      <div
        style={{
          position: 'absolute', left: 0, top: 0, width: pageW, height: pageH,
          transform: `translate(${(ax - cam.cx * cam.zoom).toFixed(3)}px, ${(ay - cam.cy * cam.zoom).toFixed(3)}px) scale(${cam.zoom.toFixed(5)})`,
          transformOrigin: '0 0',
          filter,
        }}
      >
        <Img src={staticFile(src)} style={{ position: 'absolute', left: 0, top: 0, width: pageW, height: pageH }} />
        {children}
      </div>
    </AbsoluteFill>
  );
};

/** Screen position of a page point under a camera. */
export const toScreen = (cam: Cam, p: { x: number; y: number }, anchor = { x: 540, y: 960 }) => ({
  x: anchor.x + (p.x - cam.cx) * cam.zoom,
  y: anchor.y + (p.y - cam.cy) * cam.zoom,
});
