import { describe, expect, it } from 'vitest';
import {
  cameraContentRect,
  Compositor,
  computeLayout,
  getOutputSize,
  outputToContent,
  webcamRect,
  type Ctx2D,
} from '../../src/core/render/compositor';
import { BACKGROUND_PRESETS, backgroundToCss, getPreset, isFlatGradient, meshBlobs } from '../../src/core/render/backgrounds';
import { estimateLuminance } from '../../src/core/render/bgPaint';
import { watermarkTone } from '../../src/core/render/watermark';
import presetNames from '../../src/i18n/ns/presets';
import { autoStandardAspect, chromeRatio, sourceCropRect } from '../../src/core/render/layout';
import { parseColor } from '../../src/core/render/color';
import type { AspectRatio, CameraState, Layout, ProjectSettings, Rect, Size, TextOverlay, WindowChrome } from '../../src/core/types';

function settings(over: Partial<ProjectSettings> = {}, frame: Partial<ProjectSettings['frame']> = {}): ProjectSettings {
  return {
    aspect: 'auto',
    background: { type: 'solid', color: '#123456' },
    frame: { padding: 0.08, radius: 0.02, shadow: 0.6, borderWidth: 0, borderColor: '#fff', chrome: 'none', ...frame },
    crop: null,
    webcam: {
      enabled: true,
      shape: 'circle',
      size: 0.22,
      corner: 'bottom-right',
      customPosition: null,
      margin: 0.04,
      borderWidth: 0.004,
      borderColor: '#ffffff',
      shadow: 0.5,
      mirror: true,
      shrinkOnZoom: true,
      syncOffset: 0,
    },
    camera: { easing: 'smooth', transition: 0.8, motionBlur: false },
    audio: { volume: 1, muted: false, muteSpedUp: true },
    watermark: true,
    ...over,
  };
}

const cam = (scale: number, x: number, y: number, zoomAmount = 0): CameraState => ({ scale, center: { x, y }, velocity: 0, zoomAmount });
const IDENT = cam(1, 0.5, 0.5);
const SCREEN: Size = { w: 1920, h: 1080 };

const isEven = (n: number) => Number.isInteger(n) && n % 2 === 0;

function expectRectClose(a: Rect, b: Rect, digits = 6) {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
  expect(a.w).toBeCloseTo(b.w, digits);
  expect(a.h).toBeCloseTo(b.h, digits);
}

describe('getOutputSize', () => {
  it.each<[AspectRatio, Size]>([
    ['16:9', { w: 1920, h: 1080 }],
    ['9:16', { w: 1080, h: 1920 }],
    ['1:1', { w: 1080, h: 1080 }],
    ['4:5', { w: 1080, h: 1350 }],
    ['4:3', { w: 1440, h: 1080 }],
  ])('fixed aspect %s at 1080p', (aspect, expected) => {
    expect(getOutputSize(settings({ aspect }), SCREEN, 1080)).toEqual(expected);
  });

  it('auto: a 16:9 recording exports a standard 16:9 canvas, padding fitted inside', () => {
    const s = settings();
    expect(getOutputSize(s, SCREEN, 1080)).toEqual({ w: 1920, h: 1080 });
    expect(autoStandardAspect(s, SCREEN)?.label).toBe('16:9');
    const l = computeLayout(s, SCREEN, { w: 1920, h: 1080 });
    // Card keeps the source aspect, fills the padded height and is centered horizontally.
    expect(l.content.w / l.content.h).toBeCloseTo(16 / 9, 6);
    expect(l.card.y).toBeCloseTo(0.08 * 1080, 6);
    expect(l.card.x).toBeGreaterThanOrEqual(0.08 * 1080 - 1e-6);
    expect(l.card.x * 2 + l.card.w).toBeCloseTo(1920, 6);
  });

  it.each<[Size, string, Size]>([
    [{ w: 1440, h: 900 }, '16:10', { w: 1728, h: 1080 }],
    [{ w: 1366, h: 768 }, '16:9', { w: 1920, h: 1080 }],
    [{ w: 2560, h: 1664 }, '16:10', { w: 1728, h: 1080 }],
    [{ w: 1024, h: 768 }, '4:3', { w: 1440, h: 1080 }],
    [{ w: 1000, h: 1000 }, '1:1', { w: 1080, h: 1080 }],
    [{ w: 1080, h: 1920 }, '9:16', { w: 1080, h: 1920 }],
  ])('auto: %o snaps to %s', (screen, label, expected) => {
    const s = settings({}, { chrome: 'macos-dark' });
    expect(autoStandardAspect(s, screen)?.label).toBe(label);
    expect(getOutputSize(s, screen, 1080)).toEqual(expected);
  });

  it('auto: a crop close to 16:9 (menu bar cut off) still snaps to 16:9', () => {
    const s = settings({ crop: { x: 0, y: 0.03, w: 1, h: 0.97 } });
    expect(getOutputSize(s, SCREEN, 1080)).toEqual({ w: 1920, h: 1080 });
  });

  it('auto with no padding equals the source size', () => {
    expect(getOutputSize(settings({}, { padding: 0 }), SCREEN, 1080)).toEqual({ w: 1920, h: 1080 });
  });

  it('auto: portrait crop gives a portrait output with the width as short side', () => {
    const s = settings({ crop: { x: 0.25, y: 0, w: 0.25, h: 1 } }); // 480x1080
    const out = getOutputSize(s, SCREEN, 1080);
    expect(out.w).toBe(1080);
    expect(out.h).toBeGreaterThan(out.w);
    expect(isEven(out.h)).toBe(true);
    const l = computeLayout(s, SCREEN, out);
    expect(l.content.w / l.content.h).toBeCloseTo(480 / 1080, 6);
  });

  it('auto: a non-standard (ultra-wide) source keeps its aspect, with room for padding and chrome', () => {
    const wide: Size = { w: 2560, h: 1080 };
    const s = settings({}, { chrome: 'macos-dark' });
    expect(autoStandardAspect(s, wide)).toBeNull();
    const out = getOutputSize(s, wide, 1080);
    expect(out.h).toBe(1080);
    const l = computeLayout(s, wide, out);
    expect(l.content.w / l.content.h).toBeCloseTo(2560 / 1080, 6);
    expect(l.chromeHeight).toBeCloseTo(chromeRatio('macos-dark', 2560 / 1080) * l.card.w, 6);
    // Equal padding on every side (within the even-pixel rounding of the width).
    expect(Math.abs(l.card.y - 0.08 * 1080)).toBeLessThan(1);
    expect(Math.abs(l.card.x - 0.08 * 1080)).toBeLessThan(1);
  });

  it('dimensions are always even and the auto aspect is clamped', () => {
    for (const short of [719, 720, 1081, 2160]) {
      for (const crop of [null, { x: 0, y: 0, w: 1, h: 0.001 }, { x: 0, y: 0, w: 0.001, h: 1 }]) {
        const out = getOutputSize(settings({ crop }), SCREEN, short);
        expect(isEven(out.w) && isEven(out.h)).toBe(true);
        expect(Math.max(out.w / out.h, out.h / out.w)).toBeLessThanOrEqual(4.01);
      }
    }
  });

  it('survives garbage input', () => {
    const out = getOutputSize(settings(), { w: 0, h: NaN }, NaN);
    expect(out.h).toBe(1080);
    expect(isEven(out.w)).toBe(true);
  });
});

describe('computeLayout', () => {
  const out: Size = { w: 1920, h: 1080 };

  it('places the largest content-aspect card inside the padded area, centered', () => {
    const l = computeLayout(settings({ aspect: '16:9' }), { w: 1440, h: 900 }, out);
    const P = 0.08 * 1080;
    expect(l.card.h).toBeCloseTo(1080 - 2 * P, 6); // height-bound
    expect(l.content.w / l.content.h).toBeCloseTo(1440 / 900, 6);
    expect(l.card.x + l.card.w / 2).toBeCloseTo(960, 6);
    expect(l.card.y + l.card.h / 2).toBeCloseTo(540, 6);
    expect(l.card.x).toBeGreaterThanOrEqual(P - 1e-6);
    expect(l.radius).toBeCloseTo(0.02 * 1080, 6);
    expect(l.chromeHeight).toBe(0);
    expectRectClose(l.content, l.card);
    expect(l.sourceCrop).toEqual({ x: 0, y: 0, w: 1440, h: 900 });
  });

  it('width-bound for tall sources in a wide output', () => {
    const l = computeLayout(settings({ aspect: '9:16' }), SCREEN, { w: 1080, h: 1920 });
    expect(l.card.w).toBeCloseTo(1080 - 2 * 0.08 * 1080, 6);
    expect(l.card.y).toBeGreaterThan(0.08 * 1080);
  });

  it('chrome bar sits on top of the content', () => {
    const l = computeLayout(settings({ aspect: '16:9' }, { chrome: 'browser-light' }), SCREEN, out);
    expect(l.chromeHeight).toBeGreaterThan(0);
    expect(l.content.y).toBeCloseTo(l.card.y + l.chromeHeight, 6);
    expect(l.content.y + l.content.h).toBeCloseTo(l.card.y + l.card.h, 6);
    expect(l.content.w / l.content.h).toBeCloseTo(16 / 9, 6);
  });

  it.each<WindowChrome>(['macos-light', 'macos-dark', 'browser-light', 'browser-dark'])('chrome ratio for %s is capped for wide sources', (c) => {
    expect(chromeRatio(c, 16 / 9)).toBeCloseTo(0.042, 9);
    expect(chromeRatio(c, 4)).toBeCloseTo(0.03, 9);
    expect(chromeRatio('none', 16 / 9)).toBe(0);
  });

  it('crop maps to source pixels and is clamped', () => {
    const l = computeLayout(settings({ crop: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } }), SCREEN, out);
    expect(l.sourceCrop).toEqual({ x: 960, y: 540, w: 960, h: 540 });
    expectRectClose(sourceCropRect({ x: 0.9, y: -1, w: 0.5, h: 2 }, SCREEN), { x: 1728, y: 0, w: 192, h: 1080 });
    expect(sourceCropRect({ x: 0.2, y: 0.2, w: 0, h: 0.5 }, SCREEN)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
  });

  it('radius is clamped to half the card', () => {
    const l = computeLayout(settings({}, { radius: 0.08, padding: 0.35 }), { w: 100, h: 1000 }, { w: 1080, h: 1080 });
    expect(l.radius).toBeLessThanOrEqual(Math.min(l.card.w, l.card.h) / 2 + 1e-9);
  });

  it('zero output yields a degenerate but finite layout', () => {
    const l = computeLayout(settings(), SCREEN, { w: 0, h: 0 });
    for (const v of [l.card.x, l.card.y, l.card.w, l.card.h, l.content.w, l.radius]) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('camera transform', () => {
  const s = settings({ aspect: '16:9' }, { chrome: 'macos-light' });
  const layout = computeLayout(s, SCREEN, { w: 1920, h: 1080 });

  it('identity camera leaves the content in place', () => {
    expectRectClose(cameraContentRect(layout, IDENT), layout.content);
  });

  it('maps the viewport exactly onto layout.content (scale 2, top-right)', () => {
    const c = cam(2, 0.75, 0.25);
    const r = cameraContentRect(layout, c);
    expect(r.w).toBeCloseTo(layout.content.w * 2, 6);
    expect(r.h).toBeCloseTo(layout.content.h * 2, 6);
    // Viewport = [0.5,1]x[0,0.5] in content space.
    expect(r.x + 0.5 * r.w).toBeCloseTo(layout.content.x, 6);
    expect(r.y).toBeCloseTo(layout.content.y, 6);
    expect(r.x + r.w).toBeCloseTo(layout.content.x + layout.content.w, 6);
    expect(r.y + 0.5 * r.h).toBeCloseTo(layout.content.y + layout.content.h, 6);
  });

  it('clamps centers so the viewport stays inside the content', () => {
    const r = cameraContentRect(layout, cam(2, 0.99, 0.01));
    const ref = cameraContentRect(layout, cam(2, 0.75, 0.25));
    expectRectClose(r, ref);
  });

  it('treats invalid scales as 1', () => {
    expectRectClose(cameraContentRect(layout, cam(NaN, 0.2, 0.2)), layout.content);
    expectRectClose(cameraContentRect(layout, cam(0.5, 0.2, 0.2)), layout.content);
  });

  it('outputToContent inverts the camera', () => {
    for (const c of [IDENT, cam(2, 0.75, 0.25), cam(3.3, 0.4, 0.6), cam(5, 0.1, 0.9)]) {
      const r = cameraContentRect(layout, c);
      for (const [u, v] of [
        [0.5, 0.5],
        [0.1, 0.9],
        [1, 0],
      ]) {
        const p = outputToContent(layout, c, { x: r.x + u * r.w, y: r.y + v * r.h });
        expect(p).not.toBeNull();
        expect(p!.x).toBeCloseTo(u, 9);
        expect(p!.y).toBeCloseTo(v, 9);
      }
    }
  });

  it('the viewport center lands on the content center', () => {
    const c = cam(2.5, 0.3, 0.7);
    const p = outputToContent(layout, c, { x: layout.content.x + layout.content.w / 2, y: layout.content.y + layout.content.h / 2 });
    expect(p!.x).toBeCloseTo(0.3, 9);
    expect(p!.y).toBeCloseTo(0.7, 9);
  });

  it('outputToContent returns null outside the content (e.g. on the chrome bar)', () => {
    expect(outputToContent(layout, IDENT, { x: 2, y: 2 })).toBeNull();
    expect(outputToContent(layout, IDENT, { x: layout.card.x + 10, y: layout.card.y + 2 })).toBeNull();
    expect(outputToContent(layout, IDENT, { x: NaN, y: 5 })).toBeNull();
  });
});

describe('webcamRect', () => {
  const out = { w: 1920, h: 1080 };
  const layout = computeLayout(settings({ aspect: '16:9' }), SCREEN, out);

  it('is null without webcam media or when disabled', () => {
    expect(webcamRect(settings(), layout, IDENT, false)).toBeNull();
    const s = settings();
    s.webcam.enabled = false;
    expect(webcamRect(s, layout, IDENT, true)).toBeNull();
  });

  it('sits in the chosen corner with the margin', () => {
    const D = 0.22 * 1080;
    const m = 0.04 * 1080;
    const s = settings();
    expectRectClose(webcamRect(s, layout, IDENT, true)!, { x: 1920 - m - D, y: 1080 - m - D, w: D, h: D });
    s.webcam.corner = 'top-left';
    expectRectClose(webcamRect(s, layout, IDENT, true)!, { x: m, y: m, w: D, h: D });
    s.webcam.corner = 'top-right';
    expectRectClose(webcamRect(s, layout, IDENT, true)!, { x: 1920 - m - D, y: m, w: D, h: D });
    s.webcam.corner = 'bottom-left';
    expectRectClose(webcamRect(s, layout, IDENT, true)!, { x: m, y: 1080 - m - D, w: D, h: D });
  });

  it('shrinks smoothly to 65% while zoomed, anchored to its corner', () => {
    const s = settings();
    const full = webcamRect(s, layout, cam(2, 0.5, 0.5, 0), true)!;
    const half = webcamRect(s, layout, cam(2, 0.5, 0.5, 0.5), true)!;
    const zoomed = webcamRect(s, layout, cam(2, 0.5, 0.5, 1), true)!;
    expect(zoomed.w).toBeCloseTo(full.w * 0.65, 6);
    expect(half.w).toBeCloseTo(full.w * 0.825, 6);
    expect(zoomed.x + zoomed.w).toBeCloseTo(full.x + full.w, 6);
    expect(zoomed.y + zoomed.h).toBeCloseTo(full.y + full.h, 6);
    s.webcam.shrinkOnZoom = false;
    expect(webcamRect(s, layout, cam(2, 0.5, 0.5, 1), true)!.w).toBeCloseTo(full.w, 6);
  });

  it('custom position overrides the corner and stays on the canvas', () => {
    const s = settings();
    s.webcam.customPosition = { x: 0.5, y: 0.5 };
    const r = webcamRect(s, layout, IDENT, true)!;
    expect(r.x + r.w / 2).toBeCloseTo(960, 6);
    expect(r.y + r.h / 2).toBeCloseTo(540, 6);
    s.webcam.customPosition = { x: 1, y: 0 };
    const e = webcamRect(s, layout, IDENT, true)!;
    expect(e.x + e.w).toBeCloseTo(1920, 6);
    expect(e.y).toBeCloseTo(0, 6);
  });
});

describe('background presets', () => {
  // DESIGN.md §6: refined low-saturation studio backdrops (+ two quiet tonal meshes).
  const REQUIRED = [
    'studio', 'paper', 'fog', 'sage', 'dune', 'clay', 'slate', 'ink', 'charcoal', 'forest-deep', 'ocean-deep',
    'sand-light', 'white', 'black', 'stone', 'dusk-muted', 'mist', 'linen',
  ];
  const colorsOf = (bg: ProjectSettings['background']): string[] =>
    bg.type === 'gradient' ? bg.stops.map((st) => st.color) : bg.type === 'mesh' ? bg.colors : bg.type === 'solid' ? [bg.color] : [];

  it('contains every required id exactly once, with valid colours', () => {
    const ids = BACKGROUND_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe('studio'); // the default leads the picker
    for (const id of REQUIRED) expect(getPreset(id), id).toBeDefined();
    expect(ids.length).toBeGreaterThanOrEqual(16);
    expect(ids.length).toBeLessThanOrEqual(22);
    for (const p of BACKGROUND_PRESETS) {
      expect(p.name.length).toBeGreaterThan(0);
      const bg = p.background;
      expect(bg.type === 'gradient' || bg.type === 'mesh').toBe(true);
      if (bg.type === 'gradient') {
        expect(bg.presetId).toBe(p.id);
        expect(bg.stops.length).toBeGreaterThanOrEqual(2);
        for (const st of bg.stops) expect(parseColor(st.color), st.color).not.toBeNull();
        expect(bg.stops.map((st) => st.pos)).toEqual([...bg.stops.map((st) => st.pos)].sort((a, b) => a - b));
      } else if (bg.type === 'mesh') {
        expect(bg.presetId).toBe(p.id);
        expect(bg.colors.length).toBeGreaterThanOrEqual(2);
        for (const c of bg.colors) expect(parseColor(c), c).not.toBeNull();
      }
    }
    // Soft tonal gradients, quiet meshes and solids (flat two-stop gradients that keep their presetId).
    expect(BACKGROUND_PRESETS.filter((p) => p.background.type === 'mesh').length).toBeGreaterThanOrEqual(2);
    expect(BACKGROUND_PRESETS.filter((p) => p.background.type === 'gradient' && isFlatGradient(p.background.stops)).length).toBeGreaterThanOrEqual(4);
  });

  it('is calm: no neon — every colour is low in chroma', () => {
    for (const p of BACKGROUND_PRESETS) {
      for (const c of colorsOf(p.background)) {
        const rgb = parseColor(c)!;
        const chroma = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
        expect(chroma, `${p.id} ${c}`).toBeLessThanOrEqual(80);
      }
    }
  });

  it('mesh blobs are deterministic and differ between presets', () => {
    const a = meshBlobs({ presetId: 'studio', colors: ['#000', '#f00', '#0f0'] });
    const b = meshBlobs({ presetId: 'studio', colors: ['#000', '#f00', '#0f0'] });
    const c = meshBlobs({ presetId: 'mist', colors: ['#000', '#f00', '#0f0'] });
    expect(a).toEqual(b);
    expect(a.length).toBe(2);
    expect(a.map((x) => x.x)).not.toEqual(c.map((x) => x.x));
    for (const blob of a) {
      expect(blob.rx).toBeGreaterThan(0.2);
      expect(Number.isFinite(blob.x) && Number.isFinite(blob.y)).toBe(true);
    }
    // Custom meshes (no curated layout) fall back to the procedural layout.
    const custom = meshBlobs({ colors: ['#000', '#f00', '#0f0', '#00f', '#ff0'] });
    expect(custom.length).toBe(4);
  });

  it('keeps rendering retired v1 mesh presets saved in old projects', () => {
    const legacy = meshBlobs({ presetId: 'glint', colors: ['#ffd3bf', '#ff9a6b', '#ff6f8e', '#a77bff', '#ffc59a', '#ff8fa3'] });
    expect(legacy.length).toBe(5);
    expect(legacy[0]).toMatchObject({ x: 0.08, y: 0.12, rx: 0.62, ry: 0.78, opacity: 0.95 });
  });

  it('backgroundToCss produces CSS for every kind', () => {
    expect(backgroundToCss({ type: 'gradient', angle: 90, stops: [{ color: '#000', pos: 0 }, { color: '#fff', pos: 1 }] })).toBe(
      'linear-gradient(90deg, #000 0%, #fff 100%)',
    );
    const mesh = backgroundToCss(getPreset('studio')!.background);
    expect(mesh.startsWith('radial-gradient(ellipse')).toBe(true);
    expect(mesh.endsWith('#c8c9cb')).toBe(true);
    expect(mesh).not.toContain('NaN');
    // Solid presets are flat gradients; their swatch is the plain colour.
    expect(backgroundToCss(getPreset('paper')!.background)).toBe('#f1efea');
    expect(backgroundToCss(getPreset('white')!.background)).toBe('#ffffff');
    expect(backgroundToCss({ type: 'solid', color: 'red' })).toBe('red');
    expect(backgroundToCss({ type: 'transparent' })).toContain('conic-gradient');
    expect(backgroundToCss({ type: 'image', mediaId: 'x', blur: 10, dim: 0.2 })).toContain('gradient');
    for (const p of BACKGROUND_PRESETS) expect(backgroundToCss(p.background)).not.toMatch(/NaN|undefined/);
  });

  it('has an English and a Russian name for every preset', () => {
    for (const p of BACKGROUND_PRESETS) {
      const key = `inspector.bg.preset.${p.id}`;
      expect(presetNames.en[key], key).toBeTruthy();
      expect(presetNames.ru[key], key).toBeTruthy();
    }
    expect(Object.keys(presetNames.ru).sort()).toEqual(Object.keys(presetNames.en).sort());
  });
});

describe('watermark tone', () => {
  it('uses the light plate on light backdrops and the dark plate on dark ones', () => {
    expect(watermarkTone(estimateLuminance(getPreset('studio')!.background))).toBe('light');
    expect(watermarkTone(estimateLuminance(getPreset('white')!.background))).toBe('light');
    expect(watermarkTone(estimateLuminance(getPreset('stone')!.background))).toBe('light');
    expect(watermarkTone(estimateLuminance(getPreset('ink')!.background))).toBe('dark');
    expect(watermarkTone(estimateLuminance(getPreset('slate')!.background))).toBe('dark');
    expect(watermarkTone(estimateLuminance(getPreset('dusk-muted')!.background))).toBe('dark');
    expect(watermarkTone(estimateLuminance({ type: 'transparent' }))).toBe('dark');
    expect(watermarkTone(estimateLuminance({ type: 'image', mediaId: 'x', blur: 0, dim: 0 }))).toBe('dark');
    expect(watermarkTone(NaN)).toBe('dark');
  });
});

/** A permissive fake 2D context: records calls, returns plausible values (Node has no canvas). */
function fakeCtx(): { ctx: Ctx2D; calls: string[] } {
  const calls: string[] = [];
  const state: Record<string | symbol, unknown> = { font: '10px sans-serif', filter: 'none', letterSpacing: '0px' };
  const gradient = { addColorStop: () => undefined };
  const special: Record<string, (...args: unknown[]) => unknown> = {
    measureText: (t: unknown) => ({ width: String(t).length * 8, actualBoundingBoxAscent: 7 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => ({}),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    createImageData: (w: unknown, h: unknown) => ({ data: new Uint8ClampedArray(Number(w) * Number(h) * 4) }),
  };
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (typeof prop === 'string' && prop in special) return (...a: unknown[]) => (calls.push(prop), special[prop](...a));
      if (prop in target) return target[prop];
      return (..._a: unknown[]) => {
        calls.push(String(prop));
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as Ctx2D;
  return { ctx, calls };
}

describe('Compositor.render (fake context smoke test)', () => {
  const overlay = (style: TextOverlay['style']): TextOverlay => ({
    id: style,
    start: 0,
    end: 2,
    text: 'Hello Glint — a fairly long overlay line that will need to wrap somewhere',
    style,
    position: { x: 0.5, y: 0.9 },
    size: 0.05,
    color: '#fff',
    background: 'rgba(0,0,0,0.6)',
  });

  it('renders every configuration without throwing', () => {
    const comp = new Compositor({ quality: 'export' });
    const frame = {} as CanvasImageSource;
    const bgs: ProjectSettings['background'][] = [
      getPreset('studio')!.background,
      getPreset('dune')!.background,
      getPreset('white')!.background,
      { type: 'mesh', presetId: 'glint', colors: ['#ffd3bf', '#ff9a6b', '#ff6f8e', '#a77bff'] },
      { type: 'solid', color: '#222' },
      { type: 'image', mediaId: 'a', blur: 20, dim: 0.3 },
      { type: 'transparent' },
    ];
    const chromes: WindowChrome[] = ['none', 'macos-light', 'macos-dark', 'browser-light', 'browser-dark'];
    for (const bg of bgs) {
      for (const chrome of chromes) {
        const s = settings({ background: bg, aspect: '16:9' }, { chrome, borderWidth: chrome === 'none' ? 0.004 : 0, chromeTitle: 'My app' });
        s.camera.motionBlur = true;
        const out = getOutputSize(s, SCREEN, 720);
        const layout: Layout = computeLayout(s, SCREEN, out);
        for (const camera of [IDENT, { ...cam(2, 0.8, 0.2, 1), velocity: 0.6 }, cam(5, 0, 1, 1)]) {
          for (const screen of [frame, null]) {
            const { ctx, calls } = fakeCtx();
            comp.render(
              ctx,
              s,
              { screen, screenSize: SCREEN, webcam: frame, webcamSize: { w: 640, h: 480 }, backgroundImage: frame, backgroundImageSize: { w: 800, h: 600 } },
              { camera, overlays: (['pill', 'caption', 'title', 'plain'] as const).map((st, i) => ({ overlay: overlay(st), appear: i / 3 })), time: 1 },
              layout,
            );
            expect(calls).toContain('drawImage');
            expect(calls[0]).toBe('save');
            expect(calls[calls.length - 1]).toBe('restore');
          }
        }
      }
    }
    comp.dispose();
  });

  it('ignores degenerate layouts and missing state', () => {
    const comp = new Compositor();
    const { ctx, calls } = fakeCtx();
    const s = settings();
    comp.render(ctx, s, { screen: null, screenSize: SCREEN }, { camera: IDENT, overlays: [], time: 0 }, computeLayout(s, SCREEN, { w: 0, h: 0 }));
    expect(calls.length).toBe(0);
    const layout = computeLayout(s, SCREEN, { w: 640, h: 360 });
    expect(() =>
      comp.render(ctx, s, { screen: null, screenSize: SCREEN }, undefined as unknown as Parameters<Compositor['render']>[3], layout),
    ).not.toThrow();
  });
});

describe('integration with core/camera.ts', async () => {
  const { cameraAt, viewportRect } = await import('../../src/core/camera');
  const s = settings({ aspect: '16:9' }, { chrome: 'browser-dark' });
  const layout = computeLayout(s, SCREEN, { w: 1920, h: 1080 });
  const zooms = [
    { id: 'a', start: 1, end: 4, scale: 2, focus: { x: 0.78, y: 0.25 }, mode: 'fixed' as const },
    { id: 'b', start: 6, end: 9, scale: 2.5, focus: { x: 0.22, y: 0.75 }, mode: 'fixed' as const },
  ];

  it('maps camera.viewportRect exactly onto layout.content at every instant', () => {
    for (let t = 0; t <= 10; t += 0.05) {
      const c = cameraAt(zooms, t, s.camera);
      const v = viewportRect(c);
      const r = cameraContentRect(layout, c);
      expect(r.x + v.x * r.w).toBeCloseTo(layout.content.x, 6);
      expect(r.y + v.y * r.h).toBeCloseTo(layout.content.y, 6);
      expect(v.w * r.w).toBeCloseTo(layout.content.w, 6);
      expect(v.h * r.h).toBeCloseTo(layout.content.h, 6);
    }
  });

  it('the webcam bubble shrinks with zoomAmount and is back to full size at rest', () => {
    const full = webcamRect(s, layout, cameraAt(zooms, 0, s.camera), true)!;
    const held = webcamRect(s, layout, cameraAt(zooms, 2.5, s.camera), true)!;
    expect(held.w).toBeCloseTo(full.w * 0.65, 6);
    expect(webcamRect(s, layout, cameraAt(zooms, 5, s.camera), true)!.w).toBeCloseTo(full.w, 6);
  });
});

describe('text halo (box-less styles)', () => {
  it('is dark under light ink and light under dark ink', async () => {
    const { haloColor } = await import('../../src/core/render/overlays');
    expect(haloColor('#ffffff', 0.5)).toBe('rgba(0,0,0,0.5)');
    expect(haloColor('#ffd36e', 0.5)).toBe('rgba(0,0,0,0.5)');
    expect(haloColor('#111118', 0.5)).toMatch(/^rgba\(255,255,255,0\.6\d*\)$/);
    expect(haloColor('not a colour', 0.45)).toBe('rgba(0,0,0,0.45)');
  });
});
