/** Styled native <select>: platform-native popup (accessible, works on touch) with a Glint trigger. */
import type { ComponentProps, ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cx } from './utils';

export interface SelectOption<T> {
  value: T;
  label: string;
  disabled?: boolean;
  /** Options sharing a group are rendered inside one <optgroup>. */
  group?: string;
}

export interface SelectProps<T extends string | number>
  extends Omit<ComponentProps<'select'>, 'value' | 'onChange' | 'size' | 'defaultValue'> {
  options: ReadonlyArray<SelectOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  /** Leading icon inside the trigger. */
  icon?: ReactNode;
}

export function Select<T extends string | number>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth,
  icon,
  className,
  disabled,
  ...rest
}: SelectProps<T>) {
  // Native option values are strings; map by index so numeric / arbitrary values round-trip exactly.
  const index = options.findIndex((o) => o.value === value);
  const renderOption = (o: SelectOption<T>, i: number) => (
    <option key={i} value={String(i)} disabled={o.disabled}>
      {o.label}
    </option>
  );
  const body: ReactNode[] = [];
  let i = 0;
  while (i < options.length) {
    const group = options[i].group;
    if (!group) {
      body.push(renderOption(options[i], i));
      i++;
      continue;
    }
    const children: ReactNode[] = [];
    while (i < options.length && options[i].group === group) {
      children.push(renderOption(options[i], i));
      i++;
    }
    body.push(
      <optgroup key={`g-${group}-${i}`} label={group}>
        {children}
      </optgroup>,
    );
  }
  return (
    <div className={cx('g-select', `g-select--${size}`, fullWidth && 'g-select--full', disabled && 'is-disabled', icon != null && 'has-icon', className)}>
      {icon && <span className="g-select__icon">{icon}</span>}
      <select
        className="g-select__native"
        value={index < 0 ? '' : String(index)}
        disabled={disabled}
        onChange={(e) => {
          const o = options[Number(e.target.value)];
          if (o) onChange(o.value);
        }}
        {...rest}
      >
        {index < 0 && <option value="" disabled hidden />}
        {body}
      </select>
      <ChevronDown className="g-select__chevron" size={14} aria-hidden="true" />
    </div>
  );
}
