// Dev-only visual harness for src/core/render (not part of the app build).
// Open http://127.0.0.1:<port>/dev/compositor/index.html
import { cameraAt } from '../../src/core/camera';
import { defaultSettings } from '../../src/core/defaults';
import { BACKGROUND_PRESETS, backgroundToCss } from '../../src/core/render/backgrounds';
import { Compositor, computeLayout, getOutputSize, preloadRenderFonts } from '../../src/core/render/compositor';
import type { ActiveOverlay, CameraState, ProjectSettings, RenderSources, Size, TextOverlay } from '../../src/core/types';
import { drawDashboard, drawPhoto } from './scenes';

const $ = (id: string) => document.getElementById(id)!;
const status = (s: string) => ($('status').textContent = s);

const IDENT: CameraState = { scale: 1, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 0 };

interface Scene {
  id: string;
  label: string;
  short: number;
  settings: (s: ProjectSettings) => void;
  camera?: CameraState;
  overlays?: ActiveOverlay[];
  screen?: 'dashboard' | 'fixture' | 'none';
  webcam?: boolean;
  bgImage?: boolean;
}

const overlay = (style: TextOverlay['style'], text: string, x: number, y: number, extra: Partial<TextOverlay> = {}): ActiveOverlay => ({
  overlay: {
    id: `${style}-${text}`,
    start: 0,
    end: 5,
    text,
    style,
    position: { x, y },
    size: 0.045,
    color: '#ffffff',
    background: style === 'pill' ? '#111111' : 'rgba(0,0,0,0.6)',
    ...extra,
  },
  appear: 1,
});

const SCENES: Scene[] = [
  { id: 'default', label: 'Default video look (studio, webcam circle, watermark)', short: 540, settings: () => {}, webcam: true },
  {
    id: 'macos-light',
    label: 'macOS light · dune · title overlay',
    short: 540,
    settings: (s) => {
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'dune')!.background;
      s.frame.chrome = 'macos-light';
      s.frame.chromeTitle = 'Acme Analytics — Overview';
    },
    overlays: [overlay('title', 'Ship dashboards in minutes', 0.5, 0.12, { size: 0.07 })],
  },
  {
    id: 'macos-dark',
    label: 'macOS dark · ink · pill overlay',
    short: 540,
    settings: (s) => {
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'ink')!.background;
      s.frame.chrome = 'macos-dark';
      s.frame.chromeTitle = 'Terminal';
    },
    overlays: [overlay('pill', 'Click “New report”', 0.72, 0.2)],
  },
  {
    id: 'browser-light',
    label: 'Browser light · paper · caption · rounded webcam',
    short: 540,
    settings: (s) => {
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'paper')!.background;
      s.frame.chrome = 'browser-light';
      s.frame.chromeTitle = 'app.acme.com/overview';
      s.webcam.shape = 'rounded';
    },
    webcam: true,
    overlays: [overlay('caption', 'Here is how revenue grew after the redesign — up 12% in a month', 0.45, 0.9, { size: 0.036 })],
  },
  {
    id: 'browser-dark',
    label: 'Browser dark · slate · border',
    short: 540,
    settings: (s) => {
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'slate')!.background;
      s.frame.chrome = 'browser-dark';
      s.frame.radius = 0.03;
    },
  },
  {
    id: 'zoom',
    label: 'Zoom ×2 on top-right, webcam shrunk (zoomAmount 1)',
    short: 540,
    settings: (s) => {
      s.frame.chrome = 'macos-light';
    },
    camera: { scale: 2, center: { x: 0.75, y: 0.25 }, velocity: 0, zoomAmount: 1 },
    webcam: true,
  },
  {
    id: 'zoom-fixture',
    label: 'Fixture screenshot, zoom ×2.4 bottom-left, pill',
    short: 540,
    settings: (s) => {
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'fog')!.background;
    },
    camera: { scale: 2.4, center: { x: 0.2, y: 0.8 }, velocity: 0, zoomAmount: 1 },
    screen: 'fixture',
    overlays: [overlay('pill', 'Drag the card here', 0.5, 0.12)],
  },
  {
    id: 'crop',
    label: 'Crop (right half, top 60%), auto aspect, border',
    short: 540,
    settings: (s) => {
      s.crop = { x: 0.5, y: 0, w: 0.5, h: 0.6 };
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'clay')!.background;
      s.frame.borderWidth = 0.006;
      s.frame.borderColor = 'rgba(255,255,255,0.6)';
    },
  },
  {
    id: 'image-bg',
    label: 'Image background (blur 24, dim 0.15), browser light',
    short: 540,
    settings: (s) => {
      s.background = { type: 'image', mediaId: 'photo', blur: 24, dim: 0.15 };
      s.frame.chrome = 'browser-light';
    },
    bgImage: true,
  },
  {
    id: 'vertical',
    label: '9:16 · ocean-deep · square webcam bottom-left · plain overlay',
    short: 540,
    settings: (s) => {
      s.aspect = '9:16';
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'ocean-deep')!.background;
      s.webcam.shape = 'square';
      s.webcam.corner = 'bottom-left';
      s.frame.padding = 0.06;
    },
    webcam: true,
    overlays: [overlay('plain', 'Plain text overlay', 0.5, 0.2, { size: 0.04 })],
  },
  {
    id: 'placeholder',
    label: 'Placeholder (no screen frame yet) · charcoal',
    short: 540,
    settings: (s) => {
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'charcoal')!.background;
      s.frame.chrome = 'macos-dark';
    },
    screen: 'none',
  },
  {
    id: 'detail',
    label: '1080p detail: studio, macOS dark, webcam, pill',
    short: 1080,
    settings: (s) => {
      s.frame.chrome = 'macos-dark';
      s.frame.chromeTitle = 'Acme Analytics';
    },
    webcam: true,
    overlays: [overlay('pill', 'Click “New report”', 0.72, 0.2)],
  },
  {
    id: 'edge-radius',
    label: 'Edge: 4:5, radius max (0.08), macOS light, long title, wrapped pill at appear 0.5',
    short: 540,
    settings: (s) => {
      s.aspect = '4:5';
      s.frame.radius = 0.08;
      s.frame.chrome = 'macos-light';
      s.frame.chromeTitle = 'A very long window title that certainly does not fit in this narrow window';
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'sage')!.background;
    },
    overlays: [
      { ...overlay('pill', 'A long callout that has to wrap onto multiple lines because it is long', 0.5, 0.15, { size: 0.04 }), appear: 0.5 },
      overlay('caption', 'Captions\nsupport explicit line breaks', 0.5, 0.88, { size: 0.032 }),
    ],
  },
  {
    id: 'edge-webcam',
    label: 'Edge: webcam custom position (centre-left), shadow 1, thick border, browser dark long URL',
    short: 540,
    settings: (s) => {
      s.aspect = '4:3';
      s.frame.chrome = 'browser-dark';
      s.frame.chromeTitle = 'https://very-long-subdomain.example.com/some/really/long/path/that/keeps/going?query=1';
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'forest-deep')!.background;
      s.webcam.customPosition = { x: 0.12, y: 0.55 };
      s.webcam.shadow = 1;
      s.webcam.borderWidth = 0.012;
      s.webcam.borderColor = '#f1efea';
      s.webcam.size = 0.3;
    },
    webcam: true,
  },
  {
    id: 'motion-blur',
    label: 'Motion blur on, camera mid-zoom (×1.5) at velocity 1',
    short: 540,
    settings: (s) => {
      s.camera.motionBlur = true;
      s.frame.chrome = 'macos-dark';
    },
    camera: { scale: 1.5, center: { x: 0.6, y: 0.4 }, velocity: 1, zoomAmount: 0.5 },
    webcam: true,
  },
  {
    id: 'ru-title',
    label: 'Cyrillic: title + pill on sage, macOS light',
    short: 540,
    settings: (s) => {
      s.background = BACKGROUND_PRESETS.find((p) => p.id === 'sage')!.background;
      s.frame.chrome = 'macos-light';
      s.frame.chromeTitle = 'Отчёт — Обзор';
    },
    overlays: [overlay('title', 'Запишите экран', 0.5, 0.12, { size: 0.07, color: '#111111' }), overlay('pill', 'Нажмите «Новый отчёт»', 0.7, 0.86)],
  },
  {
    id: 'transparent',
    label: 'Transparent background (image export), 1:1',
    short: 540,
    settings: (s) => {
      s.background = { type: 'transparent' };
      s.aspect = '1:1';
    },
  },
];

async function loadBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  return createImageBitmap(await res.blob());
}

async function webcamFrame(): Promise<ImageBitmap> {
  const v = document.createElement('video');
  v.muted = true;
  v.src = '/tests/fixtures/generated/webcam.webm';
  await new Promise<void>((resolve, reject) => {
    v.onloadeddata = () => resolve();
    v.onerror = () => reject(new Error('webcam fixture failed to load'));
  });
  v.currentTime = 2;
  await new Promise<void>((resolve) => (v.onseeked = () => resolve()));
  return createImageBitmap(v);
}

function makeCanvas(size: Size, id: string, label: string, host: HTMLElement): HTMLCanvasElement {
  const fig = document.createElement('figure');
  const c = document.createElement('canvas');
  c.id = id;
  c.width = size.w;
  c.height = size.h;
  c.style.width = `${size.w}px`;
  c.style.height = `${size.h}px`;
  const cap = document.createElement('figcaption');
  cap.textContent = label;
  fig.append(c, cap);
  host.append(fig);
  return c;
}

async function main() {
  await preloadRenderFonts();
  const dashboard = drawDashboard();
  const fixture = await loadBitmap('/tests/fixtures/generated/screenshot.png');
  const cam = await webcamFrame();
  const photo = drawPhoto();
  const comp = new Compositor({ quality: 'export' });

  for (const scene of SCENES) {
    const s = defaultSettings('video');
    scene.settings(s);
    const screen = scene.screen === 'none' ? null : scene.screen === 'fixture' ? fixture : dashboard;
    const screenSize = { w: 1920, h: 1080 };
    const out = getOutputSize(s, screenSize, scene.short);
    const layout = computeLayout(s, screenSize, out);
    const canvas = makeCanvas(out, `c-${scene.id}`, `${scene.label} — ${out.w}×${out.h}`, $('configs'));
    const ctx = canvas.getContext('2d')!;
    const sources: RenderSources = {
      screen,
      screenSize,
      webcam: scene.webcam ? cam : null,
      webcamSize: { w: cam.width, h: cam.height },
      backgroundImage: scene.bgImage ? photo : null,
      backgroundImageSize: { w: photo.width, h: photo.height },
    };
    comp.render(ctx, s, sources, { camera: scene.camera ?? IDENT, overlays: scene.overlays ?? [], time: 0 }, layout);
  }

  // Preset gallery: same card on every preset, plus the CSS swatch for comparison.
  const small = new Compositor({ quality: 'export' });
  for (const p of BACKGROUND_PRESETS) {
    const s = defaultSettings('video');
    s.background = p.background;
    s.aspect = '16:9';
    s.watermark = false;
    const out = getOutputSize(s, { w: 1920, h: 1080 }, 180);
    const canvas = makeCanvas(out, `p-${p.id}`, p.id, $('presets'));
    small.render(canvas.getContext('2d')!, s, { screen: dashboard, screenSize: { w: 1920, h: 1080 } }, { camera: IDENT, overlays: [], time: 0 }, computeLayout(s, { w: 1920, h: 1080 }, out));
    const sw = document.createElement('figure');
    const div = document.createElement('div');
    div.className = 'swatch';
    div.style.background = backgroundToCss(p.background);
    const cap = document.createElement('figcaption');
    cap.textContent = p.id;
    sw.append(div, cap);
    $('swatches').append(sw);
  }

  await timelineStrip(cam);
  await workerCheck(dashboard);
  status('rendered');
  (window as unknown as { __ready: boolean }).__ready = true;
}

/** Real video frames through the real camera: what the preview/export will show. */
async function timelineStrip(webcam: ImageBitmap): Promise<void> {
  const v = document.createElement('video');
  v.muted = true;
  v.src = '/tests/fixtures/generated/screen.webm';
  await new Promise<void>((resolve, reject) => {
    v.onloadeddata = () => resolve();
    v.onerror = () => reject(new Error('screen fixture failed to load'));
  });
  const s = defaultSettings('video');
  s.frame.chrome = 'browser-light';
  s.background = BACKGROUND_PRESETS.find((p) => p.id === 'mist')!.background;
  const zooms = [
    { id: 'a', start: 1, end: 4, scale: 2, focus: { x: 0.78, y: 0.3 }, mode: 'fixed' as const },
    { id: 'b', start: 6, end: 9, scale: 2, focus: { x: 0.25, y: 0.75 }, mode: 'fixed' as const },
  ];
  const screenSize = { w: v.videoWidth, h: v.videoHeight };
  const out = getOutputSize(s, screenSize, 270);
  const layout = computeLayout(s, screenSize, out);
  const comp = new Compositor({ quality: 'export' });
  for (const t of [0.5, 1.3, 2.5, 4.2, 5.1, 6.4, 8]) {
    v.currentTime = t;
    await new Promise<void>((resolve) => (v.onseeked = () => resolve()));
    const camera = cameraAt(zooms, t, s.camera);
    const c = makeCanvas(out, `t-${t}`, `t=${t}s scale ${camera.scale.toFixed(2)} zoomAmount ${camera.zoomAmount.toFixed(2)}`, $('timeline'));
    comp.render(c.getContext('2d')!, s, { screen: v, screenSize, webcam, webcamSize: { w: webcam.width, h: webcam.height } }, { camera, overlays: [], time: t }, layout);
  }
}

/** Render one frame inside a worker on an OffscreenCanvas (export path) and show it. */
async function workerCheck(dashboard: OffscreenCanvas): Promise<void> {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const bitmap = await createImageBitmap(dashboard);
  const result = await new Promise<{ bitmap?: ImageBitmap; error?: string; ms?: number }>((resolve) => {
    worker.onmessage = (e) => resolve(e.data);
    worker.onerror = (e) => resolve({ error: e.message });
    worker.postMessage({ screen: bitmap }, [bitmap]);
  });
  worker.terminate();
  const host = $('worker');
  if (!result.bitmap) {
    host.textContent = `worker failed: ${result.error}`;
    (window as unknown as { __workerError: string }).__workerError = result.error ?? 'unknown';
    return;
  }
  const c = makeCanvas({ w: result.bitmap.width, h: result.bitmap.height }, 'c-worker', `Rendered in a worker (${result.ms?.toFixed(1)} ms first frame)`, host);
  c.getContext('2d')!.drawImage(result.bitmap, 0, 0);
}

main().catch((e) => {
  status(`error: ${e?.stack ?? e}`);
  (window as unknown as { __error: string }).__error = String(e?.stack ?? e);
});

// ---------------------------------------------------------------------------
// Performance: render at 1080p with a playing video source and an animated camera.
// Call window.__perf() from devtools / Playwright.
// ---------------------------------------------------------------------------

interface PerfVariant {
  shadow?: boolean;
  chrome?: boolean;
  webcam?: boolean;
  overlays?: boolean;
  watermark?: boolean;
  screen?: boolean;
  animate?: boolean;
}

async function perf(
  frames = 240,
  offscreen = false,
  quality: 'preview' | 'export' = 'preview',
  variant: PerfVariant = {},
): Promise<Record<string, number | string>> {
  const on = (k: keyof PerfVariant) => variant[k] !== false;
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.src = '/tests/fixtures/generated/screen.webm';
  await video.play();
  const cam = await webcamFrame();
  const s = defaultSettings('video');
  s.frame.chrome = on('chrome') ? 'macos-dark' : 'none';
  if (!on('shadow')) s.frame.shadow = 0;
  s.watermark = on('watermark');
  s.aspect = '16:9';
  const screenSize = { w: 1920, h: 1080 };
  const out = getOutputSize(s, screenSize, 1080);
  const layout = computeLayout(s, screenSize, out);
  const canvas: HTMLCanvasElement | OffscreenCanvas = offscreen ? new OffscreenCanvas(out.w, out.h) : document.createElement('canvas');
  canvas.width = out.w;
  canvas.height = out.h;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const comp = new Compositor({ quality });
  const overlays = on('overlays') ? [overlay('pill', 'Click “New report”', 0.7, 0.15)] : [];
  const camera: CameraState = { scale: 1, center: { x: 0.5, y: 0.5 }, velocity: 0, zoomAmount: 0 };
  const sources: RenderSources = {
    screen: on('screen') ? video : null,
    screenSize,
    webcam: on('webcam') ? cam : null,
    webcamSize: { w: cam.width, h: cam.height },
  };
  const state = { camera, overlays, time: 0 };
  // Warm-up (cache builds)
  for (let i = 0; i < 10; i++) comp.render(ctx, s, sources, state, layout);
  const animate = (i: number) => {
    const t = on('animate') ? i / frames : 0;
    camera.scale = 1 + Math.sin(t * Math.PI) * 1.2;
    camera.center.x = 0.5 + 0.25 * Math.sin(t * Math.PI);
    camera.center.y = 0.5 - 0.2 * Math.sin(t * Math.PI);
    camera.zoomAmount = Math.sin(t * Math.PI);
  };
  let cpu = 0;
  const tStart = performance.now();
  if (offscreen) {
    // Export-like: every frame is snapshotted into a VideoFrame (what an encoder consumes).
    for (let i = 0; i < frames; i++) {
      animate(i);
      const t0 = performance.now();
      comp.render(ctx, s, sources, state, layout);
      cpu += performance.now() - t0;
      const vf = new VideoFrame(canvas as OffscreenCanvas, { timestamp: i * 33333 });
      vf.close();
      if (i % 30 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    ctx.getImageData(0, 0, 1, 1);
  } else {
    // Preview-like: visible canvas, one frame per animation frame.
    const el = canvas as HTMLCanvasElement;
    el.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:270px';
    document.body.append(el);
    for (let i = 0; i < frames; i++) {
      animate(i);
      await new Promise((r) => requestAnimationFrame(r));
      const t0 = performance.now();
      comp.render(ctx, s, sources, state, layout);
      cpu += performance.now() - t0;
    }
    await new Promise((r) => requestAnimationFrame(r));
    el.remove();
  }
  const wall = performance.now() - tStart;
  video.pause();
  comp.dispose();
  return {
    mode: `${offscreen ? 'OffscreenCanvas' : 'HTMLCanvas'} ${quality} ${out.w}x${out.h} ${JSON.stringify(variant)}`,
    cpuMsPerFrame: +(cpu / frames).toFixed(3),
    wallMsPerFrame: +(wall / frames).toFixed(3),
  };
}

(window as unknown as { __perf: typeof perf }).__perf = perf;
