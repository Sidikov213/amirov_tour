const { open, BASE } = require('./lib.cjs');
const fs = require('fs');
const projects = JSON.parse(fs.readFileSync('/tmp/promo-rec/projects.json', 'utf8'));
const OUT = process.argv[2] || '/tmp/promo-rec/pages';
const PLAYHEAD = Number(process.env.PH || 3);
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const { ctx, page } = await open({ dsf: 2 });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('glint.export.options', JSON.stringify({ video: { format: 'mp4', resolution: '1080p', fps: 30, quality: 'high', gifWidth: 640, gifFps: 15 }, image: { format: 'png', scale: 2, quality: 0.92 } })); } catch {}
  });
  const id = projects.p2x.id;
  await page.goto(BASE + '#/edit/' + encodeURIComponent(id));
  await page.waitForFunction(async () => { const { useEditor } = await import('/src/state/editorStore.ts'); return useEditor.getState().status === 'ready'; }, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const info = await page.evaluate(async ({ PLAYHEAD }) => {
    const { useEditor } = await import('/src/state/editorStore.ts');
    const { useEditorUI } = await import('/src/app/uiStore.ts');
    const bgs = await import('/src/core/render/backgrounds.ts');
    const E = () => useEditor.getState();
    // Reset to a single clip (idempotent across runs), keep the auto zooms Glint found.
    E().mutate((p) => ({ ...p, clips: [{ id: p.clips[0].id, sourceStart: 0, sourceEnd: p.screen.duration, speed: 1 }], overlays: [] }));
    if (!E().project.zooms.some((z) => z.auto)) await E().runAutoZoom();
    // Look: nice background + macOS chrome.
    E().updateSettings({ background: JSON.parse(JSON.stringify(bgs.getPreset('glint').background)), frame: { chrome: 'macos-dark', shadow: 0.6, padding: 0.08, radius: 0.018 }, watermark: true });
    // Split at source 6 s (output 5.44 after trimming the blank start), second clip at 2x.
    E().setPlayhead(5.44);
    E().splitAtPlayhead();
    const clips = E().project.clips;
    E().setClipSpeed(clips[1].id, 2);
    // Text callout «Смотрите сюда».
    E().setPlayhead(2.2);
    E().addOverlayAtPlayhead('Смотрите сюда');
    const ov = E().project.overlays[0];
    E().updateOverlay(ov.id, { start: 1.6, end: 4.6, text: 'Смотрите сюда', position: { x: 0.5, y: 0.12 } });
    E().select(null);
    useEditorUI.getState().setInspectorTab('background');
    E().setPlayhead(PLAYHEAD);
    await E().flush();
    const p = E().project;
    return { clips: p.clips, zooms: p.zooms.map((z) => ({ start: z.start, end: z.end, scale: z.scale, auto: z.auto })), overlays: p.overlays, duration: E().duration, playhead: E().playhead, selection: E().selection };
  }, { PLAYHEAD });
  console.log(JSON.stringify(info));
  await page.locator('.tl-toolbar button', { hasText: 'Целиком' }).first().click();
  await page.waitForTimeout(400);
  await page.mouse.move(1439, 450);
  await page.waitForTimeout(Number(process.env.WAIT || 9000));
  await page.evaluate(() => document.fonts.ready);
  const bb = async (loc) => { const b = await loc.boundingBox(); return b && { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; };
  const L = {};
  L.editorPreviewCanvas = await bb(page.locator('canvas.ed-canvas').first());
  const cutPt = await bb(page.locator('.tl-cut').first());
  const clip2 = await bb(page.locator('.tl-clip').nth(1));
  L.timelineCutX = cutPt.x;
  L.timelineCutMarker = { x: Math.round((cutPt.x - 14) * 10) / 10, y: cutPt.y - 2, w: 28, h: Math.round((clip2.y + clip2.h - cutPt.y + 6) * 10) / 10, note: 'cut between clip 1 and clip 2: diamond at the top of the video track + the gap between the two clip blocks' };
  L.splitTool = await bb(page.locator('.tl-toolbar button', { hasText: 'Разрезать' }).first());
  L.speedBadge2x = await bb(page.locator('.tl-clip .tl-badge').first());
  L.secondClip = clip2;
  L.firstClip = await bb(page.locator('.tl-clip').nth(0));
  L.textTrackBlock = await bb(page.locator('.tl-seg--overlay').first());
  const zoomBlocks = page.locator('.tl-seg--zoom');
  L.zoomTrackBlock = await bb(zoomBlocks.first());
  L.zoomTrackBlocks = [];
  for (let i = 0; i < (await zoomBlocks.count()); i++) L.zoomTrackBlocks.push(await bb(zoomBlocks.nth(i)));
  L.playhead = await bb(page.locator('.tl-playhead').first());
  L.timeline = await bb(page.locator('.tl-toolbar').first());
  L.exportTopbarButton = await bb(page.locator('.ed-topbar__export').first());
  await page.screenshot({ path: OUT + '/editor-ru.png' });
  console.log('editor', JSON.stringify(L));
  fs.writeFileSync(OUT + '/layout-editor.json', JSON.stringify(L, null, 1));

  // Export dialog
  await page.evaluate(async () => { const { useEditorUI } = await import('/src/app/uiStore.ts'); useEditorUI.getState().setExportOpen(true); });
  await page.waitForSelector('.exp-format');
  await page.waitForFunction(() => !document.querySelector('.exp-skel'), null, { timeout: 15000 }).catch(() => console.log('codec skeleton still there'));
  await page.waitForTimeout(1200);
  await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
  await page.mouse.move(1439, 899);
  await page.waitForTimeout(400);
  const X = {};
  X.exportDialog = await bb(page.locator('[role="dialog"]').first());
  X.exportMp4Card = await bb(page.locator('.exp-format').nth(0));
  X.exportWebmCard = await bb(page.locator('.exp-format').nth(1));
  X.exportGifCard = await bb(page.locator('.exp-format').nth(2));
  X.export4kSegment = await bb(page.locator('.exp-field--wide button, .exp-field--wide [role="radio"]', { hasText: '4K' }).first());
  X.export1080Segment = await bb(page.locator('.exp-field--wide button, .exp-field--wide [role="radio"]', { hasText: '1080p' }).first());
  X.exportButton = await bb(page.locator('.exp-footer__actions button').last());
  X.exportWatermarkRow = await bb(page.locator('.exp-watermark').first());
  const state = await page.evaluate(() => ({
    sel: [...document.querySelectorAll('.exp-format')].map((e) => e.getAttribute('aria-checked') + ':' + e.textContent),
    seg: [...document.querySelectorAll('.exp-field--wide [role="radio"], .exp-field--wide button')].map((e) => (e.getAttribute('aria-checked') || e.getAttribute('aria-pressed') || e.className) + ':' + e.textContent + (e.disabled ? ':disabled' : '')),
  }));
  console.log(JSON.stringify(state));
  await page.screenshot({ path: OUT + '/export-ru.png' });
  console.log('export', JSON.stringify(X));
  fs.writeFileSync(OUT + '/layout-export.json', JSON.stringify(X, null, 1));
  await page.evaluate(async () => { const { useEditorUI } = await import('/src/app/uiStore.ts'); useEditorUI.getState().setExportOpen(false); const { useEditor } = await import('/src/state/editorStore.ts'); await useEditor.getState().flush(); });
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
