/**
 * ColorInput: swatch (opens the native picker) + hex/rgba text field + optional preset swatches.
 * Alpha is preserved when picking (the native picker has no alpha channel).
 */
import { useId, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { useT, type Params } from '../../i18n';
import {
  colorFormatOf,
  describeColor,
  displayColor,
  formatColor,
  luminance,
  parseColor,
  sameColor,
  toHex6,
} from './color';
import { cx } from './utils';

export interface ColorInputProps {
  /** "#rrggbb", "#rrggbbaa" or "rgba(r, g, b, a)". The output keeps the input's format. */
  value: string;
  onChange: (value: string) => void;
  /** Fires when an edit is finished (typed value committed, picker closed, swatch clicked). */
  onCommit?: (value: string) => void;
  swatches?: ReadonlyArray<string>;
  /** Hide the text field (swatch only). */
  compact?: boolean;
  size?: 'sm' | 'md';
  disabled?: boolean;
  'aria-label'?: string;
  className?: string;
}

/** "light orange", "white, 18% opacity": swatches are announced by name, not by their CSS value. */
function colorName(t: (key: string, params?: Params) => string, value: string): string {
  const c = parseColor(value);
  if (!c) return value;
  const d = describeColor(c);
  const base = t(`common.color.${d.name}`);
  const toned = d.tone ? t(`common.color.${d.tone}`, { color: base }) : base;
  return d.opacity < 100 && d.name !== 'transparent'
    ? t('common.color.translucent', { color: toned, opacity: d.opacity })
    : toned;
}

export function ColorInput({
  value,
  onChange,
  onCommit,
  swatches,
  compact,
  size = 'md',
  disabled,
  'aria-label': ariaLabel,
  className,
}: ColorInputProps) {
  const t = useT();
  const id = useId();
  const parsed = parseColor(value);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const format = colorFormatOf(value);

  const fromPicker = (hex: string) => {
    const c = parseColor(hex);
    if (!c) return;
    onChange(formatColor({ ...c, a: parsed?.a ?? 1 }, format));
  };

  const commitDraft = () => {
    if (draft === null) return;
    const c = parseColor(draft);
    setDraft(null);
    if (!c) {
      setInvalid(true);
      window.setTimeout(() => setInvalid(false), 900);
      return;
    }
    const next = formatColor(c, colorFormatOf(draft));
    if (!sameColor(next, value)) onChange(next);
    onCommit?.(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft();
    } else if (e.key === 'Escape' && draft !== null) {
      e.stopPropagation();
      setDraft(null);
    }
  };

  return (
    <div className={cx('g-color', `g-color--${size}`, disabled && 'is-disabled', className)}>
      <div className="g-color__row">
        <span className="g-color__swatch" style={{ ['--g-swatch' as string]: parsed ? value : 'transparent' }}>
          <input
            type="color"
            className="g-color__picker"
            value={parsed ? toHex6(parsed) : '#000000'}
            disabled={disabled}
            aria-label={ariaLabel ?? t('common.pickColor')}
            onChange={(e) => fromPicker(e.target.value)}
            onBlur={() => onCommit?.(value)}
          />
        </span>
        {!compact && (
          <input
            id={id}
            className={cx('g-color__text', 'tabular', invalid && 'is-invalid')}
            value={draft ?? displayColor(value)}
            disabled={disabled}
            spellCheck={false}
            autoComplete="off"
            aria-label={ariaLabel ? `${ariaLabel} — ${t('common.hexColor')}` : t('common.hexColor')}
            aria-invalid={invalid || undefined}
            title={invalid ? t('common.invalidColor') : undefined}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={commitDraft}
            onKeyDown={onKeyDown}
          />
        )}
      </div>
      {swatches && swatches.length > 0 && (
        <div className="g-color__swatches" role="group" aria-label={ariaLabel}>
          {swatches.map((s) => {
            const c = parseColor(s);
            const selected = sameColor(s, value);
            const dark = c ? luminance(c) > 0.55 && c.a > 0.5 : false;
            const name = colorName(t, s);
            return (
              <button
                key={s}
                type="button"
                className={cx('g-color__preset', selected && 'is-selected')}
                style={{ ['--g-swatch' as string]: s }}
                aria-label={t('common.useColor', { color: name })}
                aria-pressed={selected}
                title={`${name.charAt(0).toUpperCase()}${name.slice(1)} (${displayColor(s)})`}
                disabled={disabled}
                onClick={() => {
                  onChange(s);
                  onCommit?.(s);
                }}
              >
                {selected && <Check size={12} strokeWidth={3} color={dark ? '#0a0a0f' : '#ffffff'} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
