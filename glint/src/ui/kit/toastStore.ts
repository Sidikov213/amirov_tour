/**
 * Framework-free toast queue. `toast()` can be called from anywhere (stores, exporters, event handlers);
 * <ToastHost/> subscribes and renders. Kept separate from React so it is unit-testable in node.
 */
import type { ReactNode } from 'react';

export type ToastKind = 'info' | 'success' | 'error' | 'warning';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  kind?: ToastKind;
  /** Secondary line under the message. */
  description?: ReactNode;
  action?: ToastAction;
  /** Auto-dismiss after ms. 0 / Infinity = sticky. Default: 4s (6s for errors or with an action). */
  duration?: number;
  /** Re-using an id updates that toast in place (e.g. "Exporting…" → "Exported"). */
  id?: string;
}

export interface ToastItem {
  id: string;
  message: ReactNode;
  description?: ReactNode;
  kind: ToastKind;
  action?: ToastAction;
  duration: number;
  /** Bumped on every update so the host restarts the auto-dismiss timer. */
  version: number;
  /** True while the exit animation plays. */
  leaving: boolean;
}

/** Visible toasts at most; older ones are dismissed when the stack overflows. */
export const MAX_TOASTS = 4;
/** Exit animation length (ms) before a dismissed toast is removed from the list. */
export const TOAST_EXIT_MS = 200;

type Listener = () => void;

let items: ToastItem[] = [];
const listeners = new Set<Listener>();
let seq = 0;
const removalTimers = new Map<string, ReturnType<typeof setTimeout>>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

function defaultDuration(kind: ToastKind, hasAction: boolean): number {
  return kind === 'error' || hasAction ? 6000 : 4000;
}

export function subscribeToasts(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Snapshot for useSyncExternalStore: the array identity changes only when something changed. */
export function getToasts(): readonly ToastItem[] {
  return items;
}

function scheduleRemoval(id: string): void {
  if (removalTimers.has(id)) return;
  removalTimers.set(
    id,
    setTimeout(() => {
      removalTimers.delete(id);
      items = items.filter((t) => t.id !== id);
      emit();
    }, TOAST_EXIT_MS),
  );
}

/** Starts the exit animation of one toast (or all when id is omitted). */
export function dismissToast(id?: string): void {
  let changed = false;
  items = items.map((t) => {
    if ((id === undefined || t.id === id) && !t.leaving) {
      changed = true;
      scheduleRemoval(t.id);
      return { ...t, leaving: true };
    }
    return t;
  });
  if (changed) emit();
}

/** Shows (or updates) a toast and returns its id. */
export function showToast(message: ReactNode, opts: ToastOptions = {}): string {
  const kind = opts.kind ?? 'info';
  const duration = opts.duration ?? defaultDuration(kind, !!opts.action);
  const existing = opts.id ? items.find((t) => t.id === opts.id) : undefined;
  if (existing) {
    const timer = removalTimers.get(existing.id);
    if (timer) {
      clearTimeout(timer);
      removalTimers.delete(existing.id);
    }
    const updated: ToastItem = {
      ...existing,
      message,
      description: opts.description,
      kind,
      action: opts.action,
      duration,
      version: existing.version + 1,
      leaving: false,
    };
    items = items.map((t) => (t.id === existing.id ? updated : t));
    emit();
    return existing.id;
  }
  const id = opts.id ?? `t${++seq}`;
  const item: ToastItem = {
    id,
    message,
    description: opts.description,
    kind,
    action: opts.action,
    duration,
    version: 0,
    leaving: false,
  };
  items = [...items, item];
  // Overflow: retire the oldest live toasts so at most MAX_TOASTS stay on screen.
  const live = items.filter((t) => !t.leaving);
  const overflow = live.length - MAX_TOASTS;
  if (overflow > 0) {
    const retire = new Set(live.slice(0, overflow).map((t) => t.id));
    items = items.map((t) => {
      if (!retire.has(t.id)) return t;
      scheduleRemoval(t.id);
      return { ...t, leaving: true };
    });
  }
  emit();
  return id;
}

/** Test helper: drop everything synchronously. */
export function resetToasts(): void {
  removalTimers.forEach((t) => clearTimeout(t));
  removalTimers.clear();
  items = [];
  seq = 0;
  emit();
}
