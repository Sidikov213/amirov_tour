const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ARGS = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen', '--autoplay-policy=no-user-gesture-required'];
const BASE = 'http://127.0.0.1:5261/';
const PUB = '/home/user/amirov_tour/glint/promo/public';
// Scratch dir for takes, projects.json, intermediate stills (never glint/public). v2: PROMO_WORK env.
const WORK = process.env.PROMO_WORK || '/tmp/promo-rec';
const PROFILE = path.join(WORK, 'profile');

async function open(opts = {}) {
  const ctx = await chromium.launchPersistentContext(opts.profile || PROFILE, {
    args: ARGS,
    viewport: opts.viewport || { width: 1440, height: 900 },
    deviceScaleFactor: opts.dsf || 2,
    locale: 'ru-RU',
    colorScheme: 'dark',
    permissions: ['microphone', 'camera'],
  });
  await ctx.addInitScript(() => {
    try { localStorage.setItem('glint.locale', 'ru'); } catch {}
  });
  // Footage for the import is served from WORK under /__promo/ by Playwright (nothing is copied into glint/public).
  await ctx.route('**/__promo/**', (route) => {
    const file = path.join(WORK, decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/__promo\//, '')));
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: 'missing ' + file });
    return route.fulfill({ status: 200, contentType: file.endsWith('.mp4') ? 'video/mp4' : 'application/octet-stream', body: fs.readFileSync(file) });
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page ' + m.type() + ']', m.text().slice(0, 300)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  return { ctx, page };
}

/** Run in page: helper to turn a blob into base64. */
const B64 = `async (blob) => { const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; const CH = 0x8000; for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH)); return btoa(s); }`;

function writeB64(file, b64) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  console.log('wrote', file, fs.statSync(file).size);
}

module.exports = { open, BASE, PUB, WORK, B64, writeB64 };
