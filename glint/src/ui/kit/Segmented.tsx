/** Segmented control (radiogroup) with a sliding selection pill and roving-tabindex keyboard nav. */
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Tooltip } from './Tooltip';
import { useIndicator } from './hooks';
import { cx } from './utils';

export interface SegmentedOption<T> {
  value: T;
  label?: ReactNode;
  icon?: ReactNode;
  /** Tooltip + accessible name (required for icon-only options). */
  title?: string;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string | number> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  /** Stretch options to fill the container (inspector rows). */
  fullWidth?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
  className?: string;
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth,
  disabled,
  'aria-label': ariaLabel,
  className,
}: SegmentedProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const activeIndex = options.findIndex((o) => o.value === value);
  useIndicator(ref, '[aria-checked="true"]', `${activeIndex}:${options.length}`);

  const move = (from: number, dir: 1 | -1) => {
    const n = options.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + dir * k + n) % n;
      if (!options[i].disabled) return i;
    }
    return from;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || !options.length) return;
    const cur = activeIndex < 0 ? 0 : activeIndex;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = move(cur, 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = move(cur, -1);
    else if (e.key === 'Home') next = move(-1, 1);
    else if (e.key === 'End') next = move(options.length, -1);
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next].value);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div
      ref={ref}
      role="radiogroup"
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      className={cx('g-seg', `g-seg--${size}`, fullWidth && 'g-seg--full', disabled && 'is-disabled', className)}
      onKeyDown={onKeyDown}
    >
      <span className="g-seg__indicator" aria-hidden="true" />
      {options.map((o, i) => {
        const checked = i === activeIndex;
        const iconOnly = !o.label && !!o.icon;
        const btn = (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={iconOnly ? o.title : undefined}
            title={!iconOnly && o.title ? o.title : undefined}
            tabIndex={checked || (activeIndex < 0 && i === 0) ? 0 : -1}
            disabled={disabled || o.disabled}
            className={cx('g-seg__opt', checked && 'is-checked', iconOnly && 'g-seg__opt--icon')}
            onClick={() => onChange(o.value)}
          >
            {o.icon}
            {o.label && <span className="g-seg__label">{o.label}</span>}
          </button>
        );
        return iconOnly && o.title ? (
          <Tooltip key={String(o.value)} content={o.title} describeChild={false}>
            {btn}
          </Tooltip>
        ) : (
          btn
        );
      })}
    </div>
  );
}
