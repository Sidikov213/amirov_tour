import { it } from 'vitest';
import { computeActivity, detectZooms, classifyActivity, type GrayFrame } from '../../src/core/analysis/motion';
const W = 160, H = 90, FPS = 6;
function fillRect(img: Uint8Array, x: number, y: number, w: number, h: number, v: number) { const x0=Math.max(0,Math.round(x)),y0=Math.max(0,Math.round(y)),x1=Math.min(W,Math.round(x+w)),y1=Math.min(H,Math.round(y+h)); for (let yy=y0;yy<y1;yy++) img.fill(v, yy*W+x0, yy*W+x1); }
const ui = (img: Uint8Array) => { img.fill(244); fillRect(img,0,0,W,6,228); fillRect(img,0,6,27,H-6,236); fillRect(img,103,12,50,32,255); fillRect(img,32,53,58,30,255); };
const box = (t0: number, t1: number, x0: number, y0: number, sx: number, sy: number) => (img: Uint8Array, t: number) => { const on = t>=t0&&t<=t1; fillRect(img, x0+(on?(t*20)%sx:0), y0+(on?(t*7.5)%sy:0), 10, 7, 100); };
const flash = (img: Uint8Array, t: number) => { if (t>=4.9&&t<=5.4) img.fill(42); };
it('debug', () => {
  const frames: GrayFrame[] = [];
  for (let k = 0; k <= 60; k++) { const t = k/FPS; const img = new Uint8Array(W*H); ui(img); box(1,4,105,15,36,22)(img,t); box(6,9,34,55,45,20)(img,t); flash(img,t); frames.push({t,w:W,h:H,data:img}); }
  const s = computeActivity(frames);
  const kinds = classifyActivity(s);
  console.log(s.map((x,i)=>`${x.t.toFixed(2)} ${kinds[i]} c=${x.changed.toFixed(5)} ${x.bbox?`bb=${x.bbox.x.toFixed(2)},${x.bbox.y.toFixed(2)},${x.bbox.w.toFixed(2)},${x.bbox.h.toFixed(2)}`:''}`).join('\n'));
  console.log(JSON.stringify(detectZooms(s, 10), null, 1));
});
