/** Text inputs: TextInput, TextArea and NumberInput (typed entry, arrow-key stepping, drag-to-scrub). */
import {
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { clampNum, cx, formatNumber, parseNumberInput, stepPrecision } from './utils';

export type InputSize = 'sm' | 'md' | 'lg';

export interface TextInputProps extends Omit<ComponentProps<'input'>, 'size' | 'prefix'> {
  size?: InputSize;
  /** Leading icon (search, link…). */
  icon?: ReactNode;
  /** Trailing content: unit text, Kbd, clear button. */
  suffix?: ReactNode;
  invalid?: boolean;
  fullWidth?: boolean;
  /** Convenience: receives the string value. */
  onValueChange?: (value: string) => void;
  /** Class for the <input> itself (className goes to the wrapper). */
  inputClassName?: string;
}

export function TextInput({
  size = 'md',
  icon,
  suffix,
  invalid,
  fullWidth,
  onValueChange,
  onChange,
  className,
  inputClassName,
  disabled,
  ...rest
}: TextInputProps) {
  return (
    <div
      className={cx(
        'g-input',
        `g-input--${size}`,
        fullWidth && 'g-input--full',
        invalid && 'is-invalid',
        disabled && 'is-disabled',
        className,
      )}
    >
      {icon && <span className="g-input__icon">{icon}</span>}
      <input
        className={cx('g-input__native', inputClassName)}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          onChange?.(e);
          onValueChange?.(e.target.value);
        }}
        {...rest}
      />
      {suffix && <span className="g-input__suffix">{suffix}</span>}
    </div>
  );
}

export interface TextAreaProps extends ComponentProps<'textarea'> {
  invalid?: boolean;
  /** Grow with content (CSS field-sizing where supported). Default true. */
  autoGrow?: boolean;
  onValueChange?: (value: string) => void;
}

export function TextArea({ invalid, autoGrow = true, onValueChange, onChange, className, ...rest }: TextAreaProps) {
  return (
    <textarea
      className={cx('g-textarea', autoGrow && 'g-textarea--grow', invalid && 'is-invalid', className)}
      aria-invalid={invalid || undefined}
      onChange={(e) => {
        onChange?.(e);
        onValueChange?.(e.target.value);
      }}
      {...rest}
    />
  );
}

export interface NumberInputProps {
  value: number;
  /** Live updates (typing commit, arrows, scrubbing). */
  onChange: (value: number) => void;
  /** Fires at the end of an interaction (blur/Enter, scrub release). */
  onCommit?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Decimals shown when not editing (default: implied by step). */
  precision?: number;
  /** Unit text after the number ("px", "%", "s"). */
  suffix?: string;
  /** Leading label/icon. With `scrub` it becomes a drag handle (←→ changes the value). */
  prefix?: ReactNode;
  scrub?: boolean;
  size?: InputSize;
  fullWidth?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  className?: string;
}

/** Pixels of horizontal drag per step while scrubbing. */
const SCRUB_PX_PER_STEP = 2;

export function NumberInput({
  value,
  onChange,
  onCommit,
  min = -Infinity,
  max = Infinity,
  step = 1,
  precision,
  suffix,
  prefix,
  scrub = true,
  size = 'md',
  fullWidth,
  disabled,
  id,
  'aria-label': ariaLabel,
  className,
}: NumberInputProps) {
  const decimals = precision ?? stepPrecision(step);
  const safe = Number.isFinite(value) ? value : Number.isFinite(min) ? min : 0;
  const [draft, setDraft] = useState<string | null>(null);
  const scrubRef = useRef<{ startX: number; startValue: number; last: number; moved: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  /** Rounds to the shown precision (or the finer step in use) and clamps into [min, max]. */
  const normalize = (v: number, stepInUse = step) => {
    if (!Number.isFinite(v)) return safe;
    const p = Math.min(10, Math.max(decimals, stepPrecision(stepInUse)));
    return clampNum(Number(v.toFixed(p)), min, max);
  };

  const commitDraft = () => {
    if (draft === null) return;
    const n = parseNumberInput(draft);
    setDraft(null);
    if (n === null) return;
    const v = normalize(n);
    if (v !== safe) onChange(v);
    onCommit?.(v);
  };

  const nudge = (e: KeyboardEvent<HTMLInputElement>, dir: 1 | -1) => {
    e.preventDefault();
    const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    const base = draft !== null ? parseNumberInput(draft) ?? safe : safe;
    const v = normalize(base + dir * step * mult, step * mult);
    setDraft(null);
    onChange(v);
    onCommit?.(v);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') nudge(e, 1);
    else if (e.key === 'ArrowDown') nudge(e, -1);
    else if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft();
      requestAnimationFrame(() => inputRef.current?.select());
    } else if (e.key === 'Escape' && draft !== null) {
      e.stopPropagation();
      setDraft(null);
    }
  };

  const onScrubDown = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (!scrub || disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubRef.current = { startX: e.clientX, startValue: safe, last: safe, moved: false };
  };
  const onScrubMove = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const s = scrubRef.current;
    if (!s) return;
    const dx = e.clientX - s.startX;
    if (!s.moved && Math.abs(dx) < 2) return;
    s.moved = true;
    const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    const v = normalize(s.startValue + Math.round(dx / SCRUB_PX_PER_STEP) * step * mult, step * mult);
    if (v !== s.last) {
      s.last = v;
      onChange(v);
    }
  };
  const onScrubUp = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const s = scrubRef.current;
    scrubRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!s) return;
    if (s.moved) onCommit?.(s.last);
    else inputRef.current?.focus();
  };

  return (
    <div
      className={cx(
        'g-input',
        'g-number',
        `g-input--${size}`,
        fullWidth && 'g-input--full',
        disabled && 'is-disabled',
        className,
      )}
    >
      {prefix != null && (
        <span
          className={cx('g-input__icon', 'g-number__prefix', scrub && !disabled && 'is-scrub')}
          onPointerDown={onScrubDown}
          onPointerMove={onScrubMove}
          onPointerUp={onScrubUp}
          onPointerCancel={onScrubUp}
          aria-hidden="true"
        >
          {prefix}
        </span>
      )}
      <input
        ref={inputRef}
        id={id}
        className="g-input__native tabular"
        role="spinbutton"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        aria-label={ariaLabel}
        aria-valuenow={safe}
        aria-valuemin={Number.isFinite(min) ? min : undefined}
        aria-valuemax={Number.isFinite(max) ? max : undefined}
        disabled={disabled}
        value={draft ?? formatNumber(safe, decimals)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commitDraft}
        onKeyDown={onKeyDown}
      />
      {suffix && <span className="g-input__suffix g-number__suffix">{suffix}</span>}
    </div>
  );
}
