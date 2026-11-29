/**
 * Dev harness for the "analysis" module (not shipped). Open /dev/analysis/ on the dev server.
 * Results are also published on window.__glint (window.__glintDone = true when finished) for Playwright.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Output, VideoSampleSink, WebMOutputFormat } from 'mediabunny';
import { FrameReader, analysisSize, toCropRectangle } from '../../src/core/analysis/frameReader';
import { analyzeActivity, autoZoom, lastAnalysisInfo } from '../../src/core/analysis/autozoom';
import { classifyActivity, computeActivity, detectZooms, type ActivityKind, type GrayFrame } from '../../src/core/analysis/motion';
import { planSampling, runSampling } from '../../src/core/analysis/sampler';
import {
  extractFilmstrip,
  extractWaveform,
  isImageBlob,
  isVideoBlob,
  makeThumbnail,
  MediaFileError,
  prepareRecording,
  probeMedia,
} from '../../src/core/media/media';
import type { ActivitySample, ZoomSegment } from '../../src/core/types';

type Json = Record<string, unknown>;
const report: Json = { files: {}, checks: [] as Json[] };
const w = window as unknown as { __glint: Json; __glintDone: boolean; __glintError?: string };
w.__glint = report;
w.__glintDone = false;

const out = document.getElementById('out') as HTMLDivElement;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
};
const pre = (parent: HTMLElement, v: unknown): void => {
  el('pre', parent, typeof v === 'string' ? v : JSON.stringify(v, null, 2));
};
const ms = (t0: number): number => Math.round(performance.now() - t0);

function check(name: string, ok: boolean, detail?: unknown): void {
  (report.checks as Json[]).push({ name, ok, detail });
  const line = el('div', out);
  line.className = ok ? 'ok' : 'bad';
  line.textContent = `${ok ? '✔' : '✘'} ${name}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`;
}

async function fetchFile(url: string): Promise<File> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  const b = await r.blob();
  return new File([b], url.split('/').pop() || 'file', { type: b.type });
}

const strip = (zs: ZoomSegment[]): unknown[] => zs.map(({ id: _id, ...rest }) => rest);

/** Activity through the canvas fallback of FrameReader (normally only used for exotic pixel formats). */
async function canvasPathActivity(blob: Blob, sampleFps: number): Promise<ActivitySample[]> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const track = (await input.getPrimaryVideoTrack())!;
    const dw = await track.getDisplayWidth();
    const dh = await track.getDisplayHeight();
    const end = await track.computeDuration();
    const size = analysisSize(160, dw, dh, toCropRectangle(null, dw, dh));
    const reader = new FrameReader(size, null, undefined, true);
    const times = Array.from({ length: Math.ceil(end * sampleFps - 1e-9) }, (_, i) => i / sampleFps);
    const frames: GrayFrame[] = [];
    let i = 0;
    for await (const s of new VideoSampleSink(track).samplesAtTimestamps(times)) {
      const data = new Uint8Array(size.w * size.h);
      if (s && (await reader.read(s, data))) frames.push({ t: times[i], w: size.w, h: size.h, data });
      s?.close();
      i++;
    }
    if (reader.stats.copy !== 0) throw new Error('canvas-only reader used the copy path');
    return computeActivity(frames);
  } finally {
    input.dispose();
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const KIND_COLOR: Record<ActivityKind, string> = { focused: '#4f8cff', global: '#ff6b6b', scattered: '#c9a227', idle: '#2a3040' };

function drawActivity(parent: HTMLElement, samples: ActivitySample[], zooms: ZoomSegment[], duration: number): void {
  const c = el('canvas', parent);
  c.width = 1000;
  c.height = 170;
  const ctx = c.getContext('2d')!;
  const kinds = classifyActivity(samples);
  const x = (t: number): number => (t / duration) * c.width;
  // log scale: 1e-5 .. 1
  const y = (v: number): number => c.height - 20 - (Math.max(0, Math.log10(Math.max(v, 1e-5)) + 5) / 5) * (c.height - 30);
  for (const z of zooms) {
    ctx.fillStyle = 'rgba(95,211,141,.18)';
    ctx.fillRect(x(z.start), 0, x(z.end) - x(z.start), c.height - 20);
    ctx.strokeStyle = '#5fd38d';
    ctx.strokeRect(x(z.start) + 0.5, 0.5, x(z.end) - x(z.start) - 1, c.height - 21);
    ctx.fillStyle = '#5fd38d';
    ctx.fillText(`${z.scale}x ${z.mode} (${z.focus.x.toFixed(2)},${z.focus.y.toFixed(2)})`, x(z.start) + 4, 12);
  }
  const bw = Math.max(2, c.width / samples.length - 1);
  samples.forEach((s, i) => {
    ctx.fillStyle = KIND_COLOR[kinds[i]];
    const top = y(s.changed);
    ctx.fillRect(x(s.t) - bw / 2, top, bw, c.height - 20 - top);
  });
  ctx.fillStyle = '#8a93a6';
  for (let t = 0; t <= duration; t += duration > 60 ? 10 : 1) ctx.fillText(`${t}s`, x(t) + 2, c.height - 6);
}

function drawWaveform(parent: HTMLElement, peaks: Float32Array): void {
  const c = el('canvas', parent);
  c.width = 1000;
  c.height = 60;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7c8cff';
  const bw = c.width / peaks.length;
  peaks.forEach((p, i) => {
    const h = Math.max(1, p * (c.height - 4));
    ctx.fillRect(i * bw, (c.height - h) / 2, Math.max(1, bw - 0.5), h);
  });
}

/** Frames at each segment's middle with the zoom viewport drawn on top. */
async function drawSegmentViews(parent: HTMLElement, blob: Blob, zooms: ZoomSegment[]): Promise<void> {
  if (zooms.length === 0) return;
  const frames = await extractFilmstrip(blob, zooms.map((z) => (z.start + z.end) / 2), 200);
  const row = el('div', parent);
  row.className = 'row';
  zooms.forEach((z, i) => {
    const bmp = frames[i];
    const c = el('canvas', row);
    c.width = bmp.width;
    c.height = bmp.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const vw = c.width / z.scale;
    const vh = c.height / z.scale;
    const cx = Math.min(Math.max(z.focus.x * c.width, vw / 2), c.width - vw / 2);
    const cy = Math.min(Math.max(z.focus.y * c.height, vh / 2), c.height - vh / 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#5fd38d';
    ctx.strokeRect(cx - vw / 2, cy - vh / 2, vw, vh);
    ctx.fillStyle = '#ff3d71';
    ctx.beginPath();
    ctx.arc(z.focus.x * c.width, z.focus.y * c.height, 4, 0, Math.PI * 2);
    ctx.fill();
    if (z.track) {
      ctx.strokeStyle = '#ffd166';
      ctx.beginPath();
      z.track.forEach((k, j) => (j ? ctx.lineTo(k.x * c.width, k.y * c.height) : ctx.moveTo(k.x * c.width, k.y * c.height)));
      ctx.stroke();
    }
    bmp.close();
  });
}

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

async function analyzeVideoFile(url: string): Promise<void> {
  const section = el('section', out);
  el('h2', section, url);
  const r: Json = {};
  (report.files as Json)[url] = r;
  const file = await fetchFile(url);
  r.size = file.size;
  r.isVideoBlob = isVideoBlob(file);

  let t = performance.now();
  const info = await probeMedia(file);
  r.probe = { ...info, ms: ms(t) };
  el('h3', section, 'probeMedia');
  pre(section, r.probe);

  t = performance.now();
  const prepared = await prepareRecording(file, () => undefined);
  r.prepare = { ms: ms(t), remuxed: prepared !== file, type: prepared.type, size: prepared.size, probe: await probeMedia(prepared) };
  el('h3', section, 'prepareRecording');
  pre(section, r.prepare);

  // Worker path (the production path).
  el('h3', section, 'auto-zoom (worker)');
  const progress: number[] = [];
  t = performance.now();
  const samples = await analyzeActivity(file, { onProgress: (p) => progress.push(Math.round(p * 1000) / 1000) });
  const workerMs = ms(t);
  const zooms = detectZooms(samples, info.duration);
  r.analysis = { ms: workerMs, info: lastAnalysisInfo(), samples: samples.length, progressCalls: progress.length, progressFirst: progress[0], progressLast: progress[progress.length - 1] };
  r.zooms = zooms;
  pre(section, { ...r.analysis as Json, zooms: strip(zooms) });
  drawActivity(section, samples, zooms, info.duration);
  await drawSegmentViews(section, file, zooms);

  // End-to-end API must agree with analyzeActivity + detectZooms.
  const e2e = await autoZoom(file, info.duration);
  r.autoZoomMatches = JSON.stringify(strip(e2e)) === JSON.stringify(strip(zooms));
  check(`${url}: autoZoom() == detectZooms(analyzeActivity())`, r.autoZoomMatches as boolean);

  // Main-thread path must produce the identical series.
  t = performance.now();
  const plan = await planSampling(file, 6);
  const main = await runSampling(file, { plan, from: 0, to: plan.count, width: 160, crop: null });
  r.mainThread = { ms: ms(t), samples: main.samples.length, size: main.size };
  const same = JSON.stringify(main.samples) === JSON.stringify(samples);
  check(`${url}: main-thread samples identical to worker samples`, same, r.mainThread);

  // Chunked decoding (what parallel workers do) must stitch to the same series.
  const half = Math.floor(plan.count / 2);
  const a = await runSampling(file, { plan, from: 0, to: half, width: 160, crop: null });
  const b = await runSampling(file, { plan, from: half, to: plan.count, width: 160, crop: null });
  check(`${url}: chunked sampling stitches to the same series`, JSON.stringify([...a.samples, ...b.samples]) === JSON.stringify(samples));

  // The canvas fallback (exotic pixel formats, rotated videos) must find the same segments.
  const viaCanvas = detectZooms(await canvasPathActivity(file, 6), info.duration);
  r.canvasPathZooms = strip(viaCanvas);
  const agree =
    viaCanvas.length === zooms.length &&
    viaCanvas.every((z, k) => Math.abs(z.start - zooms[k].start) < 0.25 && Math.abs(z.end - zooms[k].end) < 0.25 && Math.hypot(z.focus.x - zooms[k].focus.x, z.focus.y - zooms[k].focus.y) < 0.03 && Math.abs(z.scale - zooms[k].scale) < 0.2);
  check(`${url}: canvas fallback path finds the same segments`, agree, r.canvasPathZooms);

  // Crop: analyzing only the right half expresses the top-right focus in crop space
  // (full-frame x ≈ 0.8 → crop x ≈ 0.6). The bottom-left box only peeks over the crop's left edge.
  const cropped = await autoZoom(file, info.duration, { crop: { x: 0.5, y: 0, w: 0.5, h: 1 } });
  r.croppedZooms = strip(cropped);
  const top = cropped.find((z) => z.start < 2);
  check(`${url}: crop to right half → top-right focus in crop space`, !!top && top.focus.x > 0.5 && top.focus.x < 0.7 && Math.abs(top.focus.y - 0.31) < 0.05, r.croppedZooms);

  // Abort.
  const ac = new AbortController();
  t = performance.now();
  const pending = autoZoom(file, info.duration, { signal: ac.signal });
  setTimeout(() => ac.abort(), 40);
  try {
    await pending;
    check(`${url}: abort rejects`, false, 'resolved');
  } catch (e) {
    check(`${url}: abort rejects with AbortError`, (e as Error).name === 'AbortError', `${(e as Error).name} after ${ms(t)} ms`);
  }

  // Waveform / thumbnail / filmstrip.
  t = performance.now();
  const peaks = await extractWaveform(file, 500);
  r.waveform = peaks ? { length: peaks.length, max: Math.max(...peaks), mean: peaks.reduce((s, v) => s + v, 0) / peaks.length, ms: ms(t) } : null;
  el('h3', section, 'waveform');
  pre(section, r.waveform);
  if (peaks) drawWaveform(section, peaks);

  t = performance.now();
  const thumb = await makeThumbnail(file, 'video');
  r.thumbnail = { prefix: thumb.slice(0, 23), length: thumb.length, ms: ms(t) };
  el('h3', section, 'thumbnail + filmstrip');
  const row = el('div', section);
  row.className = 'row';
  const img = el('img', row);
  img.src = thumb;
  await img.decode();
  r.thumbnail = { ...(r.thumbnail as Json), width: img.naturalWidth, height: img.naturalHeight };

  t = performance.now();
  const times = Array.from({ length: 10 }, (_, i) => (i + 0.5) * (info.duration / 10)).reverse();
  const film = await extractFilmstrip(file, times, 54);
  r.filmstrip = { count: film.length, sizes: [...new Set(film.map((f) => `${f.width}x${f.height}`))], ms: ms(t) };
  const strip_ = el('div', section);
  strip_.className = 'film';
  for (const f of film.slice().reverse()) {
    const c = el('canvas', strip_);
    c.width = f.width;
    c.height = f.height;
    c.getContext('2d')!.drawImage(f, 0, 0);
    f.close();
  }
  pre(section, { thumbnail: r.thumbnail, filmstrip: r.filmstrip });
}

async function imageFile(url: string): Promise<void> {
  const section = el('section', out);
  el('h2', section, url);
  const file = await fetchFile(url);
  const info = await probeMedia(file);
  const thumb = await makeThumbnail(file, 'image', undefined, 320);
  const img = el('img', section);
  img.src = thumb;
  await img.decode();
  const r = { isImageBlob: isImageBlob(file), probe: info, thumb: { width: img.naturalWidth, height: img.naturalHeight } };
  (report.files as Json)[url] = r;
  pre(section, r);
  // Same bytes without type/name must be sniffed.
  const anon = new Blob([await file.arrayBuffer()]);
  const sniffed = await probeMedia(anon);
  check('untyped PNG blob is sniffed as an image', sniffed.kind === 'image' && sniffed.width === info.width, sniffed);
}

async function expectCode(name: string, blob: Blob, code: string): Promise<void> {
  try {
    const info = await probeMedia(blob);
    check(name, false, { unexpected: info });
  } catch (e) {
    const got = e instanceof MediaFileError ? e.code : (e as Error).name;
    check(name, got === code, `${got}: ${(e as Error).message}`);
  }
}

/** Audio-only WebM made from the fixture (video discarded) → "no-video", but a waveform. */
async function audioOnly(): Promise<Blob> {
  const src = await fetchFile('/tests/fixtures/generated/screen.webm');
  const input = new Input({ source: new BlobSource(src), formats: ALL_FORMATS });
  const target = new BufferTarget();
  const output = new Output({ format: new WebMOutputFormat(), target });
  const conv = await Conversion.init({ input, output, video: { discard: true }, showWarnings: false });
  await conv.execute();
  input.dispose();
  return new Blob([target.buffer!], { type: 'audio/webm' });
}

/** A real MediaRecorder recording (no duration, no cues) of an animated canvas + a tone. */
async function mediaRecorderClip(seconds: number): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 360;
  const ctx = c.getContext('2d')!;
  const stream = c.captureStream(30);
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const dest = ac.createMediaStreamDestination();
  osc.connect(dest);
  osc.start();
  for (const tr of dest.stream.getAudioTracks()) stream.addTrack(tr);
  const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m))!;
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const start = performance.now();
  let raf = 0;
  const draw = (): void => {
    const t = (performance.now() - start) / 1000;
    ctx.fillStyle = '#f4f5f7';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#1f6feb';
    ctx.fillRect(420 + 80 * Math.sin(t * 3), 60 + 40 * Math.cos(t * 2), 40, 28);
    raf = requestAnimationFrame(draw);
  };
  draw();
  rec.start(250);
  await new Promise((res) => setTimeout(res, seconds * 1000));
  await new Promise<void>((res) => {
    rec.onstop = () => res();
    rec.stop();
  });
  cancelAnimationFrame(raf);
  osc.stop();
  await ac.close();
  return new Blob(chunks, { type: mime });
}

function videoElementDuration(blob: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'metadata';
    v.onloadedmetadata = () => resolve(v.duration);
    v.onerror = () => reject(new Error('video element failed to load'));
    v.src = URL.createObjectURL(blob);
  });
}

async function edgeCases(): Promise<void> {
  const section = el('section', out);
  el('h2', section, 'edge cases');
  await expectCode('random bytes → unsupported', new Blob([crypto.getRandomValues(new Uint8Array(4096))]), 'unsupported');
  await expectCode('empty blob → empty', new Blob([]), 'empty');
  await expectCode('JSON file → unsupported', new File(['{"a":1}'], 'project.json', { type: 'application/json' }), 'unsupported');
  await expectCode('broken PNG → image', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], 'x.png', { type: 'image/png' }), 'image');
  const audio = await audioOnly();
  await expectCode('audio-only WebM → no-video', audio, 'no-video');
  const peaks = await extractWaveform(audio, 100);
  check('waveform of audio-only file', !!peaks && peaks.length === 100 && Math.max(...peaks) === 1);
  const silentVideo = await fetchFile('/tests/fixtures/generated/webcam.webm');
  check('waveform of a video without audio → null', (await extractWaveform(silentVideo, 100)) === null);
  check('isImageBlob/isVideoBlob by name', isImageBlob(new File([], 'a.JPG')) && isVideoBlob(new File([], 'b.mov')) && !isVideoBlob(new File([], 'c.png')) && !isImageBlob(new File([], 'd.webm')));
  check('filmstrip with no times → []', (await extractFilmstrip(silentVideo, [], 40)).length === 0);
  const ac = new AbortController();
  ac.abort();
  try {
    await extractWaveform(audio, 10, ac.signal);
    check('pre-aborted waveform rejects', false);
  } catch (e) {
    check('pre-aborted waveform rejects with AbortError', (e as Error).name === 'AbortError');
  }

  // MediaRecorder output: no duration for <video>, fixed by prepareRecording.
  const rec = await mediaRecorderClip(2.5);
  const before = await videoElementDuration(rec);
  const t = performance.now();
  const fixed = await prepareRecording(rec);
  const after = await videoElementDuration(fixed);
  const probe = await probeMedia(fixed);
  const r = { recordedType: rec.type, recordedSize: rec.size, videoDurationBefore: String(before), remuxMs: ms(t), fixedType: fixed.type, videoDurationAfter: after, probe };
  (report as Json).mediaRecorder = r;
  pre(section, r);
  check('prepareRecording gives MediaRecorder output a real duration', fixed !== rec && Number.isFinite(after) && after > 2 && after < 3.5, { before: String(before), after });

  // Auto-zoom works on the raw MediaRecorder file (no duration/cues) and on the remuxed one alike.
  // The recorded box wanders around x ≈ 0.69, y ≈ 0.21 of the 640×360 canvas.
  const rawZooms = await autoZoom(rec, probe.duration, { minDuration: 0.5 });
  const fixedZooms = await autoZoom(fixed, probe.duration, { minDuration: 0.5 });
  r.rawZooms = strip(rawZooms);
  r.fixedZooms = strip(fixedZooms);
  const near = (zs: ZoomSegment[]): boolean => zs.length >= 1 && Math.abs(zs[0].focus.x - 0.69) < 0.1 && Math.abs(zs[0].focus.y - 0.21) < 0.1;
  check('auto-zoom on raw and remuxed MediaRecorder output', near(rawZooms) && near(fixedZooms), { raw: r.rawZooms, fixed: r.fixedZooms });
}

/** ?perf=1&files=...: only the worker analysis, with 1 worker and with automatic parallelism. */
async function perf(url: string, cores: number[]): Promise<void> {
  const section = el('section', out);
  el('h2', section, `perf: ${url}`);
  let t0 = performance.now();
  const file = await fetchFile(url);
  console.log(`[perf] fetched ${file.size} bytes in ${ms(t0)} ms`);
  t0 = performance.now();
  const info = await probeMedia(file);
  console.log(`[perf] probed in ${ms(t0)} ms`, JSON.stringify(info));
  const runs: Json[] = [];
  let reference = '';
  for (const maxWorkers of cores) {
    const t = performance.now();
    let lastLog = -1;
    const samples = await analyzeActivity(file, {
      maxWorkers,
      onProgress: (p) => {
        const step = Math.floor(p * 10);
        if (step !== lastLog) {
          lastLog = step;
          console.log(`[perf] workers<=${maxWorkers} ${Math.round(p * 100)}% at ${ms(t)} ms`);
        }
      },
    });
    const elapsed = ms(t);
    const zooms = detectZooms(samples, info.duration);
    const key = JSON.stringify(samples);
    if (!reference) reference = key;
    runs.push({ maxWorkers, ms: elapsed, info: lastAnalysisInfo(), zooms: zooms.length, sameAsFirst: key === reference, realtime: Math.round((info.duration / (elapsed / 1000)) * 10) / 10 });
    if (maxWorkers === cores[cores.length - 1]) drawActivity(section, samples, zooms, info.duration);
  }
  (report.files as Json)[url] = { probe: info, runs };
  pre(section, runs);
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  if (params.has('perf')) {
    const cores = (params.get('perf') || '1,4').split(',').map(Number);
    for (const f of params.get('files')?.split(',') ?? []) await perf(f, cores);
    return;
  }
  const files = params.get('files')?.split(',').filter(Boolean) ?? ['/tests/fixtures/generated/screen.webm', '/tests/fixtures/generated/screen.mp4'];
  for (const f of files) await analyzeVideoFile(f);
  if (!params.has('files')) {
    await imageFile('/tests/fixtures/generated/screenshot.png');
    await edgeCases();
  }
}

main()
  .catch((e) => {
    console.error(e);
    w.__glintError = e instanceof Error ? `${e.name}: ${e.message}\n${e.stack}` : String(e);
    pre(out, w.__glintError);
  })
  .finally(() => {
    w.__glintDone = true;
  });
