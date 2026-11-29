/** Inspector building blocks: collapsible Section and label + control Field rows. */
import { useId, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useT } from '../../i18n';
import { useControllable } from './hooks';
import { cx } from './utils';

export interface SectionProps {
  title: ReactNode;
  icon?: ReactNode;
  /** Uncontrolled initial state (default true). */
  defaultOpen?: boolean;
  /** Controlled open state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Right-side header slot (Switch, reset IconButton…). Clicks here don't toggle the section. */
  actions?: ReactNode;
  /** Set false for a static (always open) section with the same header style. */
  collapsible?: boolean;
  children?: ReactNode;
  className?: string;
}

export function Section({
  title,
  icon,
  defaultOpen = true,
  open: openProp,
  onOpenChange,
  actions,
  collapsible = true,
  children,
  className,
}: SectionProps) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useControllable(openProp, defaultOpen, onOpenChange);
  const isOpen = collapsible ? open : true;
  return (
    <section className={cx('g-section', isOpen && 'is-open', className)} aria-labelledby={`${id}-h`}>
      <div className="g-section__header">
        {collapsible ? (
          <button
            type="button"
            id={`${id}-h`}
            className="g-section__toggle"
            aria-expanded={isOpen}
            aria-controls={`${id}-b`}
            title={isOpen ? t('common.collapse') : t('common.expand')}
            onClick={() => setOpen(!isOpen)}
          >
            {icon && <span className="g-section__icon">{icon}</span>}
            <span className="g-section__title">{title}</span>
          </button>
        ) : (
          <h3 id={`${id}-h`} className="g-section__toggle g-section__toggle--static">
            {icon && <span className="g-section__icon">{icon}</span>}
            <span className="g-section__title">{title}</span>
          </h3>
        )}
        {actions && <div className="g-section__actions">{actions}</div>}
        {collapsible && <ChevronDown className="g-section__chevron" size={14} aria-hidden="true" />}
      </div>
      <div className="g-section__body" id={`${id}-b`}>
        <div className="g-section__inner" inert={!isOpen}>
          <div className="g-section__content">{children}</div>
        </div>
      </div>
    </section>
  );
}

export interface FieldProps {
  label: ReactNode;
  /** id of the control, so clicking the label focuses it. */
  htmlFor?: string;
  hint?: ReactNode;
  /** 'row' = label left, control right (default); 'column' = label above. */
  layout?: 'row' | 'column';
  /** Small trailing slot after the control (reset button, unit). */
  trailing?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, hint, layout = 'row', trailing, children, className }: FieldProps) {
  return (
    <div className={cx('g-field', `g-field--${layout}`, className)}>
      <label className="g-field__label" htmlFor={htmlFor}>
        {label}
      </label>
      <div className="g-field__control">
        {children}
        {trailing && <span className="g-field__trailing">{trailing}</span>}
      </div>
      {hint && <div className="g-field__hint">{hint}</div>}
    </div>
  );
}
