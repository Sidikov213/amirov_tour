/** <ToastHost/>: renders the toast queue (bottom-center stack). Mount once at the app root. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { useT } from '../../i18n';
import { Portal } from './Portal';
import { dismissToast, getToasts, showToast, subscribeToasts, type ToastItem, type ToastKind, type ToastOptions } from './toastStore';
import type { ReactNode } from 'react';
import { cx } from './utils';

type ToastFn = {
  (message: ReactNode, opts?: ToastOptions): string;
  info: (message: ReactNode, opts?: Omit<ToastOptions, 'kind'>) => string;
  success: (message: ReactNode, opts?: Omit<ToastOptions, 'kind'>) => string;
  warning: (message: ReactNode, opts?: Omit<ToastOptions, 'kind'>) => string;
  error: (message: ReactNode, opts?: Omit<ToastOptions, 'kind'>) => string;
  dismiss: (id?: string) => void;
};

/**
 * Show a toast from anywhere: toast('Saved'), toast.error('Export failed', { action: { label, onClick } }).
 * Returns the id; pass `{ id }` again to update the same toast in place.
 */
export const toast: ToastFn = Object.assign((message: ReactNode, opts?: ToastOptions) => showToast(message, opts), {
  info: (m: ReactNode, o?: Omit<ToastOptions, 'kind'>) => showToast(m, { ...o, kind: 'info' }),
  success: (m: ReactNode, o?: Omit<ToastOptions, 'kind'>) => showToast(m, { ...o, kind: 'success' }),
  warning: (m: ReactNode, o?: Omit<ToastOptions, 'kind'>) => showToast(m, { ...o, kind: 'warning' }),
  error: (m: ReactNode, o?: Omit<ToastOptions, 'kind'>) => showToast(m, { ...o, kind: 'error' }),
  dismiss: (id?: string) => dismissToast(id),
});

const ICONS: Record<ToastKind, ReactNode> = {
  info: <Info size={16} />,
  success: <CircleCheck size={16} />,
  warning: <TriangleAlert size={16} />,
  error: <CircleAlert size={16} />,
};

export function ToastHost() {
  const t = useT();
  const items = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const [hovered, setHovered] = useState(false);
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Leaving hover state when the last toast disappears under the pointer.
  useEffect(() => {
    if (!items.length) setHovered(false);
  }, [items.length]);

  return (
    <Portal>
      <section className="g-toasts" aria-label={t('common.notifications')}>
        <ol
          className="g-toasts__list"
          aria-live="polite"
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
        >
          {items.map((item) => (
            <ToastView key={item.id} item={item} paused={hovered || hidden} closeLabel={t('common.dismiss')} />
          ))}
        </ol>
      </section>
    </Portal>
  );
}

function ToastView({ item, paused, closeLabel }: { item: ToastItem; paused: boolean; closeLabel: string }) {
  const remaining = useRef(item.duration);

  // A new version (update in place) restarts the countdown. Declared before the timer effect so it
  // runs first in the same commit.
  useEffect(() => {
    remaining.current = item.duration;
  }, [item.version, item.duration]);

  useEffect(() => {
    if (item.leaving || paused || !Number.isFinite(item.duration) || item.duration <= 0) return;
    const start = Date.now();
    const timer = setTimeout(() => dismissToast(item.id), Math.max(0, remaining.current));
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - start;
    };
  }, [item.id, item.version, item.leaving, item.duration, paused]);

  return (
    <li
      className={cx('g-toast-slot', item.leaving && 'is-leaving')}
      role={item.kind === 'error' ? 'alert' : 'status'}
    >
      <div className={cx('g-toast', `g-toast--${item.kind}`)}>
        <span className="g-toast__icon" aria-hidden="true">
          {ICONS[item.kind]}
        </span>
        <div className="g-toast__body">
          <div className="g-toast__msg">{item.message}</div>
          {item.description && <div className="g-toast__desc">{item.description}</div>}
        </div>
        {item.action && (
          <button
            type="button"
            className="g-toast__action"
            onClick={() => {
              item.action?.onClick();
              dismissToast(item.id);
            }}
          >
            {item.action.label}
          </button>
        )}
        <button type="button" className="g-toast__close" aria-label={closeLabel} onClick={() => dismissToast(item.id)}>
          <X size={14} />
        </button>
      </div>
    </li>
  );
}
