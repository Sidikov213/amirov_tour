import { LOCALES, useLocale, useT, type Locale } from '../../i18n';
import { Segmented } from './Segmented';

/** Each language named in itself, so it can be found whatever the current UI language. */
const NATIVE: Record<Locale, { label: string; title: string }> = {
  en: { label: 'EN', title: 'English' },
  ru: { label: 'RU', title: 'Русский' },
};

/** EN/RU switch bound to the app locale (landing nav, recorder header, editor top bar). */
export function LanguageSwitch({ className, size = 'sm' }: { className?: string; size?: 'sm' | 'md' }) {
  const t = useT();
  const [locale, setLocale] = useLocale();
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
