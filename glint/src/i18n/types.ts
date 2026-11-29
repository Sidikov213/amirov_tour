export type Locale = 'en' | 'ru';
export const LOCALES: Locale[] = ['en', 'ru'];
export type Dict = Record<string, string>;
/** A namespace file: English is the source of truth; Russian must have the same keys. */
export interface Messages {
  en: Dict;
  ru: Dict;
}
