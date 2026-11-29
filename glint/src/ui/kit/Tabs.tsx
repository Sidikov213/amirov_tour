/** Tabs (tablist with sliding indicator, automatic activation) + TabPanel wired by idPrefix. */
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useIndicator } from './hooks';
import { cx } from './utils';

export interface TabItem<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  /** Small trailing content (count Badge). */
  badge?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string> {
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  /** 'line' = underline indicator (default), 'pill' = filled pill like Segmented. */
  variant?: 'line' | 'pill';
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  /** Links tabs to <TabPanel idPrefix={…}> via aria-controls / aria-labelledby. */
  idPrefix?: string;
  'aria-label'?: string;
  className?: string;
}

export function tabId(prefix: string, value: string): string {
  return `${prefix}-tab-${value}`;
}

export function panelId(prefix: string, value: string): string {
  return `${prefix}-panel-${value}`;
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  variant = 'line',
  size = 'md',
  fullWidth,
  idPrefix,
  'aria-label': ariaLabel,
  className,
}: TabsProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const activeIndex = items.findIndex((i) => i.value === value);
  useIndicator(ref, '[aria-selected="true"]', `${activeIndex}:${items.length}`);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = items.length;
    if (!n) return;
    const cur = activeIndex < 0 ? 0 : activeIndex;
    const step = (from: number, dir: 1 | -1) => {
      for (let k = 1; k <= n; k++) {
        const i = (from + dir * k + n) % n;
        if (!items[i].disabled) return i;
      }
      return from;
    };
    let next = -1;
    if (e.key === 'ArrowRight') next = step(cur, 1);
    else if (e.key === 'ArrowLeft') next = step(cur, -1);
    else if (e.key === 'Home') next = step(-1, 1);
    else if (e.key === 'End') next = step(n, -1);
    if (next < 0) return;
    e.preventDefault();
    onChange(items[next].value);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div
      ref={ref}
      role="tablist"
      aria-label={ariaLabel}
      className={cx('g-tabs', `g-tabs--${variant}`, `g-tabs--${size}`, fullWidth && 'g-tabs--full', className)}
      onKeyDown={onKeyDown}
    >
      <span className="g-tabs__indicator" aria-hidden="true" />
      {items.map((it, i) => {
        const selected = i === activeIndex;
        return (
          <button
            key={it.value}
            type="button"
            role="tab"
            id={idPrefix ? tabId(idPrefix, it.value) : undefined}
            aria-controls={idPrefix ? panelId(idPrefix, it.value) : undefined}
            aria-selected={selected}
            tabIndex={selected || (activeIndex < 0 && i === 0) ? 0 : -1}
            disabled={it.disabled}
            className={cx('g-tabs__tab', selected && 'is-selected')}
            onClick={() => onChange(it.value)}
          >
            {it.icon && <span className="g-tabs__icon">{it.icon}</span>}
            <span className="g-tabs__label">{it.label}</span>
            {it.badge != null && <span className="g-tabs__badge">{it.badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps {
  idPrefix: string;
  value: string;
  /** Only the active panel is rendered (keeps hidden inspectors from doing work). */
  active: boolean;
  children: ReactNode;
  className?: string;
}

export function TabPanel({ idPrefix, value, active, children, className }: TabPanelProps) {
  if (!active) return null;
  return (
    <div
      role="tabpanel"
      id={panelId(idPrefix, value)}
      aria-labelledby={tabId(idPrefix, value)}
      tabIndex={0}
      className={cx('g-tabpanel', className)}
    >
      {children}
    </div>
  );
}
