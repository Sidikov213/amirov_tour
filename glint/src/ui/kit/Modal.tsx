/**
 * Modal dialog: portal, focus trap, Escape, outside press (backdrop), scroll lock,
 * enter/exit animation. Content scrolls inside the panel when taller than the viewport.
 */
import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';
import { useT } from '../../i18n';
import { Portal } from './Portal';
import { IconButton } from './Button';
import { useFocusTrap, useLatest, useLayer, usePresence, useScrollLock } from './hooks';
import { cx } from './utils';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  /** Secondary text under the title (also wired as aria-describedby). */
  description?: ReactNode;
  children?: ReactNode;
  /** Action row, right-aligned (Buttons). */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  hideCloseButton?: boolean;
  /** Element to focus on open (default: [data-autofocus] / autoFocus inside, else the panel). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Accessible name when there is no visible title. */
  'aria-label'?: string;
  className?: string;
}

const EXIT_MS = 180;

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true,
  closeOnEscape = true,
  hideCloseButton,
  initialFocusRef,
  'aria-label': ariaLabel,
  className,
}: ModalProps) {
  const t = useT();
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const { mounted, closing } = usePresence(open, EXIT_MS);
  const onCloseRef = useLatest(onClose);

  useScrollLock(open);
  useFocusTrap(panelRef, open && mounted, { initialFocus: initialFocusRef });
  useLayer(open, {
    getElements: () => [panelRef.current],
    onEscape: () => {
      if (closeOnEscape) onCloseRef.current();
    },
    onOutsidePress: (e) => {
      // Only primary-button presses on the backdrop close (not right-click, not scrollbar drags).
      if (closeOnBackdrop && e.button === 0) onCloseRef.current();
    },
  });

  if (!mounted) return null;
  const state = closing ? 'closed' : 'open';
  return (
    <Portal>
      <div className="g-modal-root" data-state={state}>
        <div className="g-modal__backdrop" aria-hidden="true" />
        <div className="g-modal__viewport">
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? `${id}-title` : undefined}
            aria-label={title ? undefined : ariaLabel}
            aria-describedby={description ? `${id}-desc` : undefined}
            tabIndex={-1}
            className={cx('g-modal', `g-modal--${size}`, className)}
            data-state={state}
          >
            {(title || !hideCloseButton) && (
              <header className={cx('g-modal__header', !title && 'g-modal__header--bare')}>
                <div className="g-modal__titles">
                  {title && (
                    <h2 id={`${id}-title`} className="g-modal__title">
                      {title}
                    </h2>
                  )}
                  {description && (
                    <p id={`${id}-desc`} className="g-modal__desc">
                      {description}
                    </p>
                  )}
                </div>
                {!hideCloseButton && (
                  <IconButton
                    icon={<X size={16} />}
                    label={t('common.close')}
                    tooltip={false}
                    size="sm"
                    className="g-modal__close"
                    onClick={() => onCloseRef.current()}
                  />
                )}
              </header>
            )}
            {children != null && <div className="g-modal__body">{children}</div>}
            {footer && <footer className="g-modal__footer">{footer}</footer>}
          </div>
        </div>
      </div>
    </Portal>
  );
}
