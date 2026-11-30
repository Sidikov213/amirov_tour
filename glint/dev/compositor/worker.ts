// Dev-only: proves the compositor runs in a worker (no DOM) on an OffscreenCanvas.
import { defaultSettings } from '../../src/core/defaults';
import { BACKGROUND_PRESETS } from '../../src/core/render/backgrounds';
import { Compositor, computeLayout, getOutputSize } from '../../src/core/render/compositor';

self.onmessage = (e: MessageEvent<{ screen: ImageBitmap }>) => {
  try {
    const s = defaultSettings('video');
    s.background = BACKGROUND_PRESETS.find((p) => p.id === 'dusk-muted')!.background;
    s.frame.chrome = 'browser-dark';
    s.background = { type: 'image', mediaId: 'x', blur: 30, dim: 0.2 };
    const screenSize = { w: 1920, h: 1080 };
    const out = getOutputSize(s, screenSize, 360);
    const canvas = new OffscreenCanvas(out.w, out.h);
    const ctx = canvas.getContext('2d')!;
    const comp = new Compositor({ quality: 'export' });
    const t0 = performance.now();
    comp.render(
      ctx,
      s,
      { screen: e.data.screen, screenSize, backgroundImage: e.data.screen, backgroundImageSize: screenSize },
      {
        camera: { scale: 1.6, center: { x: 0.3, y: 0.4 }, velocity: 0, zoomAmount: 0.6 },
        overlays: [
          {
            overlay: { id: 'o', start: 0, end: 1, text: 'Rendered off the main thread', style: 'pill', position: { x: 0.5, y: 0.88 }, size: 0.05, color: '#111', background: '#fff' },
            appear: 0.8,
          },
        ],
        time: 0,
      },
      computeLayout(s, screenSize, out),
    );
    const ms = performance.now() - t0;
    const bitmap = canvas.transferToImageBitmap();
    (self as unknown as Worker).postMessage({ bitmap, ms }, [bitmap]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ error: String((err as Error)?.stack ?? err) });
  }
};
