// Provenance of the RU capture (fix round 2). Glint was served from a snapshot of the committed source
// (git archive HEAD glint → /tmp/promo-snap, vite on :5261) so in-progress edits to glint/src could not leak in.
// Run order: record-landing-ru.cjs → assemble-screencast.cjs → 01-import → 03-video (BG=aurora) →
// 02-stills (T=6.2 TB=3.6 FT=9.0 BG=aurora BB=mint FLICK=citrus,ocean,berry) → 05-editor.
// Records the Glint landing (RU) at 1280x800 via CDP screencast → JPEG frames with timestamps.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ARGS = ['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--auto-select-desktop-capture-source=Entire screen','--autoplay-policy=no-user-gesture-required'];
const OUT = process.argv[2] || '/tmp/promo-rec/take';
const PLAN = { features: 7.40, cardPlay: 9.90, end: 15.3 };
const DSF = Number(process.env.DSF || 2);
(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ARGS });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: DSF, locale: 'ru-RU', colorScheme: 'dark' });
  await ctx.addInitScript(() => { try { localStorage.setItem('glint.locale', 'ru'); } catch {} });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  let n = 0;
  cdp.on('Page.screencastFrame', async (e) => {
    const file = path.join(OUT, `f${String(n++).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(e.data, 'base64'));
    frames.push({ file, ts: e.metadata.timestamp });
    try { await cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }); } catch {}
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 94, maxWidth: 1280 * DSF, maxHeight: 800 * DSF, everyNthFrame: 1 });
  await page.goto('http://127.0.0.1:5261/', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(60);
  const t0 = Date.now() / 1000;
  const pos = await page.evaluate(() => {
    const feat = document.querySelector('#features');
    const eyebrow = feat.querySelector('*');
    const faqH = document.querySelector('#faq h2');
    const r = (el) => el.getBoundingClientRect().top + scrollY;
    return { feat: Math.round(r(eyebrow) - 148), uses: Math.round(r(faqH) - 612), eyebrowText: eyebrow.textContent.slice(0, 40), faq: faqH.textContent };
  });
  console.log('positions', pos);
  const marks = { t0 };
  const at = async (sec) => { const w = t0 + sec - Date.now() / 1000; if (w > 0) await page.waitForTimeout(w * 1000); };
  // Hold the features «Автозум» card's decorative CSS loop at its idle start (it would start on scroll-in):
  // the viewer sits on the section for ~2 s before the card's demo starts typing (choreography of the source).
  await page.evaluate(() => {
    const card = document.querySelector('.home-fv--zoom');
    window.__cardAnims = card.getAnimations({ subtree: true });
    window.__cardAnims.forEach((a) => { a.currentTime = 0; a.pause(); });
    return window.__cardAnims.length;
  }).then((n) => console.log('card animations held', n));
  await at(PLAN.features); marks.features = Date.now() / 1000; await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), pos.feat);
  await at(PLAN.cardPlay); marks.cardPlay = Date.now() / 1000; await page.evaluate(() => window.__cardAnims.forEach((a) => a.play()));
  await at(PLAN.end);
  await cdp.send('Page.stopScreencast');
  fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify({ marks, pos, frames: frames.map((f) => ({ file: path.basename(f.file), ts: f.ts })) }, null, 1));
  console.log('frames', frames.length, 'span', (frames[frames.length - 1].ts - frames[0].ts).toFixed(2), 'marks', Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, (v - t0).toFixed(3)])));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
