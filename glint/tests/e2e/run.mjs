#!/usr/bin/env node
/**
 * Glint — end-to-end suite (headless Chromium, fake camera/mic/screen, the real production build).
 *
 * HOW TO RUN
 *   1. Generate the media fixtures once (needs ffmpeg):   bash tests/fixtures/make-fixtures.sh
 *   2. Make Playwright resolvable, then run the suite:
 *        - this dev container:  NODE_PATH=/opt/node-tools/node_modules npm run e2e
 *        - elsewhere:           npm i -D playwright && npx playwright install chromium && npm run e2e
 *   ffmpeg/ffprobe must be on PATH (exported files are validated with them).
 *
 * WHAT IT DOES
 *   Builds the app (`npx vite build`, into a scratch dir so it never clobbers ./dist), serves it with
 *   `npx vite preview --port 5240 --strictPort`, runs independent scenarios (fresh browser context =
 *   empty IndexedDB each), prints PASS/FAIL per scenario and exits non-zero if anything failed.
 *   The preview server is always killed at the end.
 *
 * OPTIONS (env)
 *   E2E_PORT=5240        preview port
 *   E2E_ONLY=3,5         run only these scenario numbers
 *   E2E_SKIP_BUILD=1     reuse the last build in $E2E_OUT/dist
 *   E2E_OUT=/tmp/glint-<port>   scratch dir (build output, downloads, failure screenshots)
 *   E2E_HEADED=1         show the browser
 *
 * Store access in a production build: the editor store lives in its own chunk (`editorStore-*.js`) that
 * the app also loads by dynamic import, so importing the same URL in the page yields the SAME module
 * instance (`useEditor`). Project creation goes through the real UI (file picker, paste, recorder).
 */
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const FIXTURES = path.join(ROOT, 'tests/fixtures/generated');
const PORT = Number(process.env.E2E_PORT || 5240);
const BASE = `http://127.0.0.1:${PORT}/`;
const OUT = process.env.E2E_OUT || path.join(os.tmpdir(), `glint-${PORT}`);
const DIST = path.join(OUT, 'dist');
const ONLY = (process.env.E2E_ONLY || '').split(',').map((s) => Number(s.trim())).filter(Boolean);
const T0 = Date.now();

// ---------------------------------------------------------------------------------------------
// Playwright (NODE_PATH works through require(), not through ESM import)
// ---------------------------------------------------------------------------------------------
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const tries = ['playwright', '@playwright/test', 'playwright-core', '/opt/node-tools/node_modules/playwright'];
  for (const id of tries) {
    try {
      const pw = require(id);
      if (pw?.chromium) return pw;
    } catch {
      /* next */
    }
  }
  console.error('Playwright not found. Run with NODE_PATH=<dir containing playwright> or `npm i -D playwright`.');
  process.exit(2);
}
const { chromium } = loadPlaywright();

// ---------------------------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const log = (...a) => console.log(`  [${secs(Date.now() - T0)}]`, ...a);

class AssertionError extends Error {}
function assert(cond, msg) {
  if (!cond) throw new AssertionError(msg);
}
function near(a, b, tol, what) {
  assert(Number.isFinite(a) && Math.abs(a - b) <= tol, `${what}: expected ${b} ±${tol}, got ${a}`);
}

function which(bin) {
  try {
    execFileSync(bin, ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function ffprobe(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file], { encoding: 'utf8' });
  return JSON.parse(out);
}

/** Decode every frame; throws (with ffmpeg's message) if the file is corrupt. Returns decoded frame count. */
function ffdecode(file, stream = 'v:0') {
  const out = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', stream, '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
  });
  return Number(out.trim().split(/\s+/)[0]);
}

/** Mean luma (0..255) of the frame at `t` seconds, measured on a 64x36 grayscale downscale. */
function frameLuma(file, t) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=64:36,format=gray', '-f', 'rawvideo', '-'], {
    maxBuffer: 1 << 20,
  });
  assert(buf.length >= 64 * 36, `could not decode a frame at ${t}s of ${path.basename(file)}`);
  let sum = 0;
  for (const b of buf) sum += b;
  return sum / buf.length;
}

function pngSize(buf) {
  assert(buf.length > 24 && buf.toString('latin1', 1, 4) === 'PNG', 'not a PNG file');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

// ---------------------------------------------------------------------------------------------
// Build + preview server
// ---------------------------------------------------------------------------------------------
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    let buf = '';
    p.stdout.on('data', (d) => (buf += d));
    p.stderr.on('data', (d) => (buf += d));
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve(buf) : reject(new Error(`${cmd} ${args.join(' ')} failed (${code}):\n${buf.slice(-3000)}`))));
  });
}

async function build() {
  if (process.env.E2E_SKIP_BUILD && fs.existsSync(path.join(DIST, 'index.html'))) {
    log('build: skipped (E2E_SKIP_BUILD)');
    return;
  }
  const t = Date.now();
  await run('npx', ['vite', 'build', '--outDir', DIST, '--emptyOutDir', '--logLevel', 'warn']);
  log(`build: ok in ${secs(Date.now() - t)} → ${DIST}`);
}

let server = null;
async function startServer() {
  server = spawn('npx', ['vite', 'preview', '--outDir', DIST, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // own process group → we can kill npx AND vite
  });
  let out = '';
  server.stdout.on('data', (d) => (out += d));
  server.stderr.on('data', (d) => (out += d));
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`vite preview exited:\n${out}`);
    try {
      const r = await fetch(BASE);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error(`vite preview did not start on ${BASE}:\n${out}`);
}
function stopServer() {
  if (!server || server.exitCode !== null) return;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    try {
      server.kill('SIGTERM');
    } catch {
      /* gone */
    }
  }
}
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopServer();
    process.exit(130);
  });
}
process.on('exit', stopServer);

/** The chunk that exports the editor store namespace ({ useEditor, ... }). */
function findChunk(re, marker) {
  const dir = path.join(DIST, 'assets');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'));
  const byName = files.find((f) => re.test(f));
  if (byName) return `/assets/${byName}`;
  const byContent = files.find((f) => fs.readFileSync(path.join(dir, f), 'utf8').includes(marker));
  return byContent ? `/assets/${byContent}` : null;
}

// ---------------------------------------------------------------------------------------------
// Browser
// ---------------------------------------------------------------------------------------------
let browser = null;
let EDITOR_CHUNK = null;

async function launch() {
  browser = await chromium.launch({
    headless: !process.env.E2E_HEADED,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--auto-select-desktop-capture-source=Entire screen',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
}

/** Benign console noise that is not an app error. */
const IGNORED_CONSOLE = [/Download the React DevTools/i];

/**
 * Fresh context + page with console/page-error capture.
 * `errors` collects console.error + uncaught exceptions; scenarios assert it stays empty.
 */
async function openPage({ locale = 'en-US', viewport = { width: 1440, height: 900 } } = {}) {
  const context = await browser.newContext({ locale, viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (IGNORED_CONSOLE.some((re) => re.test(text))) return;
    errors.push(`console.error: ${text}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.setDefaultTimeout(20_000);
  return { context, page, errors };
}

async function gotoHome(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.locator('#home-hero-title').waitFor({ state: 'visible' });
}

/** Installs window.__ed (the app's own zustand editor store). Call again after a reload. */
async function attachStore(page) {
  assert(EDITOR_CHUNK, 'editor store chunk not found in the build');
  const ok = await page.evaluate(async (url) => {
    const m = await import(url);
    for (const v of Object.values(m)) {
      if (v && typeof v === 'object' && v.useEditor?.getState) window.__ed = v.useEditor;
      else if (typeof v === 'function' && typeof v.getState === 'function' && typeof v.getState().mutate === 'function') window.__ed = v;
    }
    return !!window.__ed;
  }, EDITOR_CHUNK);
  assert(ok, `could not find useEditor in ${EDITOR_CHUNK}`);
}

/** Snapshot of the relevant editor state (plain JSON). */
function edState(page) {
  return page.evaluate(() => {
    const s = window.__ed.getState();
    const p = s.project;
    return {
      status: s.status,
      error: s.error,
      kind: p?.kind,
      id: p?.id,
      name: p?.name,
      duration: s.duration,
      playhead: s.playhead,
      clips: p?.clips ?? [],
      zooms: p?.zooms ?? [],
      overlays: p?.overlays ?? [],
      settings: p?.settings,
      hasWebcam: !!p?.webcam,
      autoZoom: s.autoZoom,
      autoZoomDone: p?.autoZoomDone,
      canUndo: s.canUndo,
      canRedo: s.canRedo,
      saveStatus: s.saveStatus,
    };
  });
}

/** Waits for #/edit/<id>, the editor store being ready and (video) auto-zoom having finished. */
async function waitEditorReady(page, { autoZoom = true, timeout = 60_000 } = {}) {
  await page.waitForURL(/#\/edit\/[^/]+/, { timeout });
  await attachStore(page);
  await page.waitForFunction(() => ['ready', 'error'].includes(window.__ed.getState().status), null, { timeout });
  let st = await edState(page);
  assert(st.status === 'ready', `editor failed to open: ${st.error}`);
  await page.locator('.ed-root').waitFor({ state: 'visible' });
  if (autoZoom && st.kind === 'video') {
    await page.waitForFunction(
      () => {
        const s = window.__ed.getState();
        return s.project?.autoZoomDone === true && s.autoZoom.status !== 'running';
      },
      null,
      { timeout },
    );
    st = await edState(page);
    assert(st.autoZoom.status !== 'error', 'auto-zoom analysis failed');
  }
  return st;
}

/** Imports a fixture through the real (hidden) file picker on the home screen. */
async function importViaPicker(page, fixture) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.home-hero__ctas button').nth(1).click()]);
  await chooser.setFiles(path.join(FIXTURES, fixture));
}

/** Raw IndexedDB read (independent of the app's code). */
function idb(page, what, id) {
  return page.evaluate(
    ({ what, id }) =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open('glint');
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction([what], 'readonly');
          const st = tx.objectStore(what);
          const q = id ? st.get(id) : what === 'media' ? st.getAllKeys() : st.getAll();
          q.onsuccess = () => {
            db.close();
            resolve(q.result ?? null);
          };
          q.onerror = () => reject(q.error);
        };
      }),
    { what, id },
  );
}

/** Polls the stored project record until `pred(record)` holds (autosave is debounced). */
async function waitStored(page, id, pred, what, timeout = 8000) {
  const deadline = Date.now() + timeout;
  let rec = null;
  while (Date.now() < deadline) {
    rec = await idb(page, 'projects', id);
    if (rec && pred(rec)) return rec;
    await sleep(150);
  }
  throw new AssertionError(`stored project never satisfied: ${what}`);
}

/** Output duration implied by clips (sum of source length / speed). */
const clipsDuration = (clips) => clips.reduce((a, c) => a + (c.sourceEnd - c.sourceStart) / c.speed, 0);

/** Press a key with focus on the editor body (not on an input). */
async function key(page, k) {
  await page.keyboard.press(k);
}

async function blurAll(page) {
  await page.evaluate(() => {
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  });
}

/** Clicks the button (resolved by accessible name) that starts a download, returns the saved path. */
async function download(page, clickTarget, name, timeout = 120_000) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout }), clickTarget.click()]);
  const file = path.join(OUT, 'downloads', `${Date.now()}-${name}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await dl.saveAs(file);
  return { file, suggested: dl.suggestedFilename() };
}

function noErrors(errors, where) {
  assert(errors.length === 0, `console/page errors on ${where}:\n    ${errors.slice(0, 8).join('\n    ')}`);
}

// ---------------------------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------------------------
const scenarios = [];
const scenario = (n, name, fn, opts) => scenarios.push({ n, name, fn, opts });

scenario(1, 'Landing renders, hero demo animates, no console errors, RU switch', async ({ page, errors }) => {
  await gotoHome(page);
  const title = (await page.locator('#home-hero-title').innerText()).trim();
  assert(title.length > 3, 'hero title is empty');
  const canvas = page.locator('canvas.home-demo__canvas');
  await canvas.waitFor({ state: 'visible' });
  await canvas.scrollIntoViewIfNeeded();
  const a = await canvas.screenshot();
  await sleep(1000);
  const b = await canvas.screenshot();
  assert(!a.equals(b), 'hero demo canvas did not change over 1s (animation stalled)');
  log('hero demo animates');

  // Locale switch → RU, persists across reload, back to EN.
  await page.getByRole('radiogroup', { name: /language|язык/i }).first().getByRole('radio', { name: /RU|Русский/ }).click();
  await page.waitForFunction(() => document.documentElement.lang === 'ru');
  const ruTitle = (await page.locator('#home-hero-title').innerText()).trim();
  assert(ruTitle !== title && /[а-яё]/i.test(ruTitle), `hero title not translated after RU switch: "${ruTitle}"`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#home-hero-title').waitFor();
  assert((await page.locator('#home-hero-title').innerText()).trim() === ruTitle, 'RU locale not persisted across reload');
  await page.getByRole('radiogroup', { name: /language|язык/i }).first().getByRole('radio', { name: /EN|English/ }).click();
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  assert((await page.locator('#home-hero-title').innerText()).trim() === title, 'switching back to EN did not restore the title');
  // Scroll through every section (lazy/observer-driven content) and back.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 700) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 40));
    }
    window.scrollTo(0, 0);
  });
  await sleep(300);
  noErrors(errors, 'landing');
});

scenario(2, 'Record screen + camera + mic (fake devices) → editor opens, auto-zoom finishes', async ({ page, errors }) => {
  await page.goto(`${BASE}#/record`, { waitUntil: 'domcontentloaded' });
  const start = page.locator('.rec-start__btn');
  await start.waitFor({ state: 'visible' });
  for (const name of ['Camera', 'Microphone']) {
    const sw = page.getByRole('switch', { name, exact: true });
    if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
    await page.waitForFunction((el) => el.getAttribute('aria-checked') === 'true', await sw.elementHandle());
  }
  await page.getByRole('radiogroup', { name: 'Countdown' }).getByRole('radio', { name: 'Off' }).click();
  await start.click();
  const timer = page.getByRole('timer').first();
  await timer.waitFor({ state: 'visible', timeout: 15_000 });
  log('recording…');
  // Record ~2.5s of wall-clock time as shown by the HUD timer.
  await page.waitForFunction(
    () => {
      // The HUD timer is always HH:MM:SS ("00:00:03").
      const m = document.querySelector('[role="timer"]')?.textContent?.match(/(\d+):(\d{2}):(\d{2})/);
      return !!m && Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) >= 2;
    },
    null,
    { timeout: 15_000 },
  );
  await sleep(500);
  await page.getByRole('button', { name: /Stop & edit/ }).first().click();
  const st = await waitEditorReady(page, { timeout: 90_000 });
  log(`recorded project: ${st.duration.toFixed(2)}s, webcam=${st.hasWebcam}, ${st.zooms.length} auto-zooms`);
  assert(st.kind === 'video', 'recording did not create a video project');
  assert(st.duration >= 2 && st.duration < 10, `recorded duration looks wrong: ${st.duration}`);
  assert(st.hasWebcam, 'camera was on but the project has no webcam track');
  const rec = await waitStored(page, st.id, (r) => r.autoZoomDone === true, 'autoZoomDone persisted after analysis');
  assert(rec.screen.width > 0 && rec.screen.height > 0 && rec.screen.duration > 0, 'recorded project not persisted with screen media');
  assert(rec.screen.hasAudio, 'microphone was on but the screen recording has no audio');
  assert(rec.webcam && rec.webcam.width > 0, 'webcam media not persisted');
  const media = await idb(page, 'media');
  assert(media.includes(rec.screen.id) && media.includes(rec.webcam.id), 'recorded blobs missing from the media store');
  await page.locator('.ed-root canvas').first().waitFor({ state: 'visible' });

  // The recording (screen + webcam bubble + mic) exports as WebM and decodes end to end.
  await blurAll(page);
  await key(page, 'e');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ state: 'visible' });
  await dialog.getByRole('radiogroup', { name: 'Format' }).getByRole('radio', { name: /WebM/ }).click();
  await dialog.getByRole('button', { name: /^Export WebM$/ }).click();
  const dlBtn = dialog.getByRole('button', { name: /^Download$/ });
  await dlBtn.waitFor({ state: 'visible', timeout: 120_000 });
  const webm = await download(page, dlBtn, 'recording.webm');
  const info = ffprobe(webm.file);
  assert(info.streams.some((x) => x.codec_type === 'video'), 'WebM export has no video');
  assert(info.streams.some((x) => x.codec_type === 'audio'), 'WebM export of a recording with mic has no audio');
  const frames = ffdecode(webm.file);
  assert(frames >= Math.floor(st.duration * 20), `WebM export decodes to only ${frames} frames`);
  log(`WebM export ok: ${frames} frames, ${Number(info.format.duration).toFixed(2)}s`);
  noErrors(errors, 'recorder/editor');
});

/** Seeks with the keyboard: Home, then Shift+→ (1s steps). Waits until the playhead lands. */
async function seekKeys(page, seconds) {
  await blurAll(page);
  await key(page, 'Home');
  for (let i = 0; i < seconds; i++) await key(page, 'Shift+ArrowRight');
  await page.waitForFunction((t) => Math.abs(window.__ed.getState().playhead - t) < 0.05, seconds, { timeout: 5000 });
}

scenario(3, 'Import WebM → split/speed/zoom/text → export MP4 720p + GIF', async ({ page, errors }) => {
  await gotoHome(page);
  await importViaPicker(page, 'screen.webm');
  let st = await waitEditorReady(page);
  log(`editor ready: duration ${st.duration.toFixed(2)}s, ${st.zooms.length} auto-zooms`);
  near(st.duration, 10, 0.15, 'imported duration');
  assert(st.zooms.some((z) => z.auto), 'auto-zoom found no zoom segments in a recording with obvious activity');
  const zooms0 = st.zooms.length;

  // Manual zoom (Z) in the largest gap between the auto-zooms (Z on an existing zoom only selects it).
  const gaps = [];
  let from = 0;
  for (const z of [...st.zooms].sort((x, y) => x.start - y.start)) {
    gaps.push([from, z.start]);
    from = Math.max(from, z.end);
  }
  gaps.push([from, st.duration]);
  const [g0, g1] = gaps.sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0];
  assert(g1 - g0 > 0.6, `no room for a manual zoom between auto-zooms: ${JSON.stringify(st.zooms.map((z) => [z.start, z.end]))}`);
  await page.evaluate((t) => window.__ed.getState().setPlayhead(t), g0 + 0.1);
  await blurAll(page);
  await key(page, 'z');
  await page.waitForFunction((n) => window.__ed.getState().project.zooms.length === n + 1, zooms0);
  await page.evaluate(() => window.__ed.getState().select(null));

  // Split at 3s with the S shortcut.
  await seekKeys(page, 3);
  await key(page, 's');
  await page.waitForFunction(() => window.__ed.getState().project.clips.length === 2);
  st = await edState(page);
  near(st.clips[0].sourceEnd, 3, 0.05, 'split point');

  // Second clip at 2× through the inspector's Speed control.
  await page.evaluate((id) => window.__ed.getState().select({ kind: 'clip', id }), st.clips[1].id);
  await page.getByRole('radiogroup', { name: 'Speed' }).getByRole('radio', { name: /^2\s*×$/ }).click();
  await page.waitForFunction(() => window.__ed.getState().project.clips[1].speed === 2);
  await page.evaluate(() => window.__ed.getState().select(null));

  // Text (T) at 1s output time.
  await seekKeys(page, 1);
  await key(page, 't');
  await page.waitForFunction(() => window.__ed.getState().project.overlays.length === 1);
  await key(page, 'Escape');
  await blurAll(page);

  st = await edState(page);
  const expected = clipsDuration(st.clips);
  near(expected, 3 + 7 / 2, 0.05, 'edited duration from clips');
  near(st.duration, expected, 0.01, 'store duration');
  log(`edits done: ${st.clips.length} clips, ${st.zooms.length} zooms, ${st.overlays.length} text; output ${expected.toFixed(2)}s`);

  // Space plays (playhead advances, crossing the split into the 2× clip), Space pauses.
  await seekKeys(page, 2);
  await key(page, ' ');
  await page.waitForFunction(() => window.__ed.getState().playing && window.__ed.getState().playhead > 3.3, null, { timeout: 10_000 });
  await key(page, ' ');
  await page.waitForFunction(() => !window.__ed.getState().playing);
  const p1 = (await edState(page)).playhead;
  await sleep(300);
  near((await edState(page)).playhead, p1, 0.001, 'playhead after pause');

  // ---- Export MP4 720p ----
  await key(page, 'e');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ state: 'visible' });
  await dialog.getByRole('radiogroup', { name: 'Format' }).getByRole('radio', { name: /MP4/ }).click();
  await dialog.getByRole('radiogroup', { name: 'Resolution' }).getByRole('radio', { name: '720p' }).click();
  const hint = await dialog.locator('.exp-hint').first().innerText();
  const [, hw, hh] = hint.match(/(\d+)\s*×\s*(\d+)/) || [];
  let t = Date.now();
  await dialog.getByRole('button', { name: /^Export MP4$/ }).click();
  const dlBtn = dialog.getByRole('button', { name: /^Download$/ });
  await dlBtn.waitFor({ state: 'visible', timeout: 180_000 });
  log(`MP4 rendered in ${secs(Date.now() - t)}`);
  const mp4 = await download(page, dlBtn, 'edit.mp4');
  assert(/\.mp4$/i.test(mp4.suggested), `MP4 download has a wrong file name: ${mp4.suggested}`);
  const info = ffprobe(mp4.file);
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  assert(v, 'exported MP4 has no video stream');
  assert(a, 'exported MP4 has no audio stream');
  near(Number(info.format.duration), expected, 0.15, 'MP4 duration (ffprobe)');
  assert(Math.min(v.width, v.height) === 720, `MP4 is not 720p: ${v.width}x${v.height}`);
  if (hw) assert(v.width === Number(hw) && v.height === Number(hh), `MP4 size ${v.width}x${v.height} differs from the dialog's ${hw}×${hh}`);
  near(Number(a.duration ?? info.format.duration), expected, 0.2, 'MP4 audio duration');
  const frames = ffdecode(mp4.file);
  assert(frames >= Math.floor(expected * 24), `MP4 decodes to only ${frames} frames`);
  // The cuts/speed really are in the file: the fixture's full-screen dark flash (source 4.9–5.4s) must land
  // at output 3 + (5.15 − 3) / 2 ≈ 4.08s, with light content just before (src 4.0s) and after (src 6.2s).
  const [before, flash, after] = [3.5, 4.08, 4.6].map((t) => frameLuma(mp4.file, t));
  assert(flash < before - 25 && flash < after - 25, `dark flash not at the expected output time (luma before/flash/after = ${before.toFixed(0)}/${flash.toFixed(0)}/${after.toFixed(0)})`);
  log(`MP4 ok: ${v.codec_name} ${v.width}x${v.height} + ${a.codec_name}, ${Number(info.format.duration).toFixed(2)}s, ${frames} frames, flash luma ${flash.toFixed(0)} vs ${before.toFixed(0)}/${after.toFixed(0)}`);

  // ---- Export GIF ----
  await dialog.getByRole('button', { name: /^Export again$/ }).click();
  await dialog.getByRole('radiogroup', { name: 'Format' }).getByRole('radio', { name: /GIF/ }).click();
  t = Date.now();
  await dialog.getByRole('button', { name: /^Export GIF$/ }).click();
  await dlBtn.waitFor({ state: 'visible', timeout: 180_000 });
  log(`GIF rendered in ${secs(Date.now() - t)}`);
  const gif = await download(page, dlBtn, 'edit.gif');
  const head = fs.readFileSync(gif.file).subarray(0, 6).toString('latin1');
  assert(head === 'GIF89a' || head === 'GIF87a', `GIF download is not a GIF (header "${head}")`);
  const gi = ffprobe(gif.file);
  const gv = gi.streams[0];
  assert(gv?.codec_name === 'gif' && gv.width > 0 && gv.height > 0, 'GIF has no decodable image stream');
  const gframes = ffdecode(gif.file);
  assert(gframes > 10, `GIF has only ${gframes} frames`);
  near(Number(gi.format.duration), expected, 0.25, 'GIF duration');
  log(`GIF ok: ${gv.width}x${gv.height}, ${gframes} frames, ${Number(gi.format.duration).toFixed(2)}s`);
  noErrors(errors, 'editor/export');
});

scenario(4, 'Paste a screenshot → image editor → PNG export with the advertised size', async ({ page, errors }) => {
  await gotoHome(page);
  const src = fs.readFileSync(path.join(FIXTURES, 'screenshot.png'));
  const srcSize = pngSize(src);
  // A real ClipboardEvent carrying an image file, dispatched on the document like a Ctrl+V.
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, src.toString('base64'));
  const st = await waitEditorReady(page);
  assert(st.kind === 'image', `pasted image opened as "${st.kind}"`);
  assert(st.clips.length === 0, 'image project has clips');
  await page.locator('.ed-root canvas').first().waitFor({ state: 'visible' });
  // No timeline for images.
  assert((await page.locator('.ed-timeline').count()) === 0, 'image editor shows a video timeline');

  const dialog = page.getByRole('dialog');
  const sizes = {};
  for (const n of [1, 2]) {
    // Downloading a still closes the dialog: open it (E) for each export.
    await blurAll(page);
    await key(page, 'e');
    await dialog.waitFor({ state: 'visible' });
    await dialog.getByRole('radiogroup', { name: 'Format' }).getByRole('radio', { name: 'PNG' }).click();
    await dialog.getByRole('radiogroup', { name: 'Scale' }).getByRole('radio', { name: new RegExp(`^${n}\\s*×$`) }).click();
    await page.waitForTimeout(50);
    const hint = await dialog.locator('.exp-hint').first().innerText();
    const m = hint.match(/(\d+)\s*×\s*(\d+)/);
    assert(m, `no size hint in the image export dialog: "${hint}"`);
    sizes[n] = { w: Number(m[1]), h: Number(m[2]) };
    const png = await download(page, dialog.getByRole('button', { name: /^Download$/ }), `still@${n}x.png`);
    assert(/\.png$/i.test(png.suggested), `PNG download has a wrong name: ${png.suggested}`);
    const buf = fs.readFileSync(png.file);
    const got = pngSize(buf);
    assert(got.w === sizes[n].w && got.h === sizes[n].h, `PNG @${n}x is ${got.w}x${got.h}, dialog promised ${sizes[n].w}×${sizes[n].h}`);
    ffdecode(png.file); // throws if the PNG does not decode
    log(`PNG @${n}x ok: ${got.w}x${got.h} (${(buf.length / 1024).toFixed(0)} KB)`);
    await dialog.waitFor({ state: 'hidden' });
  }
  // Content is ~1:1 with the source pixels at 1×, so the still is at least as large as the screenshot plus padding.
  assert(sizes[1].w >= srcSize.w && sizes[1].h >= srcSize.h * 0.9, `1× still ${sizes[1].w}x${sizes[1].h} is smaller than the ${srcSize.w}x${srcSize.h} source`);
  near(sizes[2].w / sizes[1].w, 2, 0.02, '2× scale width ratio');
  noErrors(errors, 'image editor/export');
});

scenario(5, 'Persistence across reload, undo/redo, delete from library', async ({ page, errors }) => {
  await gotoHome(page);
  await importViaPicker(page, 'screen.mp4');
  let st = await waitEditorReady(page);
  near(st.duration, 10, 0.15, 'imported MP4 duration');
  const id = st.id;
  const zoomIds = st.zooms.map((z) => z.id).sort();

  // 1) Split at 4s (S).
  await seekKeys(page, 4);
  await key(page, 's');
  await page.waitForFunction(() => window.__ed.getState().project.clips.length === 2);

  // 2) Text callout (T) and type into it (the placeholder is selected, typing replaces it).
  await seekKeys(page, 1);
  await key(page, 't');
  await page.waitForFunction(() => window.__ed.getState().project.overlays.length === 1);
  await page.keyboard.type('Hello e2e');
  await key(page, 'Enter'); // commits the inline edit
  await page.waitForFunction(() => window.__ed.getState().project.overlays[0]?.text === 'Hello e2e');
  await blurAll(page);

  // 3) Background preset through the inspector.
  const bgBefore = (await edState(page)).settings.background;
  await page.getByRole('radiogroup', { name: 'Presets' }).locator('[role=radio][aria-checked="false"]').nth(2).click();
  await page.waitForFunction((b) => JSON.stringify(window.__ed.getState().project.settings.background) !== b, JSON.stringify(bgBefore));
  const bgAfter = (await edState(page)).settings.background;

  // 4) Undo / redo: keyboard and top-bar buttons.
  await blurAll(page);
  await key(page, 'Control+z');
  await page.waitForFunction((b) => JSON.stringify(window.__ed.getState().project.settings.background) === b, JSON.stringify(bgBefore));
  st = await edState(page);
  assert(st.canRedo, 'redo not available after undo');
  assert(st.overlays.length === 1 && st.clips.length === 2, 'undo reverted more than one step');
  await key(page, 'Control+Shift+z');
  await page.waitForFunction((b) => JSON.stringify(window.__ed.getState().project.settings.background) === b, JSON.stringify(bgAfter));
  const history = page.locator('.ed-topbar__group[role=group]').filter({ has: page.locator('button[aria-label="Undo"]') });
  const undoBtn = history.getByRole('button', { name: 'Undo', exact: true });
  const redoBtn = history.getByRole('button', { name: 'Redo', exact: true });
  await undoBtn.click();
  await page.waitForFunction((b) => JSON.stringify(window.__ed.getState().project.settings.background) === b, JSON.stringify(bgBefore));
  await redoBtn.click();
  await page.waitForFunction((b) => JSON.stringify(window.__ed.getState().project.settings.background) === b, JSON.stringify(bgAfter));
  assert(await redoBtn.isDisabled(), 'Redo button still enabled with nothing to redo');
  // Undo the text typing+add, then redo it back.
  await blurAll(page);
  await key(page, 'Control+z'); // background
  await key(page, 'Control+z'); // text typing (coalesced) / overlay
  await page.waitForFunction(() => (window.__ed.getState().project.overlays[0]?.text ?? '') !== 'Hello e2e');
  await key(page, 'Control+y');
  await key(page, 'Control+Shift+z');
  await page.waitForFunction(
    (b) => {
      const p = window.__ed.getState().project;
      return p.overlays[0]?.text === 'Hello e2e' && JSON.stringify(p.settings.background) === b;
    },
    JSON.stringify(bgAfter),
  );

  // 5) Rename through the top bar.
  await page.locator('button.ed-name').click();
  const nameInput = page.getByRole('textbox', { name: 'Project name' });
  await nameInput.fill('E2E persisted');
  await nameInput.press('Enter');
  await page.waitForFunction(() => window.__ed.getState().project.name === 'E2E persisted');

  st = await edState(page);
  const want = { clips: st.clips, overlays: st.overlays, background: st.settings.background, name: st.name };
  await waitStored(
    page,
    id,
    (r) => JSON.stringify([r.clips, r.overlays, r.settings.background, r.name]) === JSON.stringify([want.clips, want.overlays, want.background, want.name]),
    'all edits autosaved',
  );
  await page.waitForFunction(() => window.__ed.getState().saveStatus === 'saved');

  // 6) Reload → everything is back, auto-zoom does not run again.
  await page.reload({ waitUntil: 'domcontentloaded' });
  st = await waitEditorReady(page);
  assert(st.id === id, 'reload opened another project');
  assert(JSON.stringify(st.clips) === JSON.stringify(want.clips), `clips not restored after reload: ${JSON.stringify(st.clips)}`);
  assert(JSON.stringify(st.overlays) === JSON.stringify(want.overlays), 'text overlays not restored after reload');
  assert(JSON.stringify(st.settings.background) === JSON.stringify(want.background), 'background not restored after reload');
  assert(st.name === 'E2E persisted', `name not restored after reload: ${st.name}`);
  assert(JSON.stringify(st.zooms.map((z) => z.id).sort()) === JSON.stringify(zoomIds), 'auto-zoom re-ran (zoom ids changed) after reload');
  assert((await page.locator('button.ed-name').innerText()).includes('E2E persisted'), 'top bar does not show the persisted name');
  log('edits survived reload');

  // 7) Back to the library → delete the project.
  await page.getByRole('button', { name: 'Back to library' }).click();
  await page.waitForURL((u) => !u.hash.startsWith('#/edit'));
  const card = page.locator('li.home-card', { hasText: 'E2E persisted' });
  await card.waitFor({ state: 'visible' });
  await card.getByRole('button', { name: 'Project actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog');
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await card.waitFor({ state: 'detached' });
  const rec = await idb(page, 'projects', id);
  assert(!rec, 'deleted project still in IndexedDB');
  const media = await idb(page, 'media');
  assert(media.length === 0, `deleted project left ${media.length} media blob(s) behind`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#home-hero-title').waitFor();
  await sleep(300);
  assert((await page.locator('li.home-card').count()) === 0, 'deleted project reappears in the library after reload');
  noErrors(errors, 'persistence flow');
});

// ---- i18n audit helpers ---------------------------------------------------------------------
const NAMESPACES = ['common', 'home', 'recorder', 'editor', 'timeline', 'inspector', 'export'];

/** Loads the EN/RU dictionaries straight from src/i18n/ns/*.ts (type annotations stripped). */
async function loadDicts() {
  const en = {};
  const ru = {};
  for (const ns of NAMESPACES) {
    const src = fs
      .readFileSync(path.join(ROOT, 'src/i18n/ns', `${ns}.ts`), 'utf8')
      .replace(/^\s*import\s+type\s+[^;]+;\s*$/gm, '')
      .replace(/(const\s+\w+)\s*:\s*\w+\s*=/, '$1 =');
    const m = await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(src)}`);
    Object.assign(en, m.default.en);
    Object.assign(ru, m.default.ru);
  }
  return { en, ru };
}

/** Every visible text node + user-facing attribute on the page (deduplicated). */
function collectStrings(page) {
  return page.evaluate(() => {
    const items = [];
    const seen = new Set();
    const desc = (el) => {
      const parts = [];
      for (let e = el, i = 0; e && e !== document.body && i < 4; e = e.parentElement, i++) {
        const cls = typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : '';
        parts.unshift(e.tagName.toLowerCase() + cls);
      }
      return parts.join(' > ');
    };
    const visible = (el) => !!el && (el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.getClientRects().length > 0);
    const push = (raw, el, kind) => {
      const text = String(raw).replace(/\s+/g, ' ').trim();
      if (!text) return;
      const k = `${kind}|${text}`;
      if (seen.has(k)) return;
      seen.add(k);
      items.push({ text, kind, where: desc(el) });
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && !n.parentElement.closest('script,style,noscript') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (visible(n.parentElement)) push(n.nodeValue, n.parentElement, 'text');
    for (const el of document.querySelectorAll('[aria-label],[title],[placeholder],[alt],[aria-description],[aria-valuetext]')) {
      if (!visible(el) && !el.closest('[role=dialog],[role=menu]')) continue;
      for (const a of ['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'aria-valuetext']) if (el.hasAttribute(a)) push(el.getAttribute(a), el, a);
    }
    push(document.title, document.body, 'document.title');
    return items;
  });
}

/**
 * Problems in RU mode: raw i18n keys, unfilled {placeholders}, and English dictionary values whose
 * Russian translation differs (an untranslated leftover). Also returns Latin-only phrases as warnings.
 */
function auditRu(items, dicts) {
  const keyRe = new RegExp(`^(${NAMESPACES.join('|')})\\.[A-Za-z0-9_]+(\\.[A-Za-z0-9_]+)*$`);
  const ruValues = new Set(Object.values(dicts.ru).map((v) => v.trim()));
  const enLeft = new Map();
  for (const [k, v] of Object.entries(dicts.en)) {
    const tv = v.trim();
    if (dicts.ru[k] !== undefined && dicts.ru[k].trim() !== tv && !ruValues.has(tv) && /[A-Za-z]{2}/.test(tv)) enLeft.set(tv, k);
  }
  const errors = [];
  const warnings = [];
  for (const it of items) {
    const tokens = it.text.split(/[\s,;:()«»"']+/).filter(Boolean);
    if (keyRe.test(it.text) || tokens.some((tk) => keyRe.test(tk.replace(/[.…!?]+$/, '')) && (dicts.en[tk] !== undefined || /\.[a-z]+[A-Z.]/.test(tk)))) {
      errors.push(`raw i18n key: "${it.text}" (${it.kind} @ ${it.where})`);
    } else if (/\{[a-zA-Z]+\}/.test(it.text)) {
      errors.push(`unfilled placeholder: "${it.text}" (${it.kind} @ ${it.where})`);
    } else if (enLeft.has(it.text)) {
      errors.push(`English leftover "${it.text}" [${enLeft.get(it.text)}] (${it.kind} @ ${it.where})`);
    } else if (!/[А-Яа-яЁё]/.test(it.text) && /[A-Za-z]{3,}\s+[A-Za-z]{3,}/.test(it.text) && !ruValues.has(it.text)) {
      warnings.push(`"${it.text}" (${it.kind} @ ${it.where})`);
    }
  }
  return { errors, warnings };
}

scenario(
  6,
  'RU locale: no raw i18n keys / English leftovers on landing, recorder, editor, export dialog',
  async ({ page, errors }) => {
    const dicts = await loadDicts();
    const RU = dicts.ru;
    const problems = [];
    const warns = new Set();
    const seenProblems = new Set();
    const audit = async (where) => {
      const items = await collectStrings(page);
      const r = auditRu(items, dicts);
      for (const e of r.errors) {
        if (seenProblems.has(e)) continue; // report each string once (first screen it shows up on)
        seenProblems.add(e);
        problems.push(`[${where}] ${e}`);
      }
      r.warnings.forEach((w) => warns.add(w));
      return items.length;
    };

    await gotoHome(page);
    assert(await page.evaluate(() => document.documentElement.lang === 'ru'), 'ru-RU browser did not get the RU UI');
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true))); // FAQ answers
    let n = await audit('landing');

    await page.goto(`${BASE}#/record`, { waitUntil: 'domcontentloaded' });
    await page.locator('.rec-start__btn').waitFor({ state: 'visible' });
    n += await audit('recorder');

    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.locator('#home-hero-title').waitFor();
    await importViaPicker(page, 'screen.webm');
    let st = await waitEditorReady(page);
    n += await audit('editor');

    // Every inspector tab.
    const tabs = page.locator('.insp-tabs [role=tab]');
    const tabCount = await tabs.count();
    for (let i = 0; i < tabCount; i++) {
      await tabs.nth(i).click();
      n += await audit(`editor/tab${i + 1}`);
    }
    // Selection panels: clip, zoom, text.
    await page.evaluate((id) => window.__ed.getState().select({ kind: 'clip', id }), st.clips[0].id);
    n += await audit('editor/clip');
    if (st.zooms[0]) {
      await page.evaluate((id) => window.__ed.getState().select({ kind: 'zoom', id }), st.zooms[0].id);
      n += await audit('editor/zoom');
    }
    await blurAll(page);
    await key(page, 'Home');
    await key(page, 't');
    await page.waitForFunction(() => window.__ed.getState().project.overlays.length === 1);
    n += await audit('editor/text-editing');
    await key(page, 'Escape');
    await blurAll(page);
    st = await edState(page);
    assert(st.overlays[0].text === RU['editor.defaultText'], `new text callout is not localized: "${st.overlays[0].text}"`);
    n += await audit('editor/text');
    await page.evaluate(() => window.__ed.getState().select(null));

    // Shortcuts dialog.
    await key(page, '?');
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ state: 'visible' });
    n += await audit('shortcuts');
    await key(page, 'Escape');
    await dialog.waitFor({ state: 'hidden' });

    // Export dialog: video settings, GIF settings, progress and done views.
    await blurAll(page);
    await key(page, 'e');
    await dialog.waitFor({ state: 'visible' });
    await dialog.locator('.exp-format').first().click();
    await page.waitForFunction(() => !document.querySelector('[role=dialog] .exp-skel'), null, { timeout: 10_000 }).catch(() => undefined);
    n += await audit('export/mp4');
    await dialog.getByRole('radio', { name: /GIF/ }).click();
    n += await audit('export/gif');
    await dialog.getByRole('radio', { name: /MP4/ }).click();
    await dialog.getByRole('button', { name: RU['export.action.exportFormat'].replace('{format}', 'MP4') }).click();
    await dialog.locator('.exp-progress, [role=progressbar]').first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
    n += await audit('export/progress');
    await dialog.getByRole('button', { name: RU['export.done.download'], exact: true }).waitFor({ state: 'visible', timeout: 180_000 });
    n += await audit('export/done');
    await dialog.getByRole('button', { name: RU['export.done.close'], exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });

    // Library card on the landing page.
    await page.getByRole('button', { name: RU['editor.back'] }).click();
    await page.locator('li.home-card').first().waitFor({ state: 'visible' });
    n += await audit('library');

    log(`audited ${n} strings across RU screens`);
    if (warns.size) log(`${warns.size} Latin-only phrase(s) to eyeball (not failures):\n      ${[...warns].slice(0, 25).join('\n      ')}`);
    assert(problems.length === 0, `${problems.length} i18n problem(s) in RU mode:\n    ${problems.slice(0, 40).join('\n    ')}`);
    noErrors(errors, 'RU walkthrough');
  },
  { locale: 'ru-RU' },
);

// ---------------------------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------------------------
async function main() {
  assert(fs.existsSync(path.join(FIXTURES, 'screen.webm')), `fixtures missing in ${FIXTURES} — run: bash tests/fixtures/make-fixtures.sh`);
  assert(which('ffprobe') && which('ffmpeg'), 'ffmpeg/ffprobe not found on PATH (needed to validate exports)');
  fs.mkdirSync(OUT, { recursive: true });
  await build();
  EDITOR_CHUNK = findChunk(/^editorStore-.*\.js$/, 'useEditor:');
  await startServer();
  log(`preview: ${BASE}`);
  await launch();

  const results = [];
  for (const s of scenarios) {
    if (ONLY.length && !ONLY.includes(s.n)) continue;
    const t = Date.now();
    console.log(`\n▶ ${s.n}. ${s.name}`);
    const ctx = await openPage(s.opts);
    let err = null;
    try {
      await s.fn(ctx);
    } catch (e) {
      err = e;
      try {
        const shot = path.join(OUT, `fail-${s.n}.png`);
        await ctx.page.screenshot({ path: shot });
        console.log(`  screenshot: ${shot}`);
      } catch {
        /* page gone */
      }
    } finally {
      await ctx.context.close().catch(() => undefined);
    }
    const ms = Date.now() - t;
    results.push({ ...s, ok: !err, ms, err });
    if (err) {
      const msg = String(err.message || err).split('\n').slice(0, 45).join('\n    ');
      const at = String(err.stack || '').split('\n').find((l) => l.includes('run.mjs')) || '';
      console.log(`✗ FAIL ${s.n}. ${s.name} (${secs(ms)})\n    ${msg}${at ? `\n    ${at.trim()}` : ''}`);
    } else console.log(`✓ PASS ${s.n}. ${s.name} (${secs(ms)})`);
  }

  await browser.close();
  stopServer();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${failed.length ? '✗' : '✓'} ${results.length - failed.length}/${results.length} scenarios passed in ${secs(Date.now() - T0)}`);
  for (const f of failed) console.log(`  FAIL ${f.n}. ${f.name}: ${String(f.err?.message || f.err).split('\n')[0]}`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => {
  console.error('\n✗ suite crashed:', e?.stack || e);
  stopServer();
  process.exitCode = 1;
});
