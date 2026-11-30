// v2 (redesigned Glint, «Studio instrument»). Records the NEW Glint landing (RU) at 1280x800 CSS px, real
// device scale 2 (2560x1600 frames), frame by frame at exactly 30 fps on a virtual clock: the page's
// performance.now / requestAnimationFrame and its CSS transitions are advanced 1/30 s per frame and every frame
// is captured (no dropped or doubled frames, no raster hitches — a real-time CDP screencast of this page only
// reaches ~20 fps at 2x in headless). Everything else is the live page served by vite from glint/ (:5261).
// assemble-screencast.cjs turns the JPEG frames into the H.264 footage (1x 1280x800 + a 2x master).
// Run order (PROMO_WORK = scratch dir, default /tmp/promo-rec):
//   record-landing-ru.cjs → assemble-screencast.cjs → 01-import → 03-video → 02-stills → 04-recorder → 05-editor
// Choreography (seconds of the take; the hero demo's own loop L is phase-locked: L = t + DEMO_L0, mod 13.5):
//   0.0–3.0  page top: headline + CTAs; the cursor glides onto «Начать запись» and rests on it (real :hover)
//   3.0–3.8  eased scroll to the camera-monitor hero demo (the monitor fills the viewport under the header);
//            the demo loop wraps (preset fade Студия → Туман) mid-scroll
//   3.8–11.3 the demo plays from its overview: its own cursor walks to the line input, clicks, types
//            «Выезд на замер» and the rate, clicks «Добавить» → the line is added. The page cursor is parked in
//            the right page margin (outside the monitor), so only the demo's own cursor moves on screen.
//  11.3–12.3 eased scroll to «Что умеет Glint» (features list)
//  12.3–end  the cursor moves over the «Автозум» item, then over «Фон и рамка».
// A small DOM arrow follows the real Playwright mouse (headless captures never draw the OS cursor).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const WORK = process.env.PROMO_WORK || '/tmp/promo-rec';
const OUT = process.argv[2] || path.join(WORK, 'take');
const DSF = Number(process.env.DSF || 2);
const FPS = 30;
const PLAN = {
  cursorToCta: [0.45, 1.45],
  cursorOffCta: [2.75, 3.25],
  scrollMonitor: [3.0, 3.8],
  scrollFeatures: [11.3, 12.3],
  cursorFeat1: [12.55, 13.55],
  cursorFeat2: [14.35, 15.15],
  end: 16.5,
};
const DEMO_L0 = Number(process.env.DEMO_L0 || 10.0);
const LOOP = 13.5;

const INIT = () => {
  // Virtual clock for the page's animation code.
  const realNow = performance.now.bind(performance);
  let vt = realNow();
  let q = [];
  let id = 0;
  performance.now = () => vt;
  window.requestAnimationFrame = (cb) => { const h = ++id; q.push({ h, cb }); return h; };
  window.cancelAnimationFrame = (h) => { q = q.filter((e) => e.h !== h); };
  window.__vtStep = (ms) => {
    vt += ms;
    const cur = q;
    q = [];
    for (const e of cur) { try { e.cb(vt); } catch (err) { console.error(err); } }
    // CSS transitions/animations follow the same clock.
    for (const a of document.getAnimations()) {
      if (a.__vt0 === undefined) { a.pause(); a.__vt0 = vt - ms - (a.currentTime || 0); }
      a.currentTime = vt - a.__vt0;
    }
    return vt;
  };
  const install = () => {
    if (document.getElementById('__promo_cursor')) return;
    const d = document.createElement('div');
    d.id = '__promo_cursor';
    d.style.cssText = 'position:fixed;left:0;top:0;width:24px;height:24px;z-index:2147483647;pointer-events:none;transform:translate(-200px,-200px)';
    d.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M5 2.5v17.2l4.3-4.1 2.8 6.4 2.7-1.2-2.8-6.3h6z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(d);
    window.addEventListener('mousemove', (e) => { d.style.transform = `translate(${e.clientX - 5}px, ${e.clientY - 2.5}px)`; }, { capture: true, passive: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
};

const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
const seg = (t, [a, b], from, to) => (t <= a ? null : t >= b ? to : from + (to - from) * ease((t - a) / (b - a)));

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  // Real device scale (not CDP emulation), so captures are true 2x renders.
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', `--force-device-scale-factor=${DSF}`, '--window-size=1280,800'] });
  const ctx = await browser.newContext({ viewport: null, locale: 'ru-RU' });
  await ctx.addInitScript(() => { try { localStorage.setItem('glint.locale', 'ru'); } catch {} });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
  await page.goto('http://127.0.0.1:5261/', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  // Load + decode every lazy image (landing crops) before the take.
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 100)); }
    await Promise.all([...document.images].map((i) => (i.complete ? i.decode().catch(() => {}) : new Promise((r) => { i.onload = i.onerror = r; }).then(() => i.decode().catch(() => {})))));
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(800);
  console.log('viewport', await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]));
  const pos = await page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y + scrollY, w: b.width, h: b.height }; };
    return { cta: r(document.querySelector('.home-hero .home-btn--primary')), monitor: r(document.querySelector('.home-monitor')), featH: r(document.querySelector('#home-features-title')), items: [...document.querySelectorAll('.home-flist > *')].slice(0, 2).map(r) };
  });
  const NAV = 64;
  const yMonitor = Math.round(pos.monitor.y - NAV);
  const yFeatures = Math.round(pos.featH.y - NAV - 22);
  // tip in the button's lower padding, right of centre: the arrow never covers the label
  const cta = { x: Math.round(pos.cta.x + pos.cta.w * 0.62), y: Math.round(pos.cta.y + pos.cta.h * 0.8) };
  const start = { x: 1120, y: 640 };
  const park = { x: 1262, y: 610 };
  const feat1 = { x: Math.round(pos.items[0].x + 150), y: Math.round(pos.items[0].y - yFeatures + 40) };
  const feat2 = { x: Math.round(pos.items[1].x + 190), y: Math.round(pos.items[1].y - yFeatures + 46) };
  console.log('positions', JSON.stringify({ pos, yMonitor, yFeatures, cta, park, feat1, feat2 }));

  const scrollAt = (t) => seg(t, PLAN.scrollFeatures, yMonitor, yFeatures) ?? seg(t, PLAN.scrollMonitor, 0, yMonitor) ?? 0;
  const glides = [[PLAN.cursorToCta, start, cta], [PLAN.cursorOffCta, cta, park], [PLAN.cursorFeat1, park, feat1], [PLAN.cursorFeat2, feat1, feat2]];
  const mouseAt = (t) => {
    let p = start;
    for (const [span, a, b] of glides) {
      if (t <= span[0]) break;
      p = { x: seg(t, span, a.x, b.x), y: seg(t, span, a.y, b.y) };
    }
    return p;
  };

  const cdp = await ctx.newCDPSession(page);
  const loopT = () => page.evaluate(() => { const tc = document.querySelector('.home-monitor__tc').textContent.split(':').map(Number); return tc[2] + tc[3] / 30; });
  const step = (y) => page.evaluate(({ ms, y }) => { if (y !== null && Math.abs(scrollY - y) > 0.01) window.scrollTo(0, y); return window.__vtStep(ms); }, { ms: 1000 / FPS, y });
  await page.mouse.move(start.x, start.y);
  // Pre-roll on the virtual clock until the demo loop reaches DEMO_L0 (minus one frame).
  let l = await loopT();
  for (let i = 0; i < 2000; i++) {
    const d = (DEMO_L0 - 1 / FPS - l + LOOP) % LOOP;
    if (d < 0.5 / FPS) break;
    await step(null);
    l = await loopT();
  }
  const N = Math.round(PLAN.end * FPS);
  const frames = [];
  const marks = { demoLoopAtFrame0: null };
  let lastMouse = { ...start };
  let lastY = 0;
  const t0wall = Date.now();
  for (let i = 0; i < N; i++) {
    const t = i / FPS;
    const m = mouseAt(t);
    if (Math.abs(m.x - lastMouse.x) > 0.01 || Math.abs(m.y - lastMouse.y) > 0.01) { await page.mouse.move(m.x, m.y); lastMouse = m; }
    const y = Math.round(scrollAt(t) * 2) / 2;
    await step(y === lastY ? null : y);
    lastY = y;
    if (i === 0) marks.demoLoopAtFrame0 = await loopT();
    const shot = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true });
    const file = path.join(OUT, `f${String(i).padStart(5, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    frames.push({ file: path.basename(file), ts: t });
    if (i % 60 === 0) console.log('frame', i, '/', N, 'L', (await loopT()).toFixed(3), 'y', y, ((Date.now() - t0wall) / 1000).toFixed(1) + 's');
  }
  marks.monitorSpecAtEnd = await page.evaluate(() => document.querySelector('.home-monitor__spec').textContent);
  fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify({ fps: FPS, dsf: DSF, plan: PLAN, demoL0: DEMO_L0, yMonitor, yFeatures, points: { start, cta, park, feat1, feat2 }, marks: { t0: 0, ...marks }, pos, frames }, null, 1));
  console.log('frames', frames.length, 'marks', JSON.stringify(marks), 'wall', ((Date.now() - t0wall) / 1000).toFixed(1) + 's');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
