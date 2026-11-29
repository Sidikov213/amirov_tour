import { useId, type ComponentProps, type ReactNode } from 'react';
import { cx } from './utils';

export interface SwitchProps extends Omit<ComponentProps<'button'>, 'onChange' | 'value' | 'children'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Visible label (clickable). Without it pass aria-label. */
  label?: ReactNode;
  /** Secondary line under the label. */
  description?: ReactNode;
  size?: 'sm' | 'md';
}

/** Toggle switch (role="switch"). With a label it renders a full row: label left, switch right. */
export function Switch({ checked, onChange, label, description, size = 'md', className, disabled, id: idProp, ...rest }: SwitchProps) {
  const autoId = useId();
  const id = idProp ?? autoId;
  const control = (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      disabled={disabled}
      className={cx('g-switch', `g-switch--${size}`, checked && 'is-on', !label && className)}
      onClick={() => onChange(!checked)}
      aria-describedby={description ? `${id}-desc` : undefined}
      {...rest}
    >
      <span className="g-switch__thumb" />
    </button>
  );
  if (!label) return control;
  return (
    <div className={cx('g-switch-field', disabled && 'is-disabled', className)}>
      <span className="g-switch-field__text">
        <label className="g-switch-field__label" htmlFor={id}>
          {label}
        </label>
        {description && (
          <span className="g-switch-field__desc" id={`${id}-desc`}>
            {description}
          </span>
        )}
      </span>
      {control}
    </div>
  );
}
