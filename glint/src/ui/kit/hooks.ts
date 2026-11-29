/**
 * React hooks shared by kit components: presence (exit animations), floating placement, focus trap,
 * scroll lock, layer registration, controllable state and sliding indicators.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { computePlacement, type PlacementOptions } from './position';
import { pushLayer } from './layers';

export const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/** Ref that always holds the latest value (for stable callbacks reading fresh props). */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useIsoLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Keeps an element mounted for `exitMs` after `open` turns false so its exit animation can play.
 * Uses the "derive state during render" pattern so `closing` is true in the very render where
 * `open` flips (no frame where the element disappears abruptly).
 */
export function usePresence(open: boolean, exitMs = 160): { mounted: boolean; closing: boolean } {
  const [closing, setClosing] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    setClosing(!open);
  }
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => setClosing(false), prefersReducedMotion() ? 0 : exitMs);
    return () => clearTimeout(t);
  }, [closing, exitMs]);
  return { mounted: open || closing, closing: !open && closing };
}

/** Value that is either controlled (value !== undefined) or internal, with one onChange. */
export function useControllable<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (v: T) => void,
): [T, (v: T) => void] {
  const [inner, setInner] = useState(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? value : inner;
  const onChangeRef = useLatest(onChange);
  const set = useCallback(
    (v: T) => {
      if (!controlled) setInner(v);
      onChangeRef.current?.(v);
    },
    [controlled, onChangeRef],
  );
  return [current, set];
}

/** First descendant that actually has a box (skips `display: contents` wrappers marked .g-contents). */
export function firstBoxElement(wrapper: Element | null): Element | null {
  let el = wrapper?.firstElementChild ?? null;
  while (el && el.classList.contains('g-contents')) el = el.firstElementChild;
  return el;
}

export interface FloatingOptions extends PlacementOptions {
  /** Make the floating box at least as wide as the anchor (selects, combo menus). */
  matchWidth?: boolean;
}

/**
 * Positions `floatingRef` (position: fixed) next to the anchor while `open`, writing left/top straight
 * to the element (no React re-render per scroll frame). Re-measures on scroll (any ancestor, capture),
 * resize and size changes of either element; updates are coalesced to one per animation frame.
 * Sets `data-side` on the floating element so CSS can pick the animation origin.
 */
export function useFloating(
  open: boolean,
  getAnchor: () => Element | null,
  floatingRef: RefObject<HTMLElement | null>,
  opts: FloatingOptions,
): void {
  const getAnchorRef = useLatest(getAnchor);
  const { side, align, offset, padding, matchWidth } = opts;
  useIsoLayoutEffect(() => {
    if (!open) return;
    const f = floatingRef.current;
    if (!f) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const a = getAnchorRef.current();
      if (!a || !f.isConnected) return;
      const r = a.getBoundingClientRect();
      if (matchWidth) f.style.minWidth = `${Math.round(r.width)}px`;
      const p = computePlacement(
        { left: r.left, top: r.top, width: r.width, height: r.height },
        { width: f.offsetWidth, height: f.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
        { side, align, offset, padding },
      );
      f.style.left = `${p.x}px`;
      f.style.top = `${p.y}px`;
      f.style.setProperty('--g-float-max-h', `${p.maxHeight}px`);
      if (f.dataset.side !== p.side) f.dataset.side = p.side;
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    ro?.observe(f);
    const a = getAnchorRef.current();
    if (a) ro?.observe(a);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
    };
  }, [open, side, align, offset, padding, matchWidth, floatingRef, getAnchorRef]);
}

export interface LayerHandlers {
  getElements: () => ReadonlyArray<Element | null | undefined>;
  onEscape?: () => void;
  onOutsidePress?: (e: PointerEvent) => void;
}

/** Registers a dismissable layer in the global stack while `open` (see layers.ts). */
export function useLayer(open: boolean, handlers: LayerHandlers): void {
  const ref = useLatest(handlers);
  useEffect(() => {
    if (!open) return;
    return pushLayer({
      getElements: () => ref.current.getElements(),
      onEscape: () => ref.current.onEscape?.(),
      onOutsidePress: (e) => ref.current.onOutsidePress?.(e),
    });
  }, [open, ref]);
}

const TABBABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

/** Visible, non-inert tabbable descendants in DOM order. */
export function getTabbables(root: Element): HTMLElement[] {
  const out: HTMLElement[] = [];
  root.querySelectorAll<HTMLElement>(TABBABLE).forEach((el) => {
    if (el.tabIndex < 0) return;
    if (el.closest('[inert]')) return;
    if (!el.getClientRects().length) return;
    out.push(el);
  });
  return out;
}

const trapStack: Array<RefObject<HTMLElement | null>> = [];

export interface FocusTrapOptions {
  /** Element to focus on open. Default: [data-autofocus] inside, else the container itself. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Return focus to the previously focused element on close (default true). */
  restoreFocus?: boolean;
}

/**
 * Keeps keyboard focus inside `containerRef` while active: Tab/Shift+Tab wrap around, and focus that
 * escapes (e.g. a click on the backdrop) is pulled back. Restores the previous focus on deactivate.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  opts: FocusTrapOptions = {},
): void {
  const optsRef = useLatest(opts);
  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    trapStack.push(containerRef);

    // Respect autoFocus that React already applied inside the container.
    if (!container.contains(document.activeElement)) {
      const target =
        optsRef.current.initialFocus?.current ??
        container.querySelector<HTMLElement>('[data-autofocus]') ??
        container;
      target.focus({ preventScroll: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || trapStack[trapStack.length - 1] !== containerRef) return;
      const tabbables = getTabbables(container);
      if (!tabbables.length) {
        e.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const first = tabbables[0];
      const last = tabbables[tabbables.length - 1];
      const activeEl = document.activeElement;
      if (e.shiftKey && (activeEl === first || activeEl === container || !container.contains(activeEl))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (activeEl === last || !container.contains(activeEl))) {
        e.preventDefault();
        first.focus();
      }
    };
    const onFocusIn = (e: FocusEvent) => {
      if (trapStack[trapStack.length - 1] !== containerRef) return;
      const t = e.target;
      // Floating layers (menus/popovers/tooltips) are portaled outside but logically belong here.
      if (t instanceof Element && (container.contains(t) || t.closest('[data-g-layer]'))) return;
      container.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn);
      const i = trapStack.lastIndexOf(containerRef);
      if (i >= 0) trapStack.splice(i, 1);
      if (optsRef.current.restoreFocus !== false && previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active, containerRef, optsRef]);
}

let scrollLocks = 0;
let savedOverflow = '';
let savedPadding = '';

/** Locks page scroll while active (ref-counted so nested modals work). */
export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const html = document.documentElement;
    if (scrollLocks++ === 0) {
      const gutter = window.innerWidth - html.clientWidth;
      savedOverflow = html.style.overflow;
      savedPadding = html.style.paddingRight;
      html.style.overflow = 'hidden';
      if (gutter > 0) html.style.paddingRight = `${gutter}px`;
    }
    return () => {
      if (--scrollLocks === 0) {
        html.style.overflow = savedOverflow;
        html.style.paddingRight = savedPadding;
      }
    };
  }, [active]);
}

/**
 * Sliding selection indicator (Segmented, Tabs): measures the element matching `selector` inside the
 * container and writes --g-ind-x / --g-ind-w / --g-ind-y / --g-ind-h on the container. `data-ready`
 * is set after the first measurement so the indicator does not animate in from 0 on mount.
 */
export function useIndicator(
  containerRef: RefObject<HTMLElement | null>,
  selector: string,
  key: unknown,
): void {
  useIsoLayoutEffect(() => {
    const c = containerRef.current;
    if (!c) return;
    const measure = () => {
      const el = c.querySelector<HTMLElement>(selector);
      if (!el) {
        c.style.setProperty('--g-ind-w', '0px');
        return;
      }
      c.style.setProperty('--g-ind-x', `${el.offsetLeft}px`);
      c.style.setProperty('--g-ind-y', `${el.offsetTop}px`);
      c.style.setProperty('--g-ind-w', `${el.offsetWidth}px`);
      c.style.setProperty('--g-ind-h', `${el.offsetHeight}px`);
    };
    measure();
    // Enable transitions only after the first paint with correct values.
    const raf = requestAnimationFrame(() => {
      c.dataset.ready = 'true';
    });
    // Watch the items too, not just the container: content-sized items reflow on their own when a
    // label changes (locale switch, web font swap) while the container keeps its width.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(c);
    for (const item of Array.from(c.children)) {
      if (item.getAttribute('aria-hidden') !== 'true') ro?.observe(item);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [containerRef, selector, key]);
}
