/**
 * Menu: dropdown of actions anchored to a trigger. Full keyboard support (arrows, Home/End,
 * typeahead, Enter/Space, Escape/Tab), hover follows focus, danger + checkable items, shortcuts.
 */
import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Check } from 'lucide-react';
import { Portal } from './Portal';
import { Kbd } from './feedback';
import { firstBoxElement, useControllable } from './hooks';
import { useDismissableFloating, type CloseReason } from './floating';
import type { Align, Side } from './position';
import { cx } from './utils';

export interface MenuActionItem {
  type?: 'item';
  /** Stable key (falls back to index). */
  id?: string;
  label: ReactNode;
  icon?: ReactNode;
  /** Secondary line under the label. */
  description?: ReactNode;
  /** Displayed on the right, e.g. "Mod+D". Display only: bind the key yourself. */
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Renders as a checkable item (menuitemcheckbox) with a check mark. */
  checked?: boolean;
  /** Keep the menu open after selecting (toggles). */
  keepOpen?: boolean;
  onSelect: () => void;
}

export type MenuItem = MenuActionItem | { type: 'separator'; id?: string } | { type: 'label'; label: ReactNode; id?: string };

export interface MenuProps {
  trigger: ReactElement;
  items: ReadonlyArray<MenuItem>;
  side?: Side;
  align?: Align;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  'aria-label'?: string;
  className?: string;
}

const ITEM_SELECTOR = '[data-g-menuitem]:not([disabled])';

function isAction(i: MenuItem): i is MenuActionItem {
  return i.type === undefined || i.type === 'item';
}

export function Menu({
  trigger,
  items,
  side = 'bottom',
  align = 'start',
  open: openProp,
  onOpenChange,
  'aria-label': ariaLabel,
  className,
}: MenuProps) {
  const id = useId();
  const [open, setOpen] = useControllable(openProp, false, onOpenChange);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  /** Which item to focus once the panel mounts: keyboard opens focus an item, pointer opens the panel. */
  const focusOnOpen = useRef<'first' | 'last' | 'panel'>('panel');
  const typeahead = useRef({ text: '', at: 0 });
  const getAnchor = useCallback(() => firstBoxElement(wrapRef.current), []);

  const close = useCallback(
    (reason: CloseReason) => {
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
    placement: { side, align, offset: 6 },
  });

  const itemEls = () => Array.from(floatRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? []);

  useEffect(() => {
    if (!open) return;
    const els = itemEls();
    const target =
      focusOnOpen.current === 'first' ? els[0] : focusOnOpen.current === 'last' ? els[els.length - 1] : null;
    (target ?? floatRef.current)?.focus({ preventScroll: true });
  }, [open]);

  const openWith = (focus: 'first' | 'last' | 'panel') => {
    focusOnOpen.current = focus;
    setOpen(true);
  };

  const onTriggerClick = (e: MouseEvent) => {
    if (open) {
      setOpen(false);
      return;
    }
    // detail === 0 → activated from the keyboard (Enter/Space): focus the first item.
    openWith(e.detail === 0 ? 'first' : 'panel');
  };

  const onTriggerKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      openWith(e.key === 'ArrowDown' ? 'first' : 'last');
    }
  };

  const moveFocus = (dir: 1 | -1 | 'first' | 'last') => {
    const els = itemEls();
    if (!els.length) return;
    const cur = els.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (dir === 'first') next = 0;
    else if (dir === 'last') next = els.length - 1;
    else if (cur < 0) next = dir === 1 ? 0 : els.length - 1;
    else next = (cur + dir + els.length) % els.length;
    els[next].focus({ preventScroll: false });
  };

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveFocus(1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        moveFocus(-1);
        return;
      case 'Home':
        e.preventDefault();
        moveFocus('first');
        return;
      case 'End':
        e.preventDefault();
        moveFocus('last');
        return;
      case 'Tab':
        e.preventDefault();
        close('tab');
        return;
    }
    // Typeahead: jump to the next item whose text starts with the typed characters.
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
      const now = Date.now();
      const ta = typeahead.current;
      ta.text = now - ta.at > 600 ? e.key.toLowerCase() : ta.text + e.key.toLowerCase();
      ta.at = now;
      const els = itemEls();
      const cur = els.indexOf(document.activeElement as HTMLElement);
      for (let k = 1; k <= els.length; k++) {
        const el = els[(cur + k + els.length) % els.length];
        if ((el.textContent ?? '').trim().toLowerCase().startsWith(ta.text)) {
          el.focus();
          break;
        }
      }
    }
  };

  const triggerEl = isValidElement(trigger)
    ? cloneElement(trigger as ReactElement<Record<string, unknown>>, {
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? id : undefined,
      })
    : trigger;

  return (
    <>
      <span ref={wrapRef} className="g-contents" onClick={onTriggerClick} onKeyDown={onTriggerKeyDown}>
        {triggerEl}
      </span>
      {mounted && (
        <Portal>
          <div
            ref={floatRef}
            id={id}
            role="menu"
            aria-label={ariaLabel}
            tabIndex={-1}
            data-g-layer=""
            data-state={closing ? 'closed' : 'open'}
            className={cx('g-menu', className)}
            onKeyDown={onMenuKeyDown}
          >
            {items.map((item, i) => renderItem(item, i, close))}
          </div>
        </Portal>
      )}
    </>
  );
}

function renderItem(item: MenuItem, i: number, close: (r: CloseReason) => void) {
  const key = item.id ?? i;
  if (item.type === 'separator') return <div key={key} role="separator" className="g-menu__sep" />;
  if (item.type === 'label')
    return (
      <div key={key} role="presentation" className="g-menu__label">
        {item.label}
      </div>
    );
  if (!isAction(item)) return null;
  const checkable = item.checked !== undefined;
  return (
    <button
      key={key}
      type="button"
      role={checkable ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={checkable ? item.checked : undefined}
      tabIndex={-1}
      data-g-menuitem=""
      disabled={item.disabled}
      className={cx('g-menu__item', item.danger && 'is-danger', checkable && 'is-checkable')}
      onPointerMove={(e) => {
        if (document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true });
      }}
      onPointerLeave={(e) => {
        if (document.activeElement === e.currentTarget) e.currentTarget.closest<HTMLElement>('[role="menu"]')?.focus({ preventScroll: true });
      }}
      onClick={() => {
        if (!item.keepOpen) close('select');
        item.onSelect();
      }}
    >
      {checkable ? (
        <span className="g-menu__check">{item.checked && <Check size={14} strokeWidth={2.5} />}</span>
      ) : (
        item.icon && <span className="g-menu__icon">{item.icon}</span>
      )}
      <span className="g-menu__text">
        <span className="g-menu__item-label">{item.label}</span>
        {item.description && <span className="g-menu__desc">{item.description}</span>}
      </span>
      {item.shortcut && <Kbd shortcut={item.shortcut} size="sm" className="g-menu__kbd" />}
    </button>
  );
}
