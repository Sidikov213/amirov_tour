/**
 * OWNER: agent "home". Landing page + app home on the light "paper" surface: header, an editorial hero
 * with the live compositor demo framed as a camera monitor, the project library (first after the hero
 * when it has projects), the product sections, and the global import behaviours (drop anywhere, paste,
 * file picker) with a progress dialog.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { ProjectSummary } from '../../../core/types';
import { LOCALES, t, useLocale, useT, type Locale } from '../../../i18n';
import { navigate } from '../../../app/router';
import { listProjects, onProjectsChanged } from '../../../storage/db';
import { isRecordingSupported } from '../../../recorder/recorder';
import { Dropzone, Kbd, Logo, Modal, Progress, cx, radioGroupKeyDown, rovingTabIndex, toast } from '../../kit';
import { HeroDemo } from './HeroDemo';
import { Library } from './Library';
import { BeforeAfter, Compare, Faq, Features, Footer, HowItWorks } from './Sections';
import { IMPORT_ACCEPT, importErrorText, useImporter, type ImportKind } from './useImporter';
import { onLibraryChanged } from './libraryEvents';
import './home.css';

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

function useProjects() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const reported = useRef(false);
  const reload = useCallback(async () => {
    try {
      const list = await listProjects();
      setProjects(list);
      reported.current = false;
    } catch (e) {
      setProjects((p) => p ?? []);
      if (!reported.current) {
        reported.current = true;
        toast.error(t('home.lib.loadError'), { description: importErrorText(e) });
      }
    }
  }, []);
  useEffect(() => {
    void reload();
    // Another tab (or the editor in this one) may have changed the library.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    // Writes elsewhere (a recording saved in the background, another tab's editor autosaving) can come
    // in bursts: coalesce them into one reload.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChanged = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void reload(), 150);
    };
    const offLocal = onLibraryChanged(onChanged);
    const offStorage = onProjectsChanged(onChanged);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      offLocal();
      offStorage();
      clearTimeout(timer);
    };
  }, [reload]);
  return { projects, reload };
}

const prefersReducedMotion = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}

function useScrolled(threshold = 8): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > threshold);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [threshold]);
  return scrolled;
}

// ---------------------------------------------------------------------------
// Language: plain "EN / RU" text, still an ARIA radio group (arrow keys move the choice)
// ---------------------------------------------------------------------------

const NATIVE: Record<Locale, string> = { en: 'English', ru: 'Русский' };

function LangSwitch() {
  const t = useT();
  const [locale, setLocale] = useLocale();
  return (
    <div className="home-lang" role="radiogroup" aria-label={t('common.language')} onKeyDown={(e: KeyboardEvent<HTMLElement>) => radioGroupKeyDown(e)}>
      {LOCALES.map((l, i) => (
        <span key={l} className="home-lang__item">
          {i > 0 && (
            <span className="home-lang__sep" aria-hidden="true">
              /
            </span>
          )}
          <button
            type="button"
            role="radio"
            aria-checked={locale === l}
            aria-label={`${l.toUpperCase()} · ${NATIVE[l]}`}
            lang={l}
            tabIndex={rovingTabIndex(locale === l, i, true)}
            className={cx('home-lang__opt', locale === l && 'is-on')}
            onClick={() => setLocale(l)}
          >
            {l.toUpperCase()}
          </button>
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

function Header({ hasProjects, onRecord }: { hasProjects: boolean; onRecord: () => void }) {
  const t = useT();
  const scrolled = useScrolled();
  const link = (id: string, label: string) => (
    <a
      href={`#${id}`}
      className="home-nav__link"
      onClick={(e: MouseEvent) => {
        e.preventDefault();
        scrollToId(id);
      }}
    >
      {label}
    </a>
  );
  return (
    <header className={cx('home-nav', scrolled && 'is-scrolled')}>
      <div className="home-wrap home-nav__inner">
        <a
          href="#/"
          className="home-nav__brand"
          aria-label={t('home.nav.home')}
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          }}
        >
          <Logo size={24} wordmark />
        </a>
        <nav className="home-nav__links" aria-label={t('home.nav.label')}>
          {hasProjects && link('projects', t('home.nav.projects'))}
          {link('how', t('home.nav.how'))}
          {link('features', t('home.nav.features'))}
          {link('faq', t('home.nav.faq'))}
        </nav>
        <div className="home-nav__actions">
          <LangSwitch />
          <button type="button" className="home-btn home-btn--primary home-btn--sm" onClick={onRecord}>
            <span className="home-btn__dot" aria-hidden="true" />
            {t('home.cta.recordShort')}
          </button>
        </div>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// Hero
// ---------------------------------------------------------------------------

function Hero({ onRecord, onImport, onPaste, recordingSupported }: { onRecord: () => void; onImport: () => void; onPaste: () => void; recordingSupported: boolean }) {
  const t = useT();
  return (
    <section className="home-hero" aria-labelledby="home-hero-title">
      <div className="home-wrap home-hero__grid">
        <h1 id="home-hero-title" className="home-hero__title">
          <span>{t('home.hero.titleA')}</span> <span>{t('home.hero.titleB')}</span>
        </h1>
        <div className="home-hero__aside">
          <p className="home-hero__sub">{t('home.hero.sub')}</p>
          <div className="home-hero__ctas">
            <button type="button" className="home-btn home-btn--primary home-btn--lg" onClick={onRecord}>
              <span className="home-btn__dot" aria-hidden="true" />
              {t('home.cta.record')}
            </button>
            <button type="button" className="home-btn home-btn--outline home-btn--lg" onClick={onImport}>
              {t('home.cta.import')}
            </button>
          </div>
          {!recordingSupported && (
            <p className="home-hero__note" role="note">
              {t('home.hero.unsupported')}
            </p>
          )}
          <p className="home-hero__hint">
            {t('home.hero.dropHint')}{' '}
            <button type="button" className="home-link" onClick={onPaste}>
              {t('home.hero.paste')}
            </button>{' '}
            <Kbd shortcut="Mod+V" size="sm" />
          </p>
        </div>
        <p className="home-hero__meta">
          {/* Items never break inside, and a separator never starts a line. */}
          {t('home.hero.meta')
            .split(' · ')
            .map((item, i, all) => (
              <span key={i} className="home-hero__metaItem">
                {item}
                {i < all.length - 1 ? ' ·' : ''}
              </span>
            ))
            .flatMap((el, i) => (i ? [' ', el] : [el]))}
        </p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Import progress dialog
// ---------------------------------------------------------------------------

const IMPORT_TITLE: Record<ImportKind, string> = {
  video: 'home.import.titleVideo',
  image: 'home.import.titleImage',
  file: 'home.import.titleFile',
};

function ImportDialog({ open, kind, progress }: { open: boolean; kind: ImportKind; progress: number | null }) {
  const t = useT();
  return (
    <Modal
      open={open}
      onClose={() => {}}
      closeOnBackdrop={false}
      closeOnEscape={false}
      hideCloseButton
      size="sm"
      aria-label={t(IMPORT_TITLE[kind])}
      className="home-import"
    >
      <div className="home-import__body">
        <h2 className="home-import__title">{t(IMPORT_TITLE[kind])}</h2>
        <p className="home-import__desc">{t('home.import.desc')}</p>
        <div className="home-import__progress" aria-live="polite">
          <Progress value={progress} size="sm" label={t('home.import.progress')} showValue={progress != null} />
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export function HomeScreen() {
  const t = useT();
  const [locale] = useLocale();
  const { projects, reload } = useProjects();
  const { busy, modalOpen, importFiles, pasteFromClipboard } = useImporter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [recordingSupported] = useState(() => isRecordingSupported());
  const lastKind = useRef<ImportKind>('file');
  if (busy) lastKind.current = busy.kind;

  // The recorder page explains unsupported browsers itself, so the CTA always goes there.
  const startRecording = useCallback(() => navigate({ name: 'record' }), []);
  const openPicker = useCallback(() => fileRef.current?.click(), []);

  useEffect(() => {
    document.title = `${t('common.appName')} — ${t('common.tagline')}`;
  }, [locale, t]);

  const hasProjects = !!projects && projects.length > 0;

  return (
    <div className="home" data-surface="paper">
      <a
        className="home-skip"
        href="#home-main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('home-main')?.focus();
        }}
      >
        {t('home.skip')}
      </a>
      <Header hasProjects={hasProjects} onRecord={startRecording} />
      <main id="home-main" tabIndex={-1} className="home-main">
        <Hero onRecord={startRecording} onImport={openPicker} onPaste={pasteFromClipboard} recordingSupported={recordingSupported} />
        <div className="home-wrap">
          {/* Returning visitors see their projects first, right under the hero text; the demo follows. */}
          {hasProjects && <Library projects={projects} onChanged={reload} onRecord={startRecording} />}
          <div className={cx('home-hero__media', hasProjects && 'home-hero__media--after-lib')}>
            <HeroDemo />
          </div>
          <HowItWorks />
          <Features />
          <BeforeAfter />
          <Compare />
          <Faq />
        </div>
      </main>
      <Footer />

      <input
        ref={fileRef}
        type="file"
        accept={IMPORT_ACCEPT}
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) importFiles(files);
        }}
      />
      <Dropzone global multiple={false} accept={IMPORT_ACCEPT} onFiles={importFiles} overlayLabel={t('home.drop.overlay')} className="home-dropzone" />
      <ImportDialog open={modalOpen} kind={busy?.kind ?? lastKind.current} progress={busy?.progress ?? null} />
    </div>
  );
}
