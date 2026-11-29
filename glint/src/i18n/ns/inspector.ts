/**
 * i18n namespace "inspector". Keys MUST be prefixed with "inspector." (e.g. "inspector.title").
 * English is the source of truth; keep the Russian dictionary complete and natural (not machine-literal).
 * Interpolation: "Found {count} moments" → t('…', { count: 3 }).
 */
import type { Messages } from '../types';

const messages: Messages = {
  en: {},
  ru: {},
};

export default messages;
