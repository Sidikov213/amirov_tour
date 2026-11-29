/** Landing sections below the hero: features (bento), how it works, use cases, FAQ, final CTA, footer. */
import { memo, useId, useState, type ReactNode } from 'react';
import {
  Briefcase,
  Bug,
  ChevronDown,
  CircleDot,
  FileImage,
  GraduationCap,
  ImagePlus,
  Palette,
  Presentation,
  Scissors,
  ShieldCheck,
  Smartphone,
  Type,
  Upload,
  Webcam,
  WifiOff,
  ZoomIn,
  Film,
  HardDrive,
  CloudOff,
  MousePointer2,
} from 'lucide-react';
import { useLocale, useT } from '../../../i18n';
import { BACKGROUND_PRESETS, backgroundToCss } from '../../../core/render/backgrounds';
import { Button, Logo, Segmented, ThemeToggle, cx } from '../../kit';

const SWATCH_IDS = ['glint', 'aurora', 'dusk', 'sunset', 'candy', 'ocean', 'midnight', 'mint', 'peach', 'neon', 'lavender', 'graphite'];
const SWATCHES = SWATCH_IDS.map((id) => BACKGROUND_PRESETS.find((p) => p.id === id))
  .filter((p): p is (typeof BACKGROUND_PRESETS)[number] => !!p)
  .map((p) => ({ id: p.id, name: p.name, css: backgroundToCss(p.background) }));
const presetCss = (id: string): string | undefined => SWATCHES.find((s) => s.id === id)?.css;

// ---------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------

function MiniWindow({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <div className={cx('home-mini', className)} aria-hidden="true">
      <div className="home-mini__bar">
        <i />
        <i />
        <i />
      </div>
      <div className="home-mini__body">{children}</div>
    </div>
  );
}

function ZoomVisual() {
  return (
    <div className="home-fv home-fv--zoom" aria-hidden="true">
      <MiniWindow className="home-fv__win">
        <div className="home-fv__app">
          <span className="home-fv__side">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className="home-fv__main">
            <span className="home-fv__line home-fv__line--w60" />
            <span className="home-fv__line home-fv__line--w40" />
            <span className="home-fv__field">
              <span className="home-fv__typed" />
              <span className="home-fv__caret" />
            </span>
            <span className="home-fv__btn" />
          </span>
        </div>
      </MiniWindow>
    </div>
  );
}

function BackgroundVisual() {
  return (
    <ul className="home-fv home-fv--swatches" role="list" aria-hidden="true">
      {SWATCHES.map((s) => (
        <li key={s.id} className="home-fv__swatch" style={{ background: s.css }} title={s.name} />
      ))}
    </ul>
  );
}

function PrivateVisual() {
  const t = useT();
  return (
    <div className="home-fv home-fv--private" aria-hidden="true">
      <span className="home-fv__chip">
        <HardDrive size={14} /> {t('home.features.private.chip1')}
      </span>
      <span className="home-fv__chip">
        <WifiOff size={14} /> {t('home.features.private.chip2')}
      </span>
      <span className="home-fv__chip home-fv__chip--ok">
        <CloudOff size={14} /> {t('home.features.private.chip3')}
      </span>
    </div>
  );
}

function ShotVisual() {
  return (
    <div className="home-fv home-fv--shot" aria-hidden="true">
      <div className="home-fv__raw">
        <span className="home-fv__line home-fv__line--w60" />
        <span className="home-fv__line home-fv__line--w40" />
      </div>
      <span className="home-fv__arrow" />
      <div className="home-fv__pretty" style={{ background: presetCss('candy') }}>
        <MiniWindow className="home-fv__win home-fv__win--sm">
          <span className="home-fv__line home-fv__line--w60" />
          <span className="home-fv__line home-fv__line--w40" />
        </MiniWindow>
      </div>
    </div>
  );
}

interface FeatureDef {
  key: string;
  icon: ReactNode;
  wide?: boolean;
  visual?: ReactNode;
}

const FEATURES: FeatureDef[] = [
  { key: 'zoom', icon: <ZoomIn size={18} />, wide: true, visual: <ZoomVisual /> },
  { key: 'bg', icon: <Palette size={18} />, wide: true, visual: <BackgroundVisual /> },
  { key: 'cam', icon: <Webcam size={18} /> },
  { key: 'trim', icon: <Scissors size={18} /> },
  { key: 'text', icon: <Type size={18} /> },
  { key: 'export', icon: <Film size={18} /> },
  { key: 'private', icon: <ShieldCheck size={18} />, wide: true, visual: <PrivateVisual /> },
  { key: 'shot', icon: <ImagePlus size={18} />, wide: true, visual: <ShotVisual /> },
];

export const Features = memo(function Features() {
  const t = useT();
  return (
    <section id="features" className="home-section" aria-labelledby="home-features-title">
      <header className="home-section__head">
        <p className="eyebrow home-section__eyebrow">{t('home.features.eyebrow')}</p>
        <h2 id="home-features-title" className="home-section__title">
          {t('home.features.title')}
        </h2>
        <p className="home-section__sub">{t('home.features.sub')}</p>
      </header>
      <ul className="home-features" role="list">
        {FEATURES.map((f) => (
          <li key={f.key} className={cx('home-feature', f.wide && 'home-feature--wide')}>
            <div className="home-feature__text">
              <span className="home-feature__icon" aria-hidden="true">
                {f.icon}
              </span>
              <h3 className="home-feature__title">{t(`home.features.${f.key}.title`)}</h3>
              <p className="home-feature__body">{t(`home.features.${f.key}.body`)}</p>
            </div>
            {f.visual}
          </li>
        ))}
      </ul>
    </section>
  );
});

// ---------------------------------------------------------------------------
// How it works
// ---------------------------------------------------------------------------

function StepRecord() {
  const t = useT();
  return (
    <MiniWindow className="home-step__win">
      <span className="home-step__rec">
        <span className="home-step__rec-dot" />
        {t('home.how.rec')} <span className="tabular">0:12</span>
      </span>
      <span className="home-fv__line home-fv__line--w60" />
      <span className="home-fv__line home-fv__line--w40" />
      <MousePointer2 size={18} className="home-step__cursor" />
    </MiniWindow>
  );
}

function StepPolish() {
  return (
    <div className="home-step__stage" style={{ background: presetCss('dusk') }} aria-hidden="true">
      <MiniWindow className="home-step__win home-step__win--framed">
        <span className="home-fv__line home-fv__line--w60" />
        <span className="home-fv__line home-fv__line--w40" />
        <span className="home-step__zoom" />
      </MiniWindow>
      <span className="home-step__cam" />
    </div>
  );
}

function StepShare() {
  const t = useT();
  return (
    <div className="home-step__export" aria-hidden="true">
      <div className="home-step__formats">
        <span className="is-active">MP4</span>
        <span>GIF</span>
        <span>WebM</span>
        <span>4K</span>
      </div>
      <div className="home-step__progress">
        <span />
      </div>
      <span className="home-step__eta">
        {t('home.how.exporting')} <span className="tabular">72%</span>
      </span>
    </div>
  );
}

const STEPS: Array<{ n: string; key: string; art: ReactNode }> = [
  { n: '01', key: 'step1', art: <StepRecord /> },
  { n: '02', key: 'step2', art: <StepPolish /> },
  { n: '03', key: 'step3', art: <StepShare /> },
];

export const HowItWorks = memo(function HowItWorks() {
  const t = useT();
  return (
    <section id="how" className="home-section" aria-labelledby="home-how-title">
      <header className="home-section__head">
        <p className="eyebrow home-section__eyebrow">{t('home.how.eyebrow')}</p>
        <h2 id="home-how-title" className="home-section__title">
          {t('home.how.title')}
        </h2>
      </header>
      <ol className="home-steps" role="list">
        {STEPS.map((s) => (
          <li key={s.key} className="home-step">
            <div className="home-step__art">{s.art}</div>
            <div className="home-step__text">
              <span className="home-step__n serif" aria-hidden="true">
                {s.n}
              </span>
              <div>
                <h3 className="home-step__title">{t(`home.how.${s.key}.title`)}</h3>
                <p className="home-step__body">{t(`home.how.${s.key}.body`)}</p>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
});

// ---------------------------------------------------------------------------
// Use cases
// ---------------------------------------------------------------------------

const USES: Array<{ key: string; icon: ReactNode }> = [
  { key: 'demos', icon: <Presentation size={16} /> },
  { key: 'bugs', icon: <Bug size={16} /> },
  { key: 'tutorials', icon: <GraduationCap size={16} /> },
  { key: 'social', icon: <Smartphone size={16} /> },
  { key: 'docs', icon: <FileImage size={16} /> },
  { key: 'sales', icon: <Briefcase size={16} /> },
];

export const UseCases = memo(function UseCases() {
  const t = useT();
  return (
    <section className="home-uses" aria-labelledby="home-uses-title">
      <h2 id="home-uses-title" className="home-uses__title">
        {t('home.uses.title')}
      </h2>
      <ul className="home-uses__list" role="list">
        {USES.map((u) => (
          <li key={u.key} className="home-uses__item">
            <span className="home-uses__icon" aria-hidden="true">
              {u.icon}
            </span>
            {t(`home.uses.${u.key}`)}
          </li>
        ))}
      </ul>
    </section>
  );
});

// ---------------------------------------------------------------------------
// FAQ (accessible accordion: buttons with aria-expanded controlling labelled regions)
// ---------------------------------------------------------------------------

const FAQ_COUNT = 7;

function FaqItem({ i, open, onToggle }: { i: number; open: boolean; onToggle: (i: number) => void }) {
  const t = useT();
  const id = useId();
  const btnId = `${id}-q`;
  const panelId = `${id}-a`;
  return (
    <li className={cx('home-faq__item', open && 'is-open')}>
      <h3 className="home-faq__q">
        <button type="button" id={btnId} className="home-faq__btn" aria-expanded={open} aria-controls={panelId} onClick={() => onToggle(i)}>
          <span>{t(`home.faq.q${i}`)}</span>
          <ChevronDown size={18} className="home-faq__chev" aria-hidden="true" />
        </button>
      </h3>
      <div id={panelId} role="region" aria-labelledby={btnId} className="home-faq__panel" inert={!open}>
        <div className="home-faq__panel-inner">
          <p className="home-faq__a">{t(`home.faq.a${i}`)}</p>
        </div>
      </div>
    </li>
  );
}

export const Faq = memo(function Faq() {
  const t = useT();
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  return (
    <section id="faq" className="home-section home-faq" aria-labelledby="home-faq-title">
      <header className="home-faq__head">
        <p className="eyebrow home-section__eyebrow">{t('home.faq.eyebrow')}</p>
        <h2 id="home-faq-title" className="home-section__title">
          {t('home.faq.title')}
        </h2>
      </header>
      <ul className="home-faq__list" role="list">
        {Array.from({ length: FAQ_COUNT }, (_, k) => k + 1).map((i) => (
          <FaqItem key={i} i={i} open={open.has(i)} onToggle={toggle} />
        ))}
      </ul>
    </section>
  );
});

// ---------------------------------------------------------------------------
// Final CTA + footer
// ---------------------------------------------------------------------------

export function FinalCta({ onRecord, onImport }: { onRecord: () => void; onImport: () => void }) {
  const t = useT();
  return (
    <section className="home-final" aria-labelledby="home-final-title">
      <div className="home-final__card">
        <div className="home-final__glow" aria-hidden="true" />
        <Logo size={44} animated className="home-final__logo" />
        <h2 id="home-final-title" className="home-final__title">
          {t('home.final.titleA')} <em className="serif gradient-text">{t('home.final.titleB')}</em>
        </h2>
        <p className="home-final__sub">{t('home.final.sub')}</p>
        <div className="home-final__ctas">
          <Button variant="primary" size="lg" icon={<CircleDot size={18} />} onClick={onRecord}>
            {t('home.cta.record')}
          </Button>
          <Button variant="glass" size="lg" icon={<Upload size={18} />} onClick={onImport}>
            {t('home.cta.import')}
          </Button>
        </div>
      </div>
    </section>
  );
}

export function LanguageSwitch({ className }: { className?: string }) {
  const t = useT();
  const [locale, setLocale] = useLocale();
  return (
    <Segmented
      className={className}
      size="sm"
      aria-label={t('common.language')}
      value={locale}
      onChange={setLocale}
      options={[
        { value: 'en', label: 'EN', title: 'English' },
        { value: 'ru', label: 'RU', title: 'Русский' },
      ]}
    />
  );
}

export function Footer() {
  const t = useT();
  return (
    <footer className="home-footer">
      <div className="home-footer__inner">
        <div className="home-footer__brand">
          <Logo size={24} wordmark />
          <p className="home-footer__tagline">
            {t('home.footer.tagline')}
            <span aria-hidden="true"> · </span>
            <span className="home-footer__privacy">{t('home.footer.privacy')}</span>
          </p>
        </div>
        <div className="home-footer__end">
          <LanguageSwitch />
          <ThemeToggle size="sm" />
          <span className="home-footer__copy tabular">© {new Date().getFullYear()} Glint</span>
        </div>
      </div>
    </footer>
  );
}
