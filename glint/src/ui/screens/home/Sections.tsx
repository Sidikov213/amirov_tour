/**
 * Landing sections below the hero: how it works (a real 01/02/03 sequence with real screenshots), what it
 * does (a plain two-column list with small real crops), a draggable before/after of one exported frame,
 * an honest comparison table, FAQ and footer.
 *
 * Images live in public/landing/ (`name.webp` English UI, `name.ru.webp` Russian UI). They are crops of
 * the real app driven by Playwright: the hero demo's fictional app recorded into a real WebM, opened in
 * the editor (real auto-zoom), the inspector, export dialog and recorder, plus one frame rendered by the
 * real compositor for the before/after. Nothing here is an illustration.
 */
import { memo, useState, type CSSProperties } from 'react';
import { tOr, useLocale, useT, type Locale } from '../../../i18n';

/** Public asset URL in the visitor's UI language (relative base: works from any sub-path). */
const asset = (file: string, locale: Locale): string =>
  `${import.meta.env.BASE_URL}landing/${locale === 'ru' ? file.replace(/\.webp$/, '.ru.webp') : file}`;

interface Shot {
  file: string;
  w: number;
  h: number;
}

// ---------------------------------------------------------------------------
// Section header (h2 left, short intro right — an editorial split, no eyebrow)
// ---------------------------------------------------------------------------

function SectionHead({ id, title, sub, compact }: { id: string; title: string; sub?: string; compact?: boolean }) {
  return (
    <header className={compact ? 'home-section__head home-section__head--compact' : 'home-section__head'}>
      <h2 id={id} className="home-h2">
        {title}
      </h2>
      {sub && <p className="home-section__sub">{sub}</p>}
    </header>
  );
}

// ---------------------------------------------------------------------------
// How it works
// ---------------------------------------------------------------------------

const STEPS: Array<{ n: string; key: string; shot: Shot }> = [
  { n: '01', key: 'step1', shot: { file: 'step-record.webp', w: 800, h: 500 } },
  { n: '02', key: 'step2', shot: { file: 'step-edit.webp', w: 800, h: 500 } },
  { n: '03', key: 'step3', shot: { file: 'step-export.webp', w: 800, h: 500 } },
];

export const HowItWorks = memo(function HowItWorks() {
  const t = useT();
  const [locale] = useLocale();
  return (
    <section id="how" className="home-section" aria-labelledby="home-how-title">
      <SectionHead id="home-how-title" title={t('home.how.title')} sub={t('home.how.sub')} />
      <ol className="home-steps">
        {STEPS.map((s) => (
          <li key={s.key} className="home-step">
            <span className="home-step__n" aria-hidden="true">
              {s.n}
            </span>
            <figure className="home-step__shot">
              <img src={asset(s.shot.file, locale)} width={s.shot.w} height={s.shot.h} alt="" loading="lazy" decoding="async" />
              <figcaption className="home-step__meta">{t(`home.how.${s.key}.meta`)}</figcaption>
            </figure>
            <h3 className="home-step__title">{t(`home.how.${s.key}.title`)}</h3>
            <p className="home-step__body">{t(`home.how.${s.key}.body`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
});

// ---------------------------------------------------------------------------
// What it does
// ---------------------------------------------------------------------------

const FEATURES: Array<{ key: string; shot: Shot }> = [
  { key: 'zoom', shot: { file: 'f-zoom.webp', w: 400, h: 250 } },
  { key: 'bg', shot: { file: 'f-background.webp', w: 400, h: 250 } },
  { key: 'cam', shot: { file: 'f-camera.webp', w: 400, h: 250 } },
  { key: 'trim', shot: { file: 'f-trim.webp', w: 400, h: 250 } },
  { key: 'text', shot: { file: 'f-text.webp', w: 400, h: 250 } },
  { key: 'export', shot: { file: 'f-export.webp', w: 400, h: 250 } },
  { key: 'shot', shot: { file: 'f-screenshot.webp', w: 400, h: 250 } },
  { key: 'private', shot: { file: 'f-local.webp', w: 400, h: 250 } },
];

export const Features = memo(function Features() {
  const t = useT();
  const [locale] = useLocale();
  return (
    <section id="features" className="home-section" aria-labelledby="home-features-title">
      {/* No intro: the list explains itself. */}
      <SectionHead id="home-features-title" title={t('home.features.title')} />
      <ul className="home-flist">
        {FEATURES.map((f) => (
          <li key={f.key} className="home-fitem">
            <div className="home-fitem__media">
              <img src={asset(f.shot.file, locale)} width={f.shot.w} height={f.shot.h} alt="" loading="lazy" decoding="async" />
            </div>
            <div className="home-fitem__text">
              <h3 className="home-fitem__title">{t(`home.features.${f.key}.title`)}</h3>
              <p className="home-fitem__body">{t(`home.features.${f.key}.body`)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
});

// ---------------------------------------------------------------------------
// Before / after (a real <input type="range"> drives the split: keyboard, touch and screen readers work)
// ---------------------------------------------------------------------------

/** Background preset used for ba-glint.webp (kept in sync with the capture; default frame, no zoom). */
const BA_PRESET = { id: 'slate', name: 'Slate' };
const BA: { raw: Shot; glint: Shot } = {
  raw: { file: 'ba-raw.webp', w: 1600, h: 1000 },
  glint: { file: 'ba-glint.webp', w: 1600, h: 1000 },
};

export const BeforeAfter = memo(function BeforeAfter() {
  const t = useT();
  const [locale] = useLocale();
  const [pos, setPos] = useState(50);
  const bg = tOr(`inspector.bg.preset.${BA_PRESET.id}`, BA_PRESET.name);
  return (
    <section className="home-section home-section--ba" aria-labelledby="home-ba-title">
      <SectionHead id="home-ba-title" title={t('home.ba.title')} sub={t('home.ba.sub', { bg })} compact />
      <figure className="home-ba">
        <div className="home-ba__stage" style={{ '--pos': `${pos}%` } as CSSProperties}>
          <img className="home-ba__img" src={asset(BA.glint.file, locale)} width={BA.glint.w} height={BA.glint.h} alt={t('home.ba.glint')} loading="lazy" decoding="async" draggable={false} />
          <div className="home-ba__before">
            <img className="home-ba__img" src={asset(BA.raw.file, locale)} width={BA.raw.w} height={BA.raw.h} alt={t('home.ba.raw')} loading="lazy" decoding="async" draggable={false} />
          </div>
          <span className="home-ba__divider" aria-hidden="true">
            <span className="home-ba__grip" />
          </span>
          <input
            type="range"
            className="home-ba__range"
            min={0}
            max={100}
            step={1}
            value={pos}
            aria-label={t('home.ba.slider')}
            aria-valuetext={`${pos}%`}
            onChange={(e) => setPos(Number(e.currentTarget.value))}
          />
        </div>
        {/* Left half of the caption describes the left image, right half the right one. */}
        <figcaption className="home-ba__meta">
          <span>
            <b>{t('home.ba.raw')}</b> {t('home.ba.rawMeta')}
          </span>
          <span className="home-ba__metaGlint">
            <b>{t('home.ba.glint')}</b> {t('home.ba.glintMeta', { bg })}
          </span>
        </figcaption>
      </figure>
    </section>
  );
});

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

const COMPARE_ROWS = ['price', 'install', 'account', 'upload', 'zoom', 'export', 'offline', 'long'];
const COMPARE_COLS = ['glint', 'desktop', 'cloud'] as const;
/** Cells that are numbers/specs read best in mono. */
const MONO_CELLS = new Set(['price.glint', 'upload.glint', 'upload.desktop', 'export.glint', 'export.desktop']);

export const Compare = memo(function Compare() {
  const t = useT();
  return (
    <section id="compare" className="home-section" aria-labelledby="home-compare-title">
      <SectionHead id="home-compare-title" title={t('home.compare.title')} sub={t('home.compare.sub')} />
      <div className="home-compare" role="region" aria-labelledby="home-compare-title" tabIndex={0}>
        <table className="home-compare__table">
          <caption className="visually-hidden">{t('home.compare.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">{t('home.compare.feature')}</span>
              </th>
              {COMPARE_COLS.map((c) => (
                <th key={c} scope="col" className={c === 'glint' ? 'is-glint' : undefined}>
                  {t(`home.compare.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COMPARE_ROWS.map((r) => (
              <tr key={r}>
                <th scope="row">{t(`home.compare.${r}`)}</th>
                {COMPARE_COLS.map((c) => (
                  <td
                    key={c}
                    className={[c === 'glint' ? 'is-glint' : '', MONO_CELLS.has(`${r}.${c}`) ? 'is-mono' : ''].join(' ').trim() || undefined}
                    data-col={t(`home.compare.${c}Short`)}
                  >
                    {t(`home.compare.${r}.${c}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
});

// ---------------------------------------------------------------------------
// FAQ (native <details>: keyboard, screen readers and find-in-page work without script)
// ---------------------------------------------------------------------------

const FAQ_COUNT = 7;

export const Faq = memo(function Faq() {
  const t = useT();
  return (
    <section id="faq" className="home-faq" aria-labelledby="home-faq-title">
      <SectionHead id="home-faq-title" title={t('home.faq.title')} />
      <ul className="home-faq__list">
        {Array.from({ length: FAQ_COUNT }, (_, k) => k + 1).map((i) => (
          <li key={i} className="home-faq__item">
            <details className="home-faq__details">
              <summary className="home-faq__q">
                <span>{t(`home.faq.q${i}`)}</span>
                <span className="home-faq__sign" aria-hidden="true" />
              </summary>
              <p className="home-faq__a">{t(`home.faq.a${i}`)}</p>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
});

// ---------------------------------------------------------------------------
// Footer: two lines of small text
// ---------------------------------------------------------------------------

export function Footer() {
  const t = useT();
  return (
    <footer className="home-footer">
      <div className="home-wrap home-footer__inner">
        <p>{t('home.footer.line1')}</p>
        <p>
          {t('home.footer.line2')} <span className="home-footer__year">© {new Date().getFullYear()} Glint</span>
        </p>
      </div>
    </footer>
  );
}
