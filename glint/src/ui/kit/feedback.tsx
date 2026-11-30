/** Small presentational components: Spinner, Progress, Kbd, Badge, EmptyState, Divider, Card. */
import type { ComponentProps, ReactNode } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { useT } from '../../i18n';
import { cx, clampNum, isApplePlatform, shortcutKeys } from './utils';

/* ---------------- Spinner ---------------- */

export interface SpinnerProps {
  /** px, or a preset (sm 14, md 18, lg 24). */
  size?: number | 'sm' | 'md' | 'lg';
  /** 'accent' (default) is the neutral secondary text color; 'current' uses currentColor (inside buttons). */
  tone?: 'accent' | 'current';
  /** Accessible label; when set the spinner is announced as a status. Otherwise it is decorative. */
  label?: string;
  className?: string;
}

const SPINNER_SIZES = { sm: 14, md: 18, lg: 24 } as const;

export function Spinner({ size = 'md', tone = 'accent', label, className }: SpinnerProps) {
  const px = typeof size === 'number' ? size : SPINNER_SIZES[size];
  return (
    <span
      className={cx('g-spinner-wrap', tone === 'accent' && 'g-spinner-wrap--neutral', className)}
      role={label ? 'status' : undefined}
      aria-hidden={label ? undefined : true}
      style={{ width: px, height: px }}
    >
      <svg className="g-spinner" width={px} height={px} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity={0.18} strokeWidth="2" />
        {/* A quarter of the circumference (2π·9.5 ≈ 59.7) visible as the moving arc. */}
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" strokeDasharray="14.9 59.7" />
      </svg>
      {label && <span className="visually-hidden">{label}</span>}
    </span>
  );
}

/* ---------------- Progress ---------------- */

export interface ProgressProps {
  /** 0..1. Omit / null / NaN → indeterminate. */
  value?: number | null;
  indeterminate?: boolean;
  size?: 'xs' | 'sm' | 'md';
  /** Accessible name ("Exporting video"). */
  label?: string;
  /** Show the percentage to the right of the bar. */
  showValue?: boolean;
  /** aria-valuetext, when the percentage alone does not say what is happening ("Encoding, 42%"). */
  valueText?: string;
  className?: string;
}

export function Progress({ value, indeterminate, size = 'sm', label, showValue, valueText, className }: ProgressProps) {
  const t = useT();
  const isIndeterminate = indeterminate || value == null || Number.isNaN(value);
  const v = isIndeterminate ? 0 : clampNum(value, 0, 1);
  const pct = Math.round(v * 100);
  return (
    <div className={cx('g-progress-row', className)}>
      <div
        className={cx('g-progress', `g-progress--${size}`, isIndeterminate && 'g-progress--indeterminate', v >= 1 && 'g-progress--done')}
        role="progressbar"
        aria-label={label ?? t('common.loading')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={isIndeterminate ? undefined : pct}
        aria-valuetext={isIndeterminate ? undefined : valueText}
        style={{ ['--g-progress' as string]: String(v) }}
      >
        <div className="g-progress__bar" />
      </div>
      {showValue && !isIndeterminate && <span className="g-progress__value tabular">{pct}%</span>}
    </div>
  );
}

/* ---------------- Kbd ---------------- */

export interface KbdProps {
  /** Shortcut string: "Mod+Shift+Z", "Space", "?"; rendered per platform (⌘ ⇧ Z on Mac). */
  shortcut?: string;
  children?: ReactNode;
  size?: 'sm' | 'md';
  /** Render the shortcut as plain text without keycaps (menus): "⌘⇧Z" / "Ctrl+Shift+Z". */
  plain?: boolean;
  className?: string;
}

/** Arrow keys as drawn arrows: the ←/→ glyphs of a 11 px mono font read as dashes. */
const ARROW_ICONS: Record<string, typeof ArrowLeft> = { '←': ArrowLeft, '→': ArrowRight, '↑': ArrowUp, '↓': ArrowDown };

function capLabel(k: ReactNode): ReactNode {
  const Icon = typeof k === 'string' ? ARROW_ICONS[k] : undefined;
  return Icon ? <Icon size={12} strokeWidth={2} aria-hidden="true" /> : k;
}

export function Kbd({ shortcut, children, size = 'md', plain, className }: KbdProps) {
  if (shortcut) {
    const keys = shortcutKeys(shortcut);
    if (plain) {
      // Mac convention concatenates symbols (⌘⇧Z); elsewhere keys are joined with "+".
      const text = isApplePlatform() ? keys.join('') : keys.join('+');
      return (
        <kbd className={cx('g-kbd-plain', className)} aria-label={keys.join('+')}>
          {text}
        </kbd>
      );
    }
    return (
      <span className={cx('g-kbd-group', className)} aria-label={keys.join('+')}>
        {keys.map((k, i) => (
          <kbd key={i} className={cx('g-kbd', `g-kbd--${size}`)} aria-hidden="true">
            {capLabel(k)}
          </kbd>
        ))}
      </span>
    );
  }
  return <kbd className={cx('g-kbd', `g-kbd--${size}`, className)}>{capLabel(children)}</kbd>;
}

/* ---------------- Badge ---------------- */

/** Muted tones. 'glint' is a legacy name for the emphasized neutral (no gradient any more); 'rec' = recording. */
export type BadgeTone = 'neutral' | 'accent' | 'glint' | 'success' | 'warning' | 'danger' | 'info' | 'rec';

export interface BadgeProps extends ComponentProps<'span'> {
  tone?: BadgeTone;
  size?: 'sm' | 'md';
  icon?: ReactNode;
  /** Leading status dot (live / recording indicators). */
  dot?: boolean;
  /** Blink the dot like a tally light (e.g. "REC"). */
  pulse?: boolean;
}

export function Badge({ tone = 'neutral', size = 'md', icon, dot, pulse, className, children, ...rest }: BadgeProps) {
  return (
    <span className={cx('g-badge', `g-badge--${tone}`, `g-badge--${size}`, className)} {...rest}>
      {dot && <span className={cx('g-badge__dot', pulse && 'g-badge__dot--pulse')} aria-hidden="true" />}
      {icon && <span className="g-badge__icon">{icon}</span>}
      {children}
    </span>
  );
}

/* ---------------- EmptyState ---------------- */

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Primary call to action (usually a Button). */
  action?: ReactNode;
  size?: 'sm' | 'md';
  className?: string;
}

export function EmptyState({ icon, title, description, action, size = 'md', className }: EmptyStateProps) {
  return (
    <div className={cx('g-empty', `g-empty--${size}`, className)}>
      {icon && (
        <div className="g-empty__icon" aria-hidden="true">
          {icon}
        </div>
      )}
      <div className="g-empty__title">{title}</div>
      {description && <div className="g-empty__desc">{description}</div>}
      {action && <div className="g-empty__action">{action}</div>}
    </div>
  );
}

/* ---------------- Divider / Card ---------------- */

export function Divider({ vertical, className }: { vertical?: boolean; className?: string }) {
  return (
    <div
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={cx('g-divider', vertical && 'g-divider--v', className)}
    />
  );
}

export interface CardProps extends ComponentProps<'div'> {
  /** Raised cards sit on surface-2; flat ones on surface-1. Both have a hairline border and no shadow. */
  elevation?: 'flat' | 'raised';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  /** Hover state for clickable cards (project library): the hairline darkens, nothing moves. */
  interactive?: boolean;
}

export function Card({ elevation = 'flat', padding = 'md', interactive, className, ...rest }: CardProps) {
  return (
    <div
      className={cx('g-card', `g-card--${elevation}`, `g-card--pad-${padding}`, interactive && 'g-card--interactive', className)}
      {...rest}
    />
  );
}
