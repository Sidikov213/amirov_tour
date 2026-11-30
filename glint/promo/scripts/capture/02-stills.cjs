// v2 stills with Glint's own compositor (exportImage) from the p2x project (2560x1600 master of the take).
// Natives (2160x3840 / 3840x2160) are written to WORK/stills; finalize-stills.py downsizes them to the promo
// sizes and builds before-raw.png (the raw frame on flat graphite, pixel-aligned with after-9x16's screen).
// Env: T (after/before moment), TB (build-up moment), FT (aspect-morph moment), AB (after preset), BB (build
//      preset), BG (frame-16x9/9x16 preset), FLICK (comma list of presets flicked behind build-1).
const { open, BASE, WORK, writeB64 } = require('./lib.cjs');
const fs = require('fs');
const projects = JSON.parse(fs.readFileSync(WORK + '/projects.json', 'utf8'));
const OUT = process.argv[2] || WORK + '/stills';
const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
(async () => {
  const { ctx, page } = await open({ dsf: 1 });
  await page.goto(BASE);
  await page.waitForTimeout(1000);
  console.log('mediabunny', await page.evaluate(fs.readFileSync(__dirname + '/pagehelpers.js', 'utf8')));
  const cfg = {
    T: Number(process.env.T || 2.4), TB: Number(process.env.TB || 5.0), FT: Number(process.env.FT || 13.8),
    AB: process.env.AB || 'studio', BB: process.env.BB || 'dune', BG: process.env.BG || 'slate',
    FLICK: (process.env.FLICK || '').split(',').filter(Boolean), ONLY,
    // v2 default frame (DESIGN.md §6) + macOS dark window bar; the build-up shadow is a touch stronger so the step reads.
    PAD: 0.08, RADIUS: 0.012, SHADOW: 0.35, BUILD_SHADOW: Number(process.env.BUILD_SHADOW || 0.5),
    BUBBLE: { x: Number(process.env.BX || 0.8), y: Number(process.env.BY || 0.655), size: 0.24 },
  };
  console.log(JSON.stringify(cfg));
  const specs = await page.evaluate(async ({ id, c }) => {
    const P = window.__promo;
    const { project, media } = await P.loadProject(id);
    const wc = await P.makeWebcam(18, 30, 2);
    const { computeLayout } = await import('/src/core/render/compositor.ts');
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const base = clone(project);
    base.zooms = [];
    base.overlays = [];
    base.webcam = null;
    const S = base.settings;
    S.aspect = '9:16';
    S.watermark = false;
    S.crop = null;
    S.webcam = { ...S.webcam, enabled: false };
    const bare = { padding: 0, radius: 0, shadow: 0, borderWidth: 0, borderColor: 'rgba(255,255,255,0.18)', chrome: 'none' };
    const v = {};
    const mk = (name, f) => { const p = clone(base); f(p.settings, p); v[name] = p; };
    const bubble = (s, p) => {
      p.webcam = wc.ref;
      s.webcam = { ...s.webcam, enabled: true, shape: 'circle', size: c.BUBBLE.size, mirror: false, shadow: 0.5, borderWidth: 0.004, borderColor: '#ffffff', customPosition: { x: c.BUBBLE.x, y: c.BUBBLE.y }, shrinkOnZoom: true, syncOffset: 0 };
    };
    const styled = (s, bg) => { s.background = P.preset(bg); s.frame = { ...bare, padding: c.PAD }; };
    const full = (s, bg, shadow = c.SHADOW) => { styled(s, bg); s.frame.chrome = 'macos-dark'; s.frame.shadow = shadow; s.frame.radius = c.RADIUS; };
    mk('raw', (s) => { s.aspect = 'auto'; s.background = { type: 'solid', color: '#000000' }; s.frame = { ...bare }; });
    mk('build-0-bare', (s) => { s.background = { type: 'solid', color: '#000000' }; s.frame = { ...bare }; });
    mk('build-1-bg', (s) => { styled(s, c.BB); });
    for (const fp of c.FLICK) mk('build-1-flick-' + fp, (s) => { styled(s, fp); });
    mk('build-2-chrome', (s) => { styled(s, c.BB); s.frame.chrome = 'macos-dark'; });
    mk('build-3-shadow', (s) => { full(s, c.BB, c.BUILD_SHADOW); });
    mk('build-4-webcam', (s, p) => { full(s, c.BB, c.BUILD_SHADOW); bubble(s, p); });
    mk('after-9x16', (s, p) => { full(s, c.AB); bubble(s, p); s.watermark = true; });
    mk('frame-9x16', (s, p) => { full(s, c.BG); bubble(s, p); s.watermark = true; });
    mk('frame-16x9', (s, p) => { full(s, c.BG); s.aspect = '16:9'; bubble(s, p); s.webcam.customPosition = null; s.webcam.corner = 'bottom-right'; s.webcam.size = 0.22; s.watermark = true; });
    const out = {};
    for (const [name, p] of Object.entries(v)) {
      if (c.ONLY && !c.ONLY.includes(name) && name !== 'raw') continue;
      const m = { ...media, webcam: p.webcam ? wc.blob : null };
      const tt = name.startsWith('frame-') ? c.FT : name.startsWith('build-') ? c.TB : c.T;
      if (p.webcam) p.settings.webcam.syncOffset = 8.8 - tt;
      const r = await P.exporter.exportImage(p, m, { format: 'png', scale: 1 }, tt);
      const bmp = await createImageBitmap(r.blob);
      const target = p.settings.aspect === '16:9' ? { w: 1920, h: 1080 } : p.settings.aspect === '9:16' ? { w: 1080, h: 1920 } : { w: 2560, h: 1600 };
      const L = computeLayout(p.settings, { w: p.screen.width, h: p.screen.height }, target);
      out[name] = { w: bmp.width, h: bmp.height, t: tt, b64: await P.b64(r.blob), layout: { card: L.card, content: L.content, chromeHeight: L.chromeHeight, radius: L.radius } };
    }
    out.__webcam = { b64: await P.b64(wc.blob) };
    return out;
  }, { id: projects[process.env.KEY || 'p2x'].id, c: cfg });
  fs.mkdirSync(OUT, { recursive: true });
  const meta = { cfg, stills: {} };
  for (const [name, r] of Object.entries(specs)) {
    if (name === '__webcam') { writeB64(WORK + '/webcam-avatar.mp4', r.b64); continue; }
    console.log(name, r.w + 'x' + r.h, 't', r.t, JSON.stringify(r.layout.content));
    writeB64(`${OUT}/${name}.native.png`, r.b64);
    meta.stills[name] = { native: { w: r.w, h: r.h }, t: r.t, layout: r.layout };
  }
  fs.writeFileSync(OUT + '/stills.meta.json', JSON.stringify(meta, null, 1));
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
