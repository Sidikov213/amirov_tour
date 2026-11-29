/**
 * Slider: native <input type="range"> (free keyboard + screen-reader support) with a custom track,
 * gradient fill and a value readout that can be clicked to type an exact number.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { useLatest } from './hooks';
import { cx, formatNumber, fractionOf, parseNumberInput, snapToStep, stepPrecision } from './utils';

export interface SliderProps {
  label?: ReactNode;
  value: number;
  min?: number;
  max?: number;
  /** Default: 1/100 of the range. */
  step?: number;
  /** Fires live while dragging / on every key press. */
  onChange: (value: number) => void;
  /** Fires once when the interaction ends (pointer up, key up, typed value) — use for undo history. */
  onCommit?: (value: number) => void;
  /** Value readout, e.g. v => `${Math.round(v * 100)}%`. */
  format?: (value: number) => string;
  /** Double-clicking the track resets to this value. */
  defaultValue?: number;
  showValue?: boolean;
  /** 'stacked' = label/value above the track (inspector default); 'inline' = one compact row. */
  layout?: 'stacked' | 'inline';
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  className?: string;
}

export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step,
  onChange,
  onCommit,
  format,
  defaultValue,
  showValue = true,
  layout = 'stacked',
  disabled,
  id: idProp,
  'aria-label': ariaLabel,
  className,
}: SliderProps) {
  const t = useT();
  const autoId = useId();
  const id = idProp ?? autoId;
  const inputRef = useRef<HTMLInputElement>(null);
  const effStep = step && step > 0 ? step : (max - min) / 100 || 1;
  const precision = stepPrecision(effStep);
  const safe = Number.isFinite(value) ? value : min;
  const text = format ? format(safe) : formatNumber(safe, precision);
  const pct = fractionOf(safe, min, max);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const commitRef = useLatest(onCommit);

  // The native `change` event fires exactly when an interaction ends (pointer release, each key step).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const onNativeChange = () => commitRef.current?.(Number(el.value));
    el.addEventListener('change', onNativeChange);
    return () => el.removeEventListener('change', onNativeChange);
  }, [commitRef]);

  const startEdit = () => {
    if (disabled) return;
    setDraft(formatNumber(safe, Math.max(precision, 0)));
    setEditing(true);
  };
  const finishEdit = (commit: boolean) => {
    setEditing(false);
    if (!commit) return;
    const n = parseNumberInput(draft);
    if (n === null) return;
    const v = snapToStep(n, min, max, effStep);
    if (v !== safe) onChange(v);
    onCommit?.(v);
  };
  const onDraftKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finishEdit(true);
      inputRef.current?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finishEdit(false);
      inputRef.current?.focus();
    }
  };

  const readout = showValue ? (
    editing ? (
      <input
        className="g-slider__edit tabular"
        value={draft}
        autoFocus
        inputMode="decimal"
        aria-label={typeof label === 'string' ? label : ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => finishEdit(true)}
        onKeyDown={onDraftKey}
      />
    ) : (
      <button
        type="button"
        className="g-slider__value tabular"
        onClick={startEdit}
        disabled={disabled}
        tabIndex={-1}
        title={t('common.editValue')}
      >
        {text}
      </button>
    )
  ) : null;

  return (
    <div
      className={cx('g-slider', `g-slider--${layout}`, disabled && 'is-disabled', className)}
      style={{ ['--g-pct' as string]: String(pct) }}
    >
      {(label || readout) && layout === 'stacked' && (
        <div className="g-slider__head">
          {label && (
            <label className="g-slider__label" htmlFor={id}>
              {label}
            </label>
          )}
          {readout}
        </div>
      )}
      {layout === 'inline' && label && (
        <label className="g-slider__label" htmlFor={id}>
          {label}
        </label>
      )}
      <div className="g-slider__control">
        <input
          ref={inputRef}
          id={id}
          type="range"
          className="g-slider__input"
          min={min}
          max={max}
          step={effStep}
          value={safe}
          disabled={disabled}
          aria-label={label ? undefined : ariaLabel}
          aria-valuetext={text}
          title={defaultValue !== undefined ? t('common.resetHint') : undefined}
          onChange={(e) => onChange(Number(e.target.value))}
          onDoubleClick={() => {
            if (defaultValue === undefined || disabled) return;
            onChange(defaultValue);
            onCommit?.(defaultValue);
          }}
        />
      </div>
      {layout === 'inline' && readout}
    </div>
  );
}
