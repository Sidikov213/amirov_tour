const { open, BASE, writeB64 } = require('./lib.cjs');
const fs = require('fs');
const projects = JSON.parse(fs.readFileSync('/tmp/promo-rec/projects.json', 'utf8'));
const OUT = process.argv[2] || '/tmp/promo-rec/video/glint-autozoom-9x16.mp4';
const BG = process.env.BG || 'aurora';
(async () => {
  const { ctx, page } = await open({ dsf: 1 });
  await page.goto(BASE);
  await page.waitForTimeout(1000);
  await page.evaluate(fs.readFileSync(__dirname + '/pagehelpers.js', 'utf8'));
  const t0 = Date.now();
  const res = await page.evaluate(async ({ id, BG }) => {
    const P = window.__promo;
    const { project, media } = await P.loadProject(id);
    const p = JSON.parse(JSON.stringify(project));
    // Trim the blank white frames at the very start of the raw recording (Glint's own trim).
    p.clips = [{ id: 'c_promo_main', sourceStart: 0, sourceEnd: p.screen.duration, speed: 1 }];
    const s = p.settings;
    s.aspect = '9:16';
    s.background = P.preset(BG);
    s.frame = { ...s.frame, padding: 0.06, radius: 0.026, shadow: 0.6, chrome: 'macos-dark', borderWidth: 0 };
    s.watermark = true;
    const opts = { format: 'mp4', resolution: '1080p', fps: 30, quality: 'high' };
    const size = P.exporter.exportSize(p, opts);
    let last = 0;
    const r = await P.exporter.exportVideo(p, media, opts, { onProgress: (pr) => { if (pr.progress - last > 0.1) { last = pr.progress; console.log('progress ' + Math.round(pr.progress * 100) + '% ' + pr.stage); } } });
    const tl = await import('/src/core/timeline.ts');
    const zooms = p.zooms.map((z) => ({ ...z, outStart: tl.sourceToOutput(p.clips, z.start), outEnd: tl.sourceToOutput(p.clips, z.end) }));
    return { size, codecs: r.codecs, mime: r.mimeType, b64: await P.b64(r.blob), zooms, clips: p.clips, camera: s.camera, settings: s };
  }, { id: projects.p1x.id, BG });
  console.log('export took', (Date.now() - t0) / 1000, 's', res.size, res.codecs, res.mime);
  writeB64(OUT, res.b64);
  delete res.b64;
  fs.writeFileSync(OUT.replace(/\.mp4$/, '.meta.json'), JSON.stringify(res, null, 1));
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
