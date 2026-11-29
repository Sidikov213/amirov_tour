// Dev-only harness for src/core/export (not part of the app build). Driven by Playwright through
// the window.glintExport API, or by hand with the buttons.
import { createProject } from '../../src/core/defaults';
import {
  estimateExportBytes,
  exportImage,
  exportSize,
  exportVideo,
  getExportCapabilities,
  isAbortError,
  maxExportResolution,
  suggestFileName,
} from '../../src/core/export/exporter';
import type { ExportOptions, ExportProgress, ImageExportOptions, MediaRef, Project, ProjectMedia } from '../../src/core/types';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const FIX = '/tests/fixtures/generated/';

async function fetchBlob(name: string): Promise<Blob> {
  const r = await fetch(FIX + name);
  if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
  return r.blob();
}

function ref(id: string, kind: 'video' | 'image', mimeType: string, w: number, h: number, duration: number, hasAudio: boolean, size: number): MediaRef {
  return { id, kind, mimeType, width: w, height: h, duration, hasAudio, size, fps: kind === 'video' ? 30 : undefined };
}

interface Fixtures {
  screenWebm: Blob;
  screenMp4: Blob;
  webcam: Blob;
  screenshot: Blob;
}
let fixtures: Fixtures | null = null;

async function loadFixtures(): Promise<Fixtures> {
  if (!fixtures) {
    const [screenWebm, screenMp4, webcam, screenshot] = await Promise.all(['screen.webm', 'screen.mp4', 'webcam.webm', 'screenshot.png'].map(fetchBlob));
    fixtures = { screenWebm, screenMp4, webcam, screenshot };
  }
  return fixtures;
}

/**
 * The reference edit: clip A = source [0.5, 4.5) at 1x (4 s), clip B = source [5.5, 9.5) at 2x (2 s)
 * → 6 s output. A 2x zoom on the top-right activity (source 1–4 s), a pill overlay at 0.5–3 s output,
 * the webcam bubble, and a mac window chrome.
 */
export function videoProject(f: Fixtures, source: 'webm' | 'mp4', patch?: (p: Project) => void): { project: Project; media: ProjectMedia } {
  const screenBlob = source === 'webm' ? f.screenWebm : f.screenMp4;
  const project = createProject({
    name: 'Демо экспорта: Glint!',
    screen: ref('screen', 'video', screenBlob.type, 1920, 1080, 10, true, screenBlob.size),
    webcam: ref('webcam', 'video', 'video/webm', 640, 480, 10, false, f.webcam.size),
  });
  project.clips = [
    { id: 'a', sourceStart: 0.5, sourceEnd: 4.5, speed: 1 },
    { id: 'b', sourceStart: 5.5, sourceEnd: 9.5, speed: 2 },
  ];
  project.zooms = [{ id: 'z1', start: 1, end: 4, scale: 2, focus: { x: 0.75, y: 0.25 }, mode: 'fixed' }];
  project.overlays = [
    { id: 'o1', start: 0.5, end: 3, text: 'Auto-zoom on the action ✨', style: 'pill', position: { x: 0.5, y: 0.86 }, size: 0.045, color: '#ffffff', background: 'rgba(17,17,24,0.78)' },
  ];
  project.settings.frame.chrome = 'macos-dark';
  patch?.(project);
  return { project, media: { screen: screenBlob, webcam: f.webcam } };
}

interface RunResult {
  ok: boolean;
  error?: string;
  errorName?: string;
  base64?: string;
  mimeType?: string;
  fileName?: string;
  codecs?: string;
  bytes?: number;
  estimate?: number;
  ms?: number;
  frames?: number;
  renderFps?: number;
  size?: { w: number; h: number };
  progressCount?: number;
  stages?: string[];
  lastProgress?: ExportProgress | null;
}

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

let current: AbortController | null = null;

async function runVideo(opts: ExportOptions, source: 'webm' | 'mp4' = 'webm', cancelAt?: number, patch?: string): Promise<RunResult> {
  const f = await loadFixtures();
  const { project, media } = videoProject(f, source, (p) => {
    if (patch === 'muteSpedUpOff') p.settings.audio.muteSpedUp = false;
    if (patch === 'transparent') p.settings.background = { type: 'transparent' };
  });
  const ctl = new AbortController();
  current = ctl;
  const stages: string[] = [];
  let progressCount = 0;
  let last: ExportProgress | null = null;
  const t0 = performance.now();
  try {
    const res = await exportVideo(project, media, opts, {
      signal: ctl.signal,
      onProgress: (p) => {
        progressCount++;
        last = p;
        if (stages[stages.length - 1] !== p.stage) stages.push(p.stage);
        $<HTMLProgressElement>('bar').value = p.progress;
        $('status').textContent = `${p.stage} ${(p.progress * 100).toFixed(0)}% ${p.frame ?? ''}/${p.totalFrames ?? ''} ${p.fps ?? ''}fps eta ${p.eta?.toFixed(1) ?? ''}s`;
        if (cancelAt !== undefined && p.progress >= cancelAt) ctl.abort();
      },
    });
    const ms = performance.now() - t0;
    const lp = last as ExportProgress | null;
    return {
      ok: true,
      base64: await toBase64(res.blob),
      mimeType: res.mimeType,
      fileName: res.fileName,
      codecs: res.codecs,
      bytes: res.blob.size,
      estimate: estimateExportBytes(project, opts),
      ms,
      frames: lp?.totalFrames,
      renderFps: lp?.totalFrames ? lp.totalFrames / (ms / 1000) : undefined,
      size: exportSize(project, opts),
      progressCount,
      stages,
      lastProgress: last,
    };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e), errorName: isAbortError(e) ? 'AbortError' : (e as Error)?.name, ms: performance.now() - t0, stages, progressCount, lastProgress: last };
  } finally {
    current = null;
  }
}

/** Arbitrary screen file (served by the test driver) with a single full-length clip and no webcam. */
async function runCustom(url: string, w: number, h: number, duration: number, opts: ExportOptions, withZoom = false): Promise<RunResult> {
  const r = await fetch(url);
  const blob = await r.blob();
  const project = createProject({ name: 'custom', screen: ref('screen', 'video', blob.type, w, h, duration, true, blob.size) });
  if (withZoom) project.zooms = [{ id: 'z', start: 1, end: 4, scale: 2, focus: { x: 0.75, y: 0.25 }, mode: 'fixed' }];
  const t0 = performance.now();
  try {
    const res = await exportVideo(project, { screen: blob }, opts);
    const ms = performance.now() - t0;
    return { ok: true, base64: await toBase64(res.blob), mimeType: res.mimeType, codecs: res.codecs, bytes: res.blob.size, estimate: estimateExportBytes(project, opts), ms, size: exportSize(project, opts) };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e), errorName: (e as Error)?.name };
  }
}

async function runImage(kind: 'screenshot' | 'frame', opts: ImageExportOptions, transparent: boolean, atTime = 2): Promise<RunResult> {
  const f = await loadFixtures();
  let project: Project;
  let media: ProjectMedia;
  if (kind === 'screenshot') {
    project = createProject({ name: 'Скриншот', screen: ref('shot', 'image', 'image/png', 1920, 1080, 0, false, f.screenshot.size) });
    project.overlays = [{ id: 'o', start: 0, end: 0, text: 'New dashboard', style: 'title', position: { x: 0.5, y: 0.1 }, size: 0.05, color: '#fff', background: 'transparent' }];
    media = { screen: f.screenshot };
  } else {
    ({ project, media } = videoProject(f, 'webm'));
  }
  if (transparent) project.settings.background = { type: 'transparent' };
  const t0 = performance.now();
  try {
    const res = await exportImage(project, media, opts, atTime);
    return { ok: true, base64: await toBase64(res.blob), mimeType: res.mimeType, fileName: res.fileName, codecs: res.codecs, bytes: res.blob.size, ms: performance.now() - t0 };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e), errorName: (e as Error)?.name };
  }
}

async function info(): Promise<unknown> {
  const f = await loadFixtures();
  const { project } = videoProject(f, 'webm');
  const opts: ExportOptions = { format: 'mp4', resolution: '1080p', fps: 30, quality: 'high' };
  const size = exportSize(project, opts);
  return {
    caps720: await getExportCapabilities({ w: 1280, h: 720 }, 30),
    caps: await getExportCapabilities(size, 30),
    size,
    max: maxExportResolution(project),
    fileName: suggestFileName(project, 'mp4'),
  };
}

declare global {
  interface Window {
    glintExport: { runVideo: typeof runVideo; runImage: typeof runImage; runCustom: typeof runCustom; info: typeof info; ready: boolean };
  }
}
window.glintExport = { runVideo, runImage, runCustom, info, ready: true };

function show(r: RunResult): void {
  $('log').textContent += `${JSON.stringify({ ...r, base64: r.base64 ? `${r.base64.length} b64 chars` : undefined })}\n`;
  if (r.ok && r.base64 && r.mimeType) {
    const url = `data:${r.mimeType};base64,${r.base64}`;
    const el = r.mimeType.startsWith('video/') ? Object.assign(document.createElement('video'), { controls: true, src: url }) : Object.assign(document.createElement('img'), { src: url });
    $('out').prepend(el);
  }
}

for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-fmt]')) {
  b.onclick = async () => show(await runVideo({ format: b.dataset.fmt as ExportOptions['format'], resolution: '720p', fps: 30, quality: 'high' }));
}
$('cancel').onclick = () => current?.abort();
$('status').textContent = 'ready';
