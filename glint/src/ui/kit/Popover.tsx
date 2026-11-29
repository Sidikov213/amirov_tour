/**
 * Popover: generic anchor-positioned panel. Either pass `trigger` (click toggles, aria wired for you)
 * or control it with `open` + `anchorRef`. Closes on Escape / outside press and returns focus.
 */
import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { Portal } from './Portal';
import { firstBoxElement, getTabbables, useControllable } from './hooks';
import { useDismissableFloating, type CloseReason } from './floating';
import type { Align, Side } from './position';
import { cx } from './utils';

export interface PopoverProps {
  /** Clickable element that toggles the popover. */
  trigger?: ReactElement;
  /** External anchor (when there is no trigger, e.g. a canvas selection). */
  anchorRef?: RefObject<Element | null>;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: Side;
  align?: Align;
  offset?: number;
  /** At least as wide as the anchor. */
  matchWidth?: boolean;
  /** Content, or a render function receiving `close`. */
  children: ReactNode | ((close: () => void) => ReactNode);
  /** Move focus into the popover when it opens (default true). */
  autoFocus?: boolean;
  closeOnOutside?: boolean;
  /** Remove default padding (custom content like color grids). */
  flush?: boolean;
  'aria-label'?: string;
  className?: string;
}

export function Popover({
  trigger,
  anchorRef,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  side = 'bottom',
  align = 'center',
  offset = 8,
  matchWidth,
  children,
  autoFocus = true,
  closeOnOutside = true,
  flush,
  'aria-label': ariaLabel,
  className,
}: PopoverProps) {
  const id = useId();
  const [open, setOpen] = useControllable(openProp, defaultOpen, onOpenChange);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const getAnchor = useCallback(
    () => (anchorRef ? anchorRef.current : firstBoxElement(wrapRef.current)),
    [anchorRef],
  );

  const close = useCallback(
    (reason: CloseReason = 'select') => {
      setOpen(false);
      if (reason !== 'outside') {
        const a = getAnchor();
        if (a instanceof HTMLElement) a.focus({ preventScroll: true });
      }
    },
    [setOpen, getAnchor],
  );

  const { mounted, closing } = useDismissableFloating({
    open,
    onClose: close,
    getAnchor,
    floatRef,
    placement: { side, align, offset, matchWidth },
    closeOnOutside,
  });

  /** Keyboard opens move focus to the first control; pointer opens focus the panel (no stray ring). */
  const openedByKeyboard = useRef(false);

  useEffect(() => {
    if (!open || !autoFocus) return;
    const f = floatRef.current;
    if (!f) return;
    const explicit = f.querySelector<HTMLElement>('[data-autofocus]');
    const target = explicit ?? (openedByKeyboard.current || !trigger ? getTabbables(f)[0] : null) ?? f;
    target.focus({ preventScroll: true });
  }, [open, autoFocus, trigger]);

  const triggerEl =
    trigger && isValidElement(trigger)
      ? cloneElement(trigger as ReactElement<Record<string, unknown>>, {
          'aria-expanded': open,
          'aria-haspopup': 'dialog',
          'aria-controls': open ? id : undefined,
        })
      : null;

  return (
    <>
      {triggerEl && (
        <span
          ref={wrapRef}
          className="g-contents"
          onClick={(e) => {
            // detail === 0 → activated with Enter/Space.
            openedByKeyboard.current = e.detail === 0;
            setOpen(!open);
          }}
        >
          {triggerEl}
        </span>
      )}
      {mounted && (
        <Portal>
          <div
            ref={floatRef}
            id={id}
            role="dialog"
            aria-label={ariaLabel}
            tabIndex={-1}
            data-g-layer=""
            data-state={closing ? 'closed' : 'open'}
            className={cx('g-popover', flush && 'g-popover--flush', className)}
          >
            {typeof children === 'function' ? children(() => close('select')) : children}
          </div>
        </Portal>
      )}
    </>
  );
}
