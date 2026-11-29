/** Button and IconButton. Both forward `ref` (React 19 ref-as-prop) and all native button props. */
import type { ComponentProps, ReactNode } from 'react';
import { Spinner } from './feedback';
import { Tooltip } from './Tooltip';
import type { Side } from './position';
import { cx } from './utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'glass';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leading icon (lucide element). */
  icon?: ReactNode;
  /** Trailing icon (chevron, arrow…). */
  iconRight?: ReactNode;
  /** Shows a spinner, keeps the width, disables the button and sets aria-busy. */
  loading?: boolean;
  fullWidth?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconRight,
  loading = false,
  fullWidth = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx(
        'g-btn',
        `g-btn--${variant}`,
        `g-btn--${size}`,
        fullWidth && 'g-btn--full',
        loading && 'g-btn--loading',
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && (
        <span className="g-btn__spinner">
          <Spinner size={size === 'lg' ? 18 : size === 'sm' ? 13 : 15} tone="current" />
        </span>
      )}
      <span className="g-btn__content">
        {icon && <span className="g-btn__icon">{icon}</span>}
        {children != null && children !== false && <span className="g-btn__label">{children}</span>}
        {iconRight && <span className="g-btn__icon g-btn__icon--right">{iconRight}</span>}
      </span>
    </button>
  );
}

export type IconButtonVariant = 'ghost' | 'secondary' | 'glass' | 'primary' | 'danger';

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  icon: ReactNode;
  /** Accessible name; also the tooltip text unless `tooltip` overrides it. */
  label: string;
  /** Toggle state: renders the accent "on" style and sets aria-pressed. */
  active?: boolean;
  size?: ButtonSize;
  variant?: IconButtonVariant;
  /** Custom tooltip content, or false to disable the tooltip. */
  tooltip?: ReactNode | false;
  tooltipSide?: Side;
  /** Shortcut shown in the tooltip ("Mod+Z"). */
  shortcut?: string;
  /** Small accent dot in the corner (unread / has changes). */
  dot?: boolean;
}

export function IconButton({
  icon,
  label,
  active,
  size = 'md',
  variant = 'ghost',
  tooltip,
  tooltipSide = 'top',
  shortcut,
  dot,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  const button = (
    <button
      type={type}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      className={cx('g-icon-btn', `g-icon-btn--${variant}`, `g-icon-btn--${size}`, active && 'is-active', className)}
      {...rest}
    >
      {icon}
      {dot && <span className="g-icon-btn__dot" aria-hidden="true" />}
    </button>
  );
  if (tooltip === false) return button;
  return (
    <Tooltip content={tooltip ?? label} shortcut={shortcut} side={tooltipSide} describeChild={tooltip !== undefined}>
      {button}
    </Tooltip>
  );
}
