const { open, BASE } = require('./lib.cjs');
const fs = require('fs');
(async () => {
  const { ctx, page } = await open();
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const res = await page.evaluate(async () => {
    const ps = await import('/src/app/projectService.ts');
    const { useEditor } = await import('/src/state/editorStore.ts');
    const out = {};
    for (const [key, url, name] of [['p1x', '/__promo/raw-session.mp4', 'Сессия Glint.mp4'], ['p2x', '/__promo/raw-session-2x.mp4', 'Демо Glint.mp4']]) {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], name, { type: 'video/mp4' });
      const project = await ps.importFile(file);
      await useEditor.getState().open(project.id);
      const t0 = performance.now();
      while (useEditor.getState().autoZoom.status !== 'done' && useEditor.getState().autoZoom.status !== 'error') {
        await new Promise((r) => setTimeout(r, 200));
        if (performance.now() - t0 > 120000) break;
      }
      const s = useEditor.getState();
      out[key] = { id: project.id, name: s.project.name, screen: s.project.screen, autoZoom: s.autoZoom, zooms: s.project.zooms, clips: s.project.clips, ms: Math.round(performance.now() - t0) };
      await useEditor.getState().close();
    }
    return out;
  });
  console.log(JSON.stringify(res, null, 1));
  fs.writeFileSync('/tmp/promo-rec/projects.json', JSON.stringify(res, null, 1));
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
