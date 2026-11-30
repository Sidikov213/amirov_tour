// v2: recorder setup + countdown screenshots (RU, 1440x900 @2x) and their layout boxes (CSS px).
const { open, BASE, WORK } = require('./lib.cjs');
const fs = require('fs');
const OUT = process.argv[2] || WORK + '/pages';
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const { ctx, page } = await open({ dsf: 2, profile: WORK + '/profile-rec' });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('glint.recorder.options', JSON.stringify({ systemAudio: false, mic: true, webcam: false, countdown: 3, frameRate: 30, quality: 'high' }));
    } catch {}
    // Timer freeze switch: lets the screenshot catch the countdown on «3» without the timer moving on.
    const orig = window.setTimeout.bind(window);
    window.__freeze = false;
    window.setTimeout = (fn, ms, ...a) => orig(function g() { if (window.__freeze) return orig(g, 30); return typeof fn === 'function' ? fn(...a) : undefined; }, ms);
  });
  await page.goto(BASE + '#/record');
  await page.waitForSelector('.rec-start__btn');
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.fonts.ready);
  const bb = async (loc) => { const b = await (typeof loc === 'string' ? page.locator(loc).first() : loc).boundingBox(); return b && { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; };
  const layout = { recorder: {}, countdown: {} };
  layout.recorder.startButton = await bb('.rec-start__btn');
  layout.recorder.micRow = await bb('.rec-opt.is-on');
  layout.recorder.previewStage = await bb('.rec-monitor');
  layout.recorder.options = await bb('.rec-options');
  layout.recorder.settings = await bb('.rec-settings');
  layout.recorder.title = await bb('.rec-setup__title');
  layout.recorder.texts = await page.evaluate(() => ({ title: document.querySelector('.rec-setup__title')?.textContent, start: document.querySelector('.rec-start__btn')?.textContent, meta: document.querySelector('.rec-preview__meta')?.textContent }));
  // Nothing hovered or focused.
  await page.mouse.move(1439, 899);
  await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + '/recorder-ru.png' });
  console.log('recorder shot', JSON.stringify(layout.recorder));
  // Countdown
  await page.click('.rec-start__btn');
  await page.waitForFunction(() => { const n = document.querySelector('.rec-countdown__num'); return n && n.textContent.trim() === '3'; }, null, { timeout: 15000 });
  await page.waitForTimeout(380);
  await page.evaluate(() => {
    window.__freeze = true;
    for (const a of document.getAnimations()) {
      const name = a.animationName || '';
      a.pause();
      if (name === 'rec-count') a.currentTime = 420;
      else { const end = a.effect?.getComputedTiming?.().endTime; if (Number.isFinite(end)) a.currentTime = end; }
    }
  });
  await page.mouse.move(1439, 899);
  await page.waitForTimeout(200);
  await page.screenshot({ path: OUT + '/recorder-countdown-ru.png' });
  layout.countdown.countdownNumber3 = await bb('.rec-countdown__num');
  layout.countdown.title = await bb('.rec-countdown__title');
  layout.countdown.hint = await bb('.rec-countdown__hint');
  layout.countdown.texts = await page.evaluate(() => ({ title: document.querySelector('.rec-countdown__title')?.textContent, hint: document.querySelector('.rec-countdown__hint')?.textContent }));
  console.log('countdown shot', JSON.stringify(layout.countdown));
  await page.evaluate(() => { window.__freeze = false; });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  fs.writeFileSync(OUT + '/layout-recorder.json', JSON.stringify(layout, null, 1));
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
