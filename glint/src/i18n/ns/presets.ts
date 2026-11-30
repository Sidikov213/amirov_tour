/**
 * i18n namespace "presets": display names of the background presets (core/render/backgrounds.ts).
 * Keys are 'inspector.bg.preset.<id>' — the inspector and the landing read them by preset id via
 * tOr('inspector.bg.preset.' + id, englishName). Registered after "inspector", so these win.
 * English is the source of truth; keep the Russian dictionary complete and natural.
 */
import type { Messages } from '../types';

const messages: Messages = {
  en: {
    'inspector.bg.preset.studio': 'Studio',
    'inspector.bg.preset.paper': 'Paper',
    'inspector.bg.preset.sand-light': 'Light sand',
    'inspector.bg.preset.white': 'White',
    'inspector.bg.preset.mist': 'Mist',
    'inspector.bg.preset.fog': 'Fog',
    'inspector.bg.preset.sage': 'Sage',
    'inspector.bg.preset.linen': 'Linen',
    'inspector.bg.preset.dune': 'Dune',
    'inspector.bg.preset.clay': 'Clay',
    'inspector.bg.preset.stone': 'Stone',
    'inspector.bg.preset.dusk-muted': 'Dusk',
    'inspector.bg.preset.slate': 'Slate',
    'inspector.bg.preset.ocean-deep': 'Deep ocean',
    'inspector.bg.preset.forest-deep': 'Deep forest',
    'inspector.bg.preset.ink': 'Ink',
    'inspector.bg.preset.charcoal': 'Charcoal',
    'inspector.bg.preset.black': 'Black',
  },
  ru: {
    'inspector.bg.preset.studio': 'Студия',
    'inspector.bg.preset.paper': 'Бумага',
    'inspector.bg.preset.sand-light': 'Светлый песок',
    'inspector.bg.preset.white': 'Белый',
    'inspector.bg.preset.mist': 'Дымка',
    'inspector.bg.preset.fog': 'Туман',
    'inspector.bg.preset.sage': 'Шалфей',
    'inspector.bg.preset.linen': 'Лён',
    'inspector.bg.preset.dune': 'Дюна',
    'inspector.bg.preset.clay': 'Глина',
    'inspector.bg.preset.stone': 'Камень',
    'inspector.bg.preset.dusk-muted': 'Сумерки',
    'inspector.bg.preset.slate': 'Сланец',
    'inspector.bg.preset.ocean-deep': 'Глубина',
    'inspector.bg.preset.forest-deep': 'Хвоя',
    'inspector.bg.preset.ink': 'Тушь',
    'inspector.bg.preset.charcoal': 'Уголь',
    'inspector.bg.preset.black': 'Чёрный',
  },
};

export default messages;
