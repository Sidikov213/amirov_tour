/**
 * Tooltip: wraps one child, shows after `delay` on hover and immediately on keyboard focus.
 * Once one tooltip has been shown, neighbours open instantly for a short window (toolbar scanning).
 */
import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Portal } from './Portal';
import { Kbd } from './feedback';
import { firstBoxElement, useFloating, usePresence } from './hooks';
import type { Align, Side } from './position';
import { cx } from './utils';

export interface TooltipProps {
  content: ReactNode;
  /** A single element (button, icon…). Its props are preserved. */
  children: ReactElement;
  side?: Side;
  align?: Align;
  /** Hover delay in ms (default 400). Keyboard focus shows immediately. */
  delay?: number;
  /** Optional keyboard shortcut rendered as keycaps ("Mod+Z"). */
  shortcut?: string;
  disabled?: boolean;
  /**
   * Link the tooltip to the child via aria-describedby (default true). Set false when the child's
   * accessible name already equals the tooltip text (IconButton) to avoid double announcements.
   */
  describeChild?: boolean;
  className?: string;
}

/** Window after a tooltip hides during which the next one opens without delay. */
const SKIP_DELAY_MS = 350;
let lastHiddenAt = 0;
let openCount = 0;

export function Tooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  delay = 400,
  shortcut,
  disabled,
  describeChild = true,
  className,
}: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const suppressed = useRef(false);
  const { mounted, closing } = usePresence(open, 100);
  const enabled = !disabled && content != null && content !== '' && content !== false;

  useFloating(mounted, () => firstBoxElement(wrapRef.current), floatRef, { side, align, offset: 8 });

  useEffect(() => {
    if (!open) return;
    openCount++;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      openCount--;
      lastHiddenAt = Date.now();
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!enabled) setOpen(false);
  }, [enabled]);

  if (!enabled) return children;

  const show = (immediate: boolean) => {
    clearTimeout(timer.current);
    if (suppressed.current) return;
    if (immediate || openCount > 0 || Date.now() - lastHiddenAt < SKIP_DELAY_MS) setOpen(true);
    else timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };

  const child =
    describeChild && isValidElement<{ 'aria-describedby'?: string }>(children)
      ? cloneElement(children, { 'aria-describedby': open ? id : children.props['aria-describedby'] })
      : children;

  return (
    <>
      <span
        ref={wrapRef}
        className="g-contents"
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch') show(false);
        }}
        onPointerLeave={() => {
          suppressed.current = false;
          hide();
        }}
        onPointerDown={() => {
          // Clicking means the user knows what the control does; don't pop the tooltip over the result.
          suppressed.current = true;
          hide();
        }}
        onFocus={(e) => {
          if (e.target instanceof Element && e.target.matches(':focus-visible')) show(true);
        }}
        onBlur={hide}
      >
        {child}
      </span>
      {mounted && (
        <Portal>
          <div
            ref={floatRef}
            id={id}
            role="tooltip"
            data-g-layer=""
            className={cx('g-tooltip', className)}
            data-state={closing ? 'closed' : 'open'}
          >
            <span className="g-tooltip__text">{content}</span>
            {shortcut && <Kbd shortcut={shortcut} size="sm" className="g-tooltip__kbd" />}
          </div>
        </Portal>
      )}
    </>
  );
}
