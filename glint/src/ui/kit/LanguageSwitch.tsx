import { LOCALES, useLocale, useT, type Locale } from '../../i18n';
import { radioGroupKeyDown, rovingTabIndex } from './roving';
import { Segmented } from './Segmented';
import { cx } from './utils';

/** Each language named in itself, so it can be found whatever the current UI language. */
const NATIVE: Record<Locale, { label: string; title: string }> = {
  en: { label: 'EN', title: 'English' },
  ru: { label: 'RU', title: 'Русский' },
};

export interface LanguageSwitchProps {
  className?: string;
  size?: 'sm' | 'md';
  /**
   * 'segmented' (default): EN/RU segmented control (app top bars).
   * 'text': plain mono text "EN / RU", the current language in full ink (landing header).
   */
  variant?: 'segmented' | 'text';
}

/** EN/RU switch bound to the app locale (landing nav, recorder header, editor top bar). */
export function LanguageSwitch({ className, size = 'sm', variant = 'segmented' }: LanguageSwitchProps) {
  const t = useT();
  const [locale, setLocale] = useLocale();
  if (variant === 'text') {
    return (
      <div
        role="radiogroup"
        aria-label={t('common.language')}
        className={cx('g-lang', `g-lang--${size}`, className)}
        onKeyDown={radioGroupKeyDown}
      >
        {LOCALES.map((l, i) => {
          const checked = l === locale;
          return (
            <span key={l} className="g-lang__item">
              {i > 0 && (
                <span className="g-lang__sep" aria-hidden="true">
                  /
                </span>
              )}
              <button
                type="button"
                role="radio"
                aria-checked={checked}
                lang={l}
                title={NATIVE[l].title}
                tabIndex={rovingTabIndex(checked, i, true)}
                className={cx('g-lang__opt', checked && 'is-checked')}
                onClick={() => setLocale(l)}
              >
                {NATIVE[l].label}
              </button>
            </span>
          );
        })}
      </div>
    );
  }
  return (
    <Segmented<Locale>
      className={className}
      size={size}
      aria-label={t('common.language')}
      value={locale}
      onChange={setLocale}
      options={LOCALES.map((l) => ({ value: l, ...NATIVE[l] }))}
    />
  );
}
