// Landing imagery, phase 1 (run from the repo root against a running dev server):
//   npx vite --port 5272 --strictPort &
//   NODE_PATH=<dir with playwright> node src/ui/screens/home/capture/capture.cjs            (English UI)
//   LOCALE=ru NODE_PATH=<…> node src/ui/screens/home/capture/capture.cjs                   (Russian UI)
//   python3 src/ui/screens/home/capture/crops.py && LOCALE=ru python3 src/ui/screens/home/capture/crops.py
// Env: PORT (default 5272), CAPTURE_DIR (default $TMPDIR/glint-landing-capture).
// Drives the real app and saves full-resolution PNGs (dpr 2); crops.py turns them into public/landing/*.webp.
// 1) render the demo app (a plain invoicing tool: a line is typed and added, the total updates) into a
// real 1920x1200 WebM screen recording (+ a webcam track), 2) open it in the editor (auto-zoom runs),
// 3) screenshot editor states, inspector tabs, export dialog, recorder, an image project and the
// project library, and 4) render the before/after pair with the real compositor.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const LOCALE = process.env.LOCALE === 'ru' ? 'ru' : 'en';
const RU = LOCALE === 'ru';
const ROOT = process.env.CAPTURE_DIR || path.join(require('os').tmpdir(), 'glint-landing-capture');
const OUT = path.join(ROOT, RU ? 'cap-ru' : 'cap');
fs.mkdirSync(OUT, { recursive: true });
const BASE = `http://127.0.0.1:${process.env.PORT || 5272}/`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clearToasts = (page) => page.evaluate(async () => (await import('/src/ui/kit/toastStore.ts')).dismissToast()).then(() => sleep(400));

(async () => {
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: RU ? 'ru-RU' : 'en-US' });
  await ctx.grantPermissions(['camera', 'microphone']);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console.error', m.text().slice(0, 200)); });
  await page.addInitScript((l) => { try { localStorage.setItem('glint.locale', l); } catch {} }, LOCALE);
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('#home-hero-title').waitFor();

  // ---- 1. Record the demo app into a real WebM (real time, 30 fps) + webcam track.
  const id = await page.evaluate(async () => {
    const scene = await import('/src/ui/screens/home/demo/scene.ts');
    const { buildDemoCopy } = await import('/src/ui/screens/home/HeroDemo.tsx');
    const { t } = await import('/src/i18n/index.ts');
    const copy = buildDemoCopy(t);
    await scene.loadSceneFonts();
    await document.fonts.ready;
    const SS = 1.5;
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
    const base = mk(scene.APP_W * SS, scene.APP_H * SS);
    const rows = mk(scene.rowsSpriteSize(SS).w, scene.rowsSpriteSize(SS).h);
    const newRow = mk(scene.newRowSpriteSize(SS).w, scene.newRowSpriteSize(SS).h);
    scene.drawBase(base.getContext('2d'), copy.app);
    scene.drawRowsSprite(rows.getContext('2d'), copy.app);
    scene.drawNewRowSprite(newRow.getContext('2d'), copy.app);
    const out = mk(1920, 1200);
    const ctx = out.getContext('2d', { alpha: false });
    const cam = mk(scene.AVATAR_SIZE, scene.AVATAR_SIZE);
    const camCtx = cam.getContext('2d', { alpha: false });
    const cam2 = mk(480, 480);
    const cam2Ctx = cam2.getContext('2d', { alpha: false });
    const sprites = { base, rows, newRow };
    const draw = (t) => {
      scene.drawFrame(ctx, t, copy.app, sprites);
      scene.drawAvatar(camCtx, t);
      cam2Ctx.drawImage(cam, 0, 0, 480, 480);
    };
    draw(0);
    const rec = (canvas, bps) => {
      const mr = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: bps });
      const chunks = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((r) => (mr.onstop = () => r(new Blob(chunks, { type: 'video/webm' }))));
      return { mr, done };
    };
    const a = rec(out, 12e6);
    const b = rec(cam2, 2e6);
    a.mr.start(250);
    b.mr.start(250);
    const t0 = performance.now();
    await new Promise((res) => {
      const tick = () => {
        const t = (performance.now() - t0) / 1000;
        if (t >= scene.LOOP) return res();
        draw(t);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    a.mr.stop();
    b.mr.stop();
    const [screen, webcam] = await Promise.all([a.done, b.done]);
    const ps = await import('/src/app/projectService.ts');
    const p = await ps.createFromRecording({ screen, webcam, duration: scene.LOOP, screenMimeType: 'video/webm', webcamMimeType: 'video/webm', width: 1920, height: 1200 });
    const { useEditor } = await import('/src/state/editorStore.ts');
    window.__ed = useEditor;
    return p.id;
  });
  console.log('project', id);

  // ---- 2. Editor with auto-zoom.
  await page.evaluate((id) => (location.hash = '#/edit/' + id), id);
  await page.waitForFunction(() => window.__ed && window.__ed.getState().status === 'ready', null, { timeout: 60000 });
  await page.waitForFunction(() => { const s = window.__ed.getState(); return s.project?.autoZoomDone === true && s.autoZoom.status !== 'running'; }, null, { timeout: 90000 });
  await page.evaluate(async () => {
    const s = window.__ed.getState();
    s.rename(document.documentElement.lang === 'ru' ? 'Счёт 0142 · новая строка' : 'Invoice 0142 · adding a line');
    s.updateSettings({ webcam: { enabled: false } });
    s.setPlayhead(4.7);
    s.select(null);
  });
  await sleep(1500);
  await clearToasts(page);
  const zooms = await page.evaluate(() => window.__ed.getState().project.zooms.map((z) => [z.start.toFixed(2), z.end.toFixed(2), z.scale]));
  console.log('zooms', JSON.stringify(zooms));
  await page.screenshot({ path: path.join(OUT, 'editor.png') });
  const box = async (sel) => page.locator(sel).first().boundingBox();
  const boxes = {
    timeline: await box('.ed-timeline'),
    toolbar: await box('.tl-toolbar'),
    stage: await box('.ed-stage'),
    canvas: await box('.ed-canvas-wrap'),
    inspector: await box('.ed-inspector'),
    topbar: await box('.ed-topbar'),
  };

  // Inspector tabs (background / webcam / text …): screenshot each.
  const tabs = page.locator('[role=tab]');
  const n = await tabs.count();
  const tabNames = [];
  for (let i = 0; i < n; i++) {
    const name = (await tabs.nth(i).getAttribute('aria-label')) || (await tabs.nth(i).innerText());
    tabNames.push(name.trim());
  }
  console.log('tabs', JSON.stringify(tabNames));
  for (let i = 0; i < n; i++) {
    const name = tabNames[i].toLowerCase();
    const isCam = /webcam|веб-кам/.test(name);
    if (isCam) await page.evaluate(() => window.__ed.getState().updateSettings({ webcam: { enabled: true } }));
    await tabs.nth(i).click();
    await sleep(600);
    await clearToasts(page);
    await page.screenshot({ path: path.join(OUT, `tab-${i}.png`) });
    if (isCam) {
      fs.copyFileSync(path.join(OUT, `tab-${i}.png`), path.join(OUT, 'webcam.png'));
      boxes.bubble = await page.evaluate(async () => {
        // Where the camera bubble lands on the stage (layout math of the real compositor).
        const { webcamRect } = await import('/src/core/render/layout.ts');
        const { computeLayout } = await import('/src/core/render/compositor.ts');
        const { cameraAt } = await import('/src/core/camera.ts');
        const s = window.__ed.getState();
        const c = document.querySelector('.ed-canvas-wrap').getBoundingClientRect();
        const p = s.project;
        const out = { w: c.width, h: c.height };
        const layout = computeLayout(p.settings, { w: p.screen.width, h: p.screen.height }, out);
        const r = webcamRect(p.settings, layout, cameraAt(p.zooms, s.playhead, p.settings.camera), true);
        return r && { x: c.x + r.x, y: c.y + r.y, w: r.w, h: r.h };
      }).catch((e) => String(e));
      await page.evaluate(() => window.__ed.getState().updateSettings({ webcam: { enabled: false } }));
    }
  }
  if (n) await tabs.nth(0).click();

  // Text callout on the preview.
  await page.evaluate(() => {
    const s = window.__ed.getState();
    s.setPlayhead(7.8);
    s.addOverlayAtPlayhead(document.documentElement.lang === 'ru' ? 'Строка добавлена, итог пересчитан' : 'Line added, total updated');
    s.select(null);
  });
  await sleep(1200);
  await clearToasts(page);
  await page.screenshot({ path: path.join(OUT, 'text.png') });
  await page.evaluate(() => {
    const s = window.__ed.getState();
    for (const o of s.project.overlays) s.removeOverlay(o.id);
  });

  // Trim / speed: split at 10.5 s and speed the tail up 4x.
  await page.evaluate(() => {
    const s = window.__ed.getState();
    s.setPlayhead(10.5);
    s.splitAtPlayhead();
    const clips = window.__ed.getState().project.clips;
    const last = clips[clips.length - 1];
    s.setClipSpeed(last.id, 4);
    s.select({ kind: 'clip', id: last.id });
    s.setPlayhead(9.7);
  });
  await sleep(1200);
  await clearToasts(page);
  await page.screenshot({ path: path.join(OUT, 'trim.png') });
  await page.evaluate(() => { const s = window.__ed.getState(); s.undo(); s.undo(); s.select(null); s.setPlayhead(4.7); });
  await sleep(600);

  // A selected auto zoom: its card in the inspector (scale, timing, focus).
  await page.evaluate(() => {
    const s = window.__ed.getState();
    const z = [...s.project.zooms].sort((a, b) => a.start - b.start)[1] ?? s.project.zooms[0];
    if (z) s.select({ kind: 'zoom', id: z.id });
  });
  await sleep(900);
  await clearToasts(page);
  await page.screenshot({ path: path.join(OUT, 'zoomsel.png') });
  await page.evaluate(() => window.__ed.getState().select(null));
  await sleep(400);

  // Export dialog.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('e');
  await page.getByRole('dialog').waitFor({ state: 'visible' });
  await sleep(1500);
  await page.screenshot({ path: path.join(OUT, 'export.png') });
  const dlg = await page.getByRole('dialog').boundingBox();
  await page.keyboard.press('Escape');
  await sleep(400);

  // ---- 3. Recorder (fake devices).
  await page.evaluate(() => (location.hash = '#/record'));
  await page.locator('.rec-start__btn, .rec-start button').first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  for (const name of RU ? ['Камера', 'Микрофон'] : ['Camera', 'Microphone']) {
    const sw = page.getByRole('switch', { name, exact: true });
    if ((await sw.count()) && (await sw.getAttribute('aria-checked')) !== 'true') await sw.click().catch(() => {});
  }
  await sleep(2500);
  await page.screenshot({ path: path.join(OUT, 'recorder.png') });
  boxes.recOptions = await box('.rec-settings');
  boxes.recStart = await box('.rec-start');
  boxes.recTop = await box('.rec-top');

  // ---- 4. Screenshot project: a still of the demo app imported as an image.
  await page.evaluate(() => (location.hash = '#/'));
  await page.locator('#home-hero-title').waitFor();
  const imgId = await page.evaluate(async () => {
    const scene = await import('/src/ui/screens/home/demo/scene.ts');
    const { buildDemoCopy } = await import('/src/ui/screens/home/HeroDemo.tsx');
    const { t } = await import('/src/i18n/index.ts');
    const copy = buildDemoCopy(t);
    const SS = 1.5;
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
    const base = mk(scene.APP_W * SS, scene.APP_H * SS);
    const rows = mk(scene.rowsSpriteSize(SS).w, scene.rowsSpriteSize(SS).h);
    const newRow = mk(scene.newRowSpriteSize(SS).w, scene.newRowSpriteSize(SS).h);
    scene.drawBase(base.getContext('2d'), copy.app);
    scene.drawRowsSprite(rows.getContext('2d'), copy.app);
    scene.drawNewRowSprite(newRow.getContext('2d'), copy.app);
    const out = mk(1920, 1200);
    scene.drawFrame(out.getContext('2d'), 10.6, copy.app, { base, rows, newRow });
    const blob = await new Promise((r) => out.toBlob(r, 'image/png'));
    const ps = await import('/src/app/projectService.ts');
    const p = await ps.importFile(new File([blob], document.documentElement.lang === 'ru' ? 'schet-0142.png' : 'invoice-0142.png', { type: 'image/png' }));
    return p.id;
  });
  await page.evaluate((id) => (location.hash = '#/edit/' + id), imgId);
  await page.waitForFunction(() => window.__ed && window.__ed.getState().status === 'ready' && window.__ed.getState().project?.kind === 'image', null, { timeout: 60000 });
  await page.evaluate(async () => {
    const { getPreset } = await import('/src/core/render/backgrounds.ts');
    const p = getPreset('dune');
    if (p) window.__ed.getState().updateSettings({ background: p.background });
  });
  await sleep(1500);
  await clearToasts(page);
  await page.screenshot({ path: path.join(OUT, 'image.png') });

  // ---- 5. Before / after with the real compositor (default settings + one zoom).
  const ba = await page.evaluate(async () => {
    const scene = await import('/src/ui/screens/home/demo/scene.ts');
    const { buildDemoCopy } = await import('/src/ui/screens/home/HeroDemo.tsx');
    const { t } = await import('/src/i18n/index.ts');
    const { Compositor, computeLayout, preloadRenderFonts } = await import('/src/core/render/compositor.ts');
    const { cameraAt } = await import('/src/core/camera.ts');
    const { defaultSettings } = await import('/src/core/defaults.ts');
    await preloadRenderFonts();
    const copy = buildDemoCopy(t);
    const SS = 1.5;
    const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
    const base = mk(scene.APP_W * SS, scene.APP_H * SS);
    const rows = mk(scene.rowsSpriteSize(SS).w, scene.rowsSpriteSize(SS).h);
    const newRow = mk(scene.newRowSpriteSize(SS).w, scene.newRowSpriteSize(SS).h);
    scene.drawBase(base.getContext('2d'), copy.app);
    scene.drawRowsSprite(rows.getContext('2d'), copy.app);
    scene.drawNewRowSprite(newRow.getContext('2d'), copy.app);
    const T = 8.4;
    const raw = mk(1920, 1200);
    scene.drawFrame(raw.getContext('2d'), T, copy.app, { base, rows, newRow });
    const s = defaultSettings('video');
    s.aspect = 'auto';
    const { getPreset } = await import('/src/core/render/backgrounds.ts');
    const slate = getPreset('slate');
    if (slate) s.background = slate.background;
    const out = mk(1920, 1200);
    const layout = computeLayout(s, { w: 1920, h: 1200 }, { w: 1920, h: 1200 });
    const camera = cameraAt([], T, s.camera);
    const comp = new Compositor({ quality: 'export' });
    comp.render(out.getContext('2d'), s, { screen: raw, screenSize: { w: 1920, h: 1200 } }, { camera, overlays: [], time: T }, layout);
    const url = (c) => c.toDataURL('image/png');
    return { raw: url(raw), glint: url(out), bg: JSON.stringify(s.background).slice(0, 80), frame: JSON.stringify(s.frame), wm: s.watermark, scale: camera.scale };
  });
  const save = (name, dataUrl) => fs.writeFileSync(path.join(OUT, name), Buffer.from(dataUrl.split(',')[1], 'base64'));
  save('ba-raw.png', ba.raw);
  save('ba-glint.png', ba.glint);
  console.log('ba', ba.bg, ba.frame, 'watermark', ba.wm, 'scale', ba.scale);
  // ---- 6. The project library (where projects are kept, how much space they take) at a narrow width.
  await page.setViewportSize({ width: 640, height: 900 });
  await page.evaluate(() => (location.hash = '#/'));
  await page.locator('.home-lib__head').waitFor({ timeout: 20000 });
  // The library head just under the sticky header.
  await page.evaluate(() => scrollTo(0, document.querySelector('.home-lib__head').getBoundingClientRect().top + scrollY - 120));
  await sleep(1500);
  await page.screenshot({ path: path.join(OUT, 'library.png') });
  boxes.libHead = await box('.home-lib__head');
  boxes.libFirst = await box('.home-card');
  fs.writeFileSync(path.join(OUT, 'boxes.json'), JSON.stringify({ ...boxes, dialog: dlg, zooms }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
