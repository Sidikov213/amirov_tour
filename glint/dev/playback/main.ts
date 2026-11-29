// Dev-only harness for src/core/playback (not part of the app build).
// Open http://127.0.0.1:<port>/dev/playback/index.html — also driven by Playwright through window.__lab.
import { createProject } from '../../src/core/defaults';
import { PlaybackEngine } from '../../src/core/playback/engine';
import { BACKGROUND_PRESETS } from '../../src/core/render/backgrounds';
import { outputToContent } from '../../src/core/render/compositor';
import type { Clip, MediaRef, Project, ProjectMedia, Seconds } from '../../src/core/types';

const FIX = '/tests/fixtures/generated/';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('c');
const hud = $('hud');

type Scenario = 'cut' | 'split' | 'image';
const CLIPS: Record<'cut' | 'split', Clip[]> = {
  // Keeps 0–4 s at 1x, cuts 4–5.5 s (contains the full-screen flash at 4.9–5.4 s), then 5.5–10 s at 2x.
  cut: [
    { id: 'a', sourceStart: 0, sourceEnd: 4, speed: 1 },
    { id: 'b', sourceStart: 5.5, sourceEnd: 10, speed: 2 },
  ],
  // Contiguous clips (split for speed changes): no seek should ever happen.
  split: [
    { id: 'a', sourceStart: 0, sourceEnd: 3, speed: 1 },
    { id: 'b', sourceStart: 3, sourceEnd: 6, speed: 2 },
    { id: 'c', sourceStart: 6, sourceEnd: 10, speed: 1 },
  ],
};

const blobs: Record<string, Blob> = {};
async function blob(name: string): Promise<Blob> {
  if (!blobs[name]) blobs[name] = await (await fetch(FIX + name)).blob();
  return blobs[name];
}

function ref(kind: 'video' | 'image', b: Blob, w: number, h: number, duration: number, hasAudio: boolean): MediaRef {
  return { id: `${kind}-${w}`, kind, mimeType: b.type, width: w, height: h, duration, hasAudio, size: b.size };
}

const events: Array<{ at: number; t: Seconds; src: number; rate: number }> = [];
let ended = 0;
const playingChanges: boolean[] = [];
const errors: string[] = [];
const canvasSizes: string[] = [];

const engine = new PlaybackEngine({
  canvas,
  onTime: (t) => {
    const el = internals().active;
    events.push({ at: performance.now(), t, src: el?.currentTime ?? NaN, rate: el?.playbackRate ?? NaN });
    if (events.length > 5000) events.shift();
    $('time').textContent = t.toFixed(2);
    if (!scrubbing) $<HTMLInputElement>('scrub').value = String(Math.round((t / Math.max(1e-6, engine.duration)) * 1000));
  },
  onPlayingChange: (p) => playingChanges.push(p),
  onEnded: () => ended++,
  onError: (e) => errors.push(e.message),
  onCanvasSize: (s) => {
    canvasSizes.push(`${s.w}x${s.h}`);
    canvas.style.width = `${s.w / devicePixelRatio}px`;
    canvas.style.height = `${s.h / devicePixelRatio}px`;
  },
});
engine.setViewportSize({ w: 960 * devicePixelRatio, h: 540 * devicePixelRatio });

interface Internals {
  active: HTMLVideoElement | null;
  standby: HTMLVideoElement | null;
  webcam: HTMLVideoElement | null;
  playClip: number;
}
const internals = () => engine as unknown as Internals;

let project: Project;
async function load(s: Scenario): Promise<void> {
  if (s === 'image') {
    const png = await blob('screenshot.png');
    project = createProject({ screen: ref('image', png, 1920, 1080, 0, false) });
    project.overlays = [overlay('Screenshot overlay', 0, 1, 0.5, 0.12)];
    await engine.load(project, { screen: png });
    return;
  }
  const screen = await blob('screen.webm');
  const webcam = await blob('webcam.webm');
  project = createProject({ screen: ref('video', screen, 1920, 1080, 10.008, true), webcam: ref('video', webcam, 640, 480, 10, false) });
  project.clips = CLIPS[s];
  project.zooms = [{ id: 'z1', start: 1.2, end: 3.8, scale: 2, focus: { x: 0.78, y: 0.3 }, mode: 'fixed' }];
  project.overlays = [overlay('Hello from Glint', 0.5, 3.5, 0.5, 0.86)];
  const media: ProjectMedia = { screen, webcam };
  await engine.load(project, media);
}

function overlay(text: string, start: number, end: number, x: number, y: number) {
  return { id: `o-${text}`, start, end, text, style: 'pill' as const, position: { x, y }, size: 0.05, color: '#14151a', background: '#ffffff' };
}

/** Find the blue boxes in the preview canvas and map them back to SOURCE pixels (test-only readback). */
function findBoxes(): Array<{ x: number; y: number; n: number }> {
  const ctx = canvas.getContext('2d')!;
  const { width: W, height: H } = canvas;
  const data = ctx.getImageData(0, 0, W, H).data;
  const layout = engine.getLayout();
  const cam = engine.getCamera();
  if (!layout || !cam) return [];
  // Cluster blue pixels (#1f6feb) into left/right halves of the content.
  const acc = [
    { x: 0, y: 0, n: 0 },
    { x: 0, y: 0, n: 0 },
  ];
  for (let y = 0; y < H; y += 2) {
    for (let x = 0; x < W; x += 2) {
      const i = (y * W + x) * 4;
      if (Math.abs(data[i] - 0x1f) < 28 && Math.abs(data[i + 1] - 0x6f) < 28 && Math.abs(data[i + 2] - 0xeb) < 28) {
        const c = outputToContent(layout, cam, { x: x + 0.5, y: y + 0.5 });
        if (!c) continue;
        const k = c.x > 0.5 ? 1 : 0;
        acc[k].x += c.x * 1920;
        acc[k].y += c.y * 1080;
        acc[k].n++;
      }
    }
  }
  return acc.map((a) => (a.n ? { x: a.x / a.n, y: a.y / a.n, n: a.n } : { x: NaN, y: NaN, n: 0 }));
}

/** Mean luminance of the canvas pixel at the card content centre (detects the dark flash). */
function centerLuma(): number {
  const layout = engine.getLayout();
  if (!layout) return NaN;
  const ctx = canvas.getContext('2d')!;
  const cx = Math.round(layout.content.x + layout.content.w * 0.5);
  const cy = Math.round(layout.content.y + layout.content.h * 0.62);
  const d = ctx.getImageData(cx, cy, 1, 1).data;
  return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
}

function pixel(x: number, y: number): number[] {
  return Array.from(canvas.getContext('2d')!.getImageData(x, y, 1, 1).data);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Play from `from` for `ms`, optionally sampling the content centre luminance every frame. */
async function playFor(from: number, ms: number, sampleLuma = false) {
  await engine.seek(from);
  events.length = 0;
  const lumas: Array<{ t: number; l: number }> = [];
  let raf = 0;
  if (sampleLuma) {
    const f = () => {
      lumas.push({ t: engine.currentTime, l: centerLuma() });
      raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
  }
  const s0 = engine.getStats();
  engine.play();
  await sleep(ms);
  const stats = engine.getStats();
  engine.pause();
  cancelAnimationFrame(raf);
  return { events: events.slice(), lumas, stats, s0, time: engine.currentTime, playing: engine.playing };
}

let scrubbing = false;
$('play').onclick = () => engine.toggle();
$<HTMLInputElement>('scrub').oninput = (e) => {
  scrubbing = true;
  void engine.seek((Number((e.target as HTMLInputElement).value) / 1000) * engine.duration).then(() => (scrubbing = false));
};
let bgIndex = 0;
$('bg').onclick = () => setBackground(++bgIndex);
function setBackground(i: number) {
  const preset = BACKGROUND_PRESETS[i % BACKGROUND_PRESETS.length];
  project = { ...project, settings: { ...project.settings, background: preset.background } };
  engine.update(project);
  return preset.id;
}
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-scenario]')) b.onclick = () => void load(b.dataset.scenario as Scenario);

setInterval(() => {
  const s = engine.getStats();
  hud.textContent = `t=${engine.currentTime.toFixed(3)} / ${engine.duration.toFixed(3)}  playing=${engine.playing}\n` +
    `render fps=${s.fps.toFixed(1)} tick fps=${s.tickFps.toFixed(1)} video fps=${s.videoFps.toFixed(1)} render=${s.renderMs.toFixed(2)}ms\n` +
    `rendered=${s.rendered} skipped=${s.skipped} seeks=${s.seeks} gapless=${s.gaplessCuts} blocking=${s.blockingCuts} canvas=${s.canvas.w}x${s.canvas.h}`;
}, 250);

const lab = {
  engine, load, playFor, findBoxes, centerLuma, pixel, sleep, setBackground, internals,
  get project() { return project; },
  set project(p: Project) { project = p; },
  events, playingChanges, errors, canvasSizes,
  get ended() { return ended; },
};
(window as unknown as { __lab: typeof lab }).__lab = lab;
await load('cut');
document.title = 'ready';
