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

/** Reads the theme tokens a canvas needs (re-read on each draw: cheap, follows theme switches). */
export function readColors(el: Element | null): Record<string, string> {
  const cs = el ? getComputedStyle(el) : null;
  const v = (name: string, fallback: string) => (cs?.getPropertyValue(name).trim() || fallback);
  return {
    text2: v('--text-2', '#a1a1b5'),
    text3: v('--text-3', '#6b6b80'),
    border: v('--border', 'rgba(255,255,255,0.08)'),
    borderStrong: v('--border-strong', 'rgba(255,255,255,0.14)'),
    surface2: v('--surface-2', '#17171f'),
    surface3: v('--surface-3', '#1e1e28'),
    surface4: v('--surface-4', '#262632'),
    accent: v('--accent', '#ff7a59'),
    wave: v('--tl-wave', 'rgba(255,255,255,0.62)'),
    waveMuted: v('--tl-wave-muted', 'rgba(255,255,255,0.2)'),
    waveBg: v('--tl-wave-bg', 'rgba(0,0,0,0.38)'),
    font: v('--font-sans', 'system-ui, sans-serif'),
  };
}
