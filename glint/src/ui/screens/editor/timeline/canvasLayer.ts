/**
 * Windowed canvas: a canvas that lives inside the (very wide) scrolling content but only covers
 * the visible range plus some overscan. It moves with the content (so it never lags behind DOM
 * blocks while scrolling) and is redrawn when the viewport nears its edge, on zoom, on resize and
 * whenever the owner invalidates it. Draw callbacks receive a context already transformed to
 * content coordinates (CSS px), so they can draw at `view.x(t)` directly.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { TimelineView } from './view';

export interface CanvasWindow {
  /** Left edge of the drawn window in content px. */
  x: number;
  w: number;
  h: number;
  dpr: number;
}

export type DrawFn = (ctx: CanvasRenderingContext2D, win: CanvasWindow) => void;

export function useWindowedCanvas(
  view: TimelineView,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  height: number,
  draw: DrawFn,
): { invalidate: () => void; renderNow: () => void } {
  const drawRef = useRef(draw);
  const st = useRef({ x: 0, w: 0, dirty: true, raf: 0 });

  useLayoutEffect(() => {
    drawRef.current = draw;
  });

  const renderNow = useCallback(() => {
    const s = st.current;
    if (s.raf) {
      cancelAnimationFrame(s.raf);
      s.raf = 0;
    }
    const c = canvasRef.current;
    const vw = view.viewportWidth;
    if (!c || vw <= 0) return;
    const sl = view.scrollLeft;
    const cw = view.contentWidth();
    const x = Math.max(0, Math.floor(sl - vw * 0.5));
    const w = Math.max(1, Math.ceil(Math.min(cw, sl + vw * 1.5) - x));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(w * dpr));
    const H = Math.max(1, Math.round(height * dpr));
    if (c.width !== W) c.width = W;
    if (c.height !== H) c.height = H;
    c.style.width = `${w}px`;
    c.style.height = `${height}px`;
    c.style.transform = `translate3d(${x}px,0,0)`;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.setTransform(dpr, 0, 0, dpr, -x * dpr, 0);
    drawRef.current(ctx, { x, w, h: height, dpr });
    s.x = x;
    s.w = w;
    s.dirty = false;
  }, [canvasRef, height, view]);

  const invalidate = useCallback(() => {
    const s = st.current;
    s.dirty = true;
    if (!s.raf) s.raf = requestAnimationFrame(() => {
      s.raf = 0;
      renderNow();
    });
  }, [renderNow]);

  useEffect(() => {
    const s = st.current;
    const off = view.subscribe((why) => {
      if (why !== 'scroll') {
        renderNow();
        return;
      }
      const vw = view.viewportWidth;
      const sl = view.scrollLeft;
      const margin = vw * 0.2;
      const cw = view.contentWidth();
      const leftOk = s.x <= 0 || sl >= s.x + margin;
      const rightOk = s.x + s.w >= cw - 1 || sl + vw <= s.x + s.w - margin;
      if (s.dirty || !leftOk || !rightOk) renderNow();
    });
    renderNow();
    return () => {
      off();
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
    };
  }, [view, renderNow]);

  return { invalidate, renderNow };
}

const COLOR_VARS = {
  text3: '--tl-ruler-text',
  tick: '--tl-tick',
  tickMajor: '--tl-tick-major',
  clip: '--tl-clip',
  frameEmpty: '--tl-frame-empty',
  ghostEdge: '--tl-tick-major',
  wave: '--tl-wave',
  waveMuted: '--tl-wave-muted',
  waveBg: '--tl-wave-bg',
} as const;

export type CanvasColors = Record<keyof typeof COLOR_VARS | 'font' | 'mono', string>;

let colorCache: { theme: string; colors: CanvasColors } | null = null;

/**
 * Theme tokens resolved to concrete rgb() strings for canvas drawing (tokens may use var() and
 * color-mix(), which canvas cannot parse). Cached per theme; `el` must be inside `.tl`.
 */
export function readColors(el: Element | null): CanvasColors {
  const theme = document.documentElement.getAttribute('data-theme') ?? 'dark';
  if (colorCache && colorCache.theme === theme) return colorCache.colors;
  const host = el ?? document.body;
  const probe = document.createElement('span');
  probe.style.display = 'none';
  host.appendChild(probe);
  const out = {} as CanvasColors;
  for (const [k, v] of Object.entries(COLOR_VARS) as [keyof typeof COLOR_VARS, string][]) {
    probe.style.color = '';
    probe.style.color = `var(${v})`;
    out[k] = getComputedStyle(probe).color;
  }
  const hostStyle = getComputedStyle(host);
  out.font = hostStyle.getPropertyValue('--font-ui').trim() || 'system-ui, sans-serif';
  out.mono = hostStyle.getPropertyValue('--font-mono').trim() || 'ui-monospace, monospace';
  host.removeChild(probe);
  if (el) colorCache = { theme, colors: out };
  return out;
}
