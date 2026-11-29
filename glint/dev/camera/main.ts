// Dev-only visual harness for src/core/camera.ts (not part of the app build).
import { cameraAt, ease, smoothTrack, viewportRect, zoomPhases } from '../../src/core/camera';
import type { CameraSettings, FocusKey, ZoomEasing, ZoomSegment } from '../../src/core/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const DURATION = 10;

function z(start: number, end: number, scale: number, x: number, y: number, extra: Partial<ZoomSegment> = {}): ZoomSegment {
  return { id: `${start}-${end}`, start, end, scale, focus: { x, y }, mode: 'fixed', ...extra };
}

function followTrack(): FocusKey[] {
  // Noisy "cursor" wandering right then down, as motion analysis would report it at 6 Hz.
  const raw: FocusKey[] = [];
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let t = 1; t <= 9; t += 1 / 6) {
    const u = (t - 1) / 8;
    raw.push({ t, x: 0.25 + 0.5 * u + rnd() * 0.015, y: 0.3 + 0.4 * u * u + rnd() * 0.015 });
  }
  return smoothTrack(raw, { w: 1920, h: 1080 });
}

const SCENARIOS: Record<string, ZoomSegment[]> = {
  'fixture (top-right 1-4s, bottom-left 6-9s)': [z(1, 4, 2, 0.78, 0.25), z(6, 9, 2, 0.22, 0.75)],
  'linked travel (gap 0.4s)': [z(1, 4, 2, 0.8, 0.22), z(4.4, 8, 2.2, 0.2, 0.78)],
  'back-to-back chain': [z(0.5, 3, 2, 0.75, 0.3), z(3, 5.5, 3, 0.3, 0.3), z(5.5, 8.5, 1.6, 0.5, 0.7)],
  'follow (smoothed noisy track)': [z(1, 9, 2.2, 0.5, 0.5, { mode: 'follow', track: followTrack() })],
};

const scenarioSel = $<HTMLSelectElement>('scenario');
for (const name of Object.keys(SCENARIOS)) scenarioSel.add(new Option(name, name));
const params = new URLSearchParams(location.search);
scenarioSel.selectedIndex = Number(params.get('s') ?? 0);
$<HTMLSelectElement>('easing').value = params.get('e') ?? 'smooth';
$<HTMLInputElement>('transition').value = params.get('tr') ?? '0.8';

function current(): { zooms: ZoomSegment[]; settings: CameraSettings } {
  const tr = Number($<HTMLInputElement>('transition').value);
  $('trv').textContent = tr.toFixed(2);
  return {
    zooms: SCENARIOS[scenarioSel.value],
    settings: { easing: $<HTMLSelectElement>('easing').value as ZoomEasing, transition: tr, motionBlur: false },
  };
}

function drawCurves(): void {
  const { zooms, settings } = current();
  const c = $<HTMLCanvasElement>('curves');
  const g = c.getContext('2d')!;
  const W = c.width, H = c.height, pad = 24;
  g.clearRect(0, 0, W, H);
  const X = (t: number) => pad + (t / DURATION) * (W - 2 * pad);
  const Y = (v: number) => H - pad - v * (H - 2 * pad);
  // hold windows
  for (const p of zoomPhases(zooms, settings)) {
    g.fillStyle = 'rgba(120,140,255,0.08)';
    g.fillRect(X(p.start), pad, X(p.end) - X(p.start), H - 2 * pad);
    g.fillStyle = 'rgba(120,140,255,0.14)';
    g.fillRect(X(p.holdStart), pad, X(p.holdEnd) - X(p.holdStart), H - 2 * pad);
  }
  g.strokeStyle = '#2a3040';
  for (let t = 0; t <= DURATION; t++) { g.beginPath(); g.moveTo(X(t), pad); g.lineTo(X(t), H - pad); g.stroke(); }
  const series: [string, (cam: ReturnType<typeof cameraAt>) => number][] = [
    ['#ffd166', (cam) => (cam.scale - 1) / 2], // 1x..3x
    ['#06d6a0', (cam) => cam.center.x],
    ['#4cc9f0', (cam) => cam.center.y],
    ['#ef476f', (cam) => cam.velocity],
    ['#b388ff', (cam) => cam.zoomAmount],
  ];
  for (const [color, f] of series) {
    g.strokeStyle = color; g.lineWidth = 1.5; g.beginPath();
    for (let i = 0; i <= 2000; i++) {
      const t = (i / 2000) * DURATION;
      const v = f(cameraAt(zooms, t, settings));
      if (i === 0) g.moveTo(X(t), Y(v)); else g.lineTo(X(t), Y(v));
    }
    g.stroke();
  }
  g.fillStyle = '#8a93a6';
  g.fillText('scale (1x..3x)  center.x  center.y  velocity  zoomAmount', pad, 14);
}

function drawEasings(): void {
  const c = $<HTMLCanvasElement>('easings');
  const g = c.getContext('2d')!;
  const S = c.width, pad = 20;
  g.clearRect(0, 0, S, S);
  const colors: Record<ZoomEasing, string> = { smooth: '#ffd166', snappy: '#06d6a0', cinematic: '#ef476f', linear: '#8a93a6' };
  for (const name of Object.keys(colors) as ZoomEasing[]) {
    g.strokeStyle = colors[name]; g.lineWidth = 2; g.beginPath();
    for (let i = 0; i <= 200; i++) {
      const t = i / 200;
      const x = pad + t * (S - 2 * pad), y = S - pad - ease(name, t) * (S - 2 * pad);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
}

const shot = new Image();
shot.src = '/tests/fixtures/generated/screenshot.png';

function renderThroughCamera(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: number): void {
  const { zooms, settings } = current();
  const cam = cameraAt(zooms, t, settings);
  const r = viewportRect(cam);
  const iw = shot.naturalWidth || 1920, ih = shot.naturalHeight || 1080;
  if (shot.complete && shot.naturalWidth) g.drawImage(shot, r.x * iw, r.y * ih, r.w * iw, r.h * ih, x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(x, y + h - 18, w, 18);
  g.fillStyle = '#fff';
  g.fillText(`t=${t.toFixed(1)}  ${cam.scale.toFixed(2)}x  v=${cam.velocity.toFixed(2)}`, x + 4, y + h - 5);
}

function drawStrip(): void {
  const c = $<HTMLCanvasElement>('strip');
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  const cols = 7, w = 160, h = 90, gap = 10;
  for (let i = 0; i <= 20; i++) {
    const t = i * 0.5;
    const col = i % cols, row = Math.floor(i / cols);
    renderThroughCamera(g, col * (w + gap), row * (h + gap + 4), w, h, t);
  }
  // full-frame view with all viewport rectangles overlaid
  const ox = 0, oy = 3 * (h + gap + 4) + 6, W = 640, H = 360;
  if (shot.complete && shot.naturalWidth) g.drawImage(shot, ox, oy, W, H);
  const { zooms, settings } = current();
  for (let t = 0; t <= DURATION; t += 0.1) {
    const r = viewportRect(cameraAt(zooms, t, settings));
    g.strokeStyle = `hsla(${(t / DURATION) * 300}, 90%, 60%, 0.8)`;
    g.strokeRect(ox + r.x * W, oy + r.y * H, r.w * W, r.h * H);
  }
}

let playStart = performance.now();
function loop(): void {
  if ($<HTMLInputElement>('play').checked) {
    const t = (((performance.now() - playStart) / 1000) % DURATION);
    const g = $<HTMLCanvasElement>('live').getContext('2d')!;
    renderThroughCamera(g, 0, 0, 640, 360, t);
  }
  requestAnimationFrame(loop);
}

function redraw(): void {
  drawCurves();
  drawEasings();
  drawStrip();
  // Perf probe: per-call cost of cameraAt.
  const { zooms, settings } = current();
  const t0 = performance.now();
  let acc = 0;
  for (let i = 0; i < 100000; i++) acc += cameraAt(zooms, (i * 0.0001) % DURATION, settings).scale;
  const us = ((performance.now() - t0) / 100000) * 1000;
  $('status').textContent = `cameraAt ≈ ${us.toFixed(2)} µs/call (${acc > 0 ? 'ok' : '?'})`;
  document.body.dataset.ready = '1';
}

for (const id of ['scenario', 'easing', 'transition']) $(id).addEventListener('input', redraw);
$('play').addEventListener('change', () => { playStart = performance.now(); });
shot.onload = redraw;
redraw();
loop();
