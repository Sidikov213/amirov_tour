const { open, BASE, PUB, writeB64 } = require('./lib.cjs');
const fs = require('fs');
const projects = JSON.parse(fs.readFileSync('/tmp/promo-rec/projects.json', 'utf8'));
const OUT = process.argv[2] || '/tmp/promo-rec/stills';
const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
(async () => {
  const { ctx, page } = await open({ dsf: 1 });
  await page.goto(BASE);
  await page.waitForTimeout(1000);
  console.log('mediabunny', await page.evaluate(fs.readFileSync(__dirname + '/pagehelpers.js', 'utf8')));
  const T = Number(process.env.T || 6.2); const TB = Number(process.env.TB || 3.6); const FT = Number(process.env.FT || 9.0); const BG = process.env.BG || 'aurora'; const BB = process.env.BB || 'dusk'; const FLICK = (process.env.FLICK || '').split(',').filter(Boolean);
  const specs = await page.evaluate(async ({ id, T, TB, FT, BG, BB, FLICK, ONLY }) => {
    const P = window.__promo;
    const { project, media } = await P.loadProject(id);
    const wc = await P.makeWebcam(16, 30, 2);
    window.__webcam = wc;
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
      s.webcam = { ...s.webcam, enabled: true, shape: 'circle', size: 0.24, mirror: false, shadow: 0.55, borderWidth: 0.005, borderColor: '#ffffff', customPosition: { x: 0.79, y: 0.62 }, shrinkOnZoom: true, syncOffset: 0 };
    };
    const styled = (s, bg = 'glint') => { s.background = P.preset(bg); s.frame = { ...bare, padding: 0.06 }; };
    mk('build-0-bare', (s) => { s.background = { type: 'solid', color: '#000000' }; s.frame = { ...bare }; });
    mk('build-1-bg', (s) => { styled(s, BB); });
    for (const fp of FLICK) mk('build-1-bg@' + fp, (s) => { styled(s, fp); });
    mk('build-2-chrome', (s) => { styled(s, BB); s.frame.chrome = 'macos-dark'; });
    mk('build-3-shadow', (s) => { styled(s, BB); s.frame.chrome = 'macos-dark'; s.frame.shadow = 0.6; s.frame.radius = 0.026; });
    mk('build-4-webcam', (s, p) => { styled(s, BB); s.frame.chrome = 'macos-dark'; s.frame.shadow = 0.6; s.frame.radius = 0.026; bubble(s, p); });
    mk('after-9x16', (s, p) => { styled(s); s.frame.chrome = 'macos-dark'; s.frame.shadow = 0.6; s.frame.radius = 0.026; bubble(s, p); s.watermark = true; });
    mk('frame-9x16', (s, p) => { styled(s); s.background = P.preset(BG); s.frame.chrome = 'macos-dark'; s.frame.shadow = 0.6; s.frame.radius = 0.026; bubble(s, p); s.watermark = true; });
    mk('frame-16x9', (s, p) => { styled(s); s.background = P.preset(BG); s.aspect = '16:9'; s.frame.padding = 0.08; s.frame.chrome = 'macos-dark'; s.frame.shadow = 0.6; s.frame.radius = 0.018; bubble(s, p); s.webcam.customPosition = null; s.webcam.corner = 'bottom-right'; s.webcam.size = 0.22; s.watermark = true; });
    window.__variants = v;
    const out = {};
    for (const [name, p] of Object.entries(v)) {
      if (ONLY && !ONLY.includes(name)) continue;
      const m = { ...media, webcam: p.webcam ? wc.blob : null };
      const tt = name.startsWith('frame-') ? FT : name.startsWith('build-') ? TB : T; if (p.webcam) p.settings.webcam.syncOffset = 8.8 - tt;
      const r = await P.exporter.exportImage(p, m, { format: 'png', scale: name === 'frame-16x9' ? 2 : 1 }, tt);
      const bmp = await createImageBitmap(r.blob);
      out[name] = { w: bmp.width, h: bmp.height, b64: await P.b64(r.blob) };
    }
    out.__webcam = { b64: await P.b64(wc.blob) };
    return out;
  }, { id: projects.p1x.id, T, TB, FT, BG, BB, FLICK, ONLY });
  fs.mkdirSync(OUT, { recursive: true });
  for (const [name, r] of Object.entries(specs)) {
    if (name === '__webcam') { writeB64('/tmp/promo-rec/webcam-avatar.mp4', r.b64); continue; }
    console.log(name, r.w + 'x' + r.h);
    writeB64(`${OUT}/${name}.native.png`, r.b64);
  }
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
