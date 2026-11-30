// Prints the auto-zoom segments Glint finds for the p2x project at several sensitivities (Camera tab slider).
const { open, BASE, WORK } = require('./lib.cjs');
const fs = require('fs');
const projects = JSON.parse(fs.readFileSync(WORK + '/projects.json', 'utf8'));
(async () => {
  const { ctx, page } = await open({ dsf: 1 });
  await page.goto(BASE);
  await page.waitForTimeout(800);
  const res = await page.evaluate(async ({ id, list }) => {
    const { useEditor } = await import('/src/state/editorStore.ts');
    await useEditor.getState().open(id);
    const out = {};
    for (const s of list) {
      await useEditor.getState().runAutoZoom({ sensitivity: s });
      out[s] = useEditor.getState().project.zooms.map((z) => [+z.start.toFixed(3), +z.end.toFixed(3), z.scale, z.focus && [+z.focus.x.toFixed(3), +z.focus.y.toFixed(3)], z.mode]);
    }
    await useEditor.getState().runAutoZoom({ sensitivity: 0.5 });
    await useEditor.getState().flush?.();
    await useEditor.getState().close();
    return out;
  }, { id: projects[process.env.KEY || 'p2x'].id, list: (process.env.SENS || '0.2,0.35,0.5,0.65,0.8').split(',').map(Number) });
  for (const [k, v] of Object.entries(res)) console.log(k, JSON.stringify(v));
  await ctx.close();
})().catch((e) => { console.error(e); process.exit(1); });
