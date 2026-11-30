/**
 * OWNER: agent "home". Landing page + app home: sticky nav, hero with the live compositor demo,
 * project library, marketing sections, and the global import behaviours (drop anywhere, paste,
 * file picker) with a progress dialog.
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { ClipboardPaste, CircleDot, Info, MousePointerClick, ShieldCheck, Upload, WifiOff, Droplet, MonitorPlay } from 'lucide-react';
import type { ProjectSummary } from '../../../core/types';
import { t, useLocale, useT } from '../../../i18n';
import { navigate } from '../../../app/router';
import { listProjects, onProjectsChanged } from '../../../storage/db';
import { isRecordingSupported } from '../../../recorder/recorder';
import { Button, Dropzone, Kbd, LanguageSwitch, Logo, Modal, Progress, ThemeToggle, cx, toast } from '../../kit';
import { HeroDemo } from './HeroDemo';
import { Library } from './Library';
import { Faq, Features, FinalCta, Footer, HowItWorks, UseCases } from './Sections';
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

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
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
// Nav
// ---------------------------------------------------------------------------

function Nav({ hasProjects, onRecord }: { hasProjects: boolean; onRecord: () => void }) {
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
      <div className="home-nav__inner">
        <a
          href="#/"
          className="home-nav__brand"
          aria-label={t('home.nav.home')}
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          }}
        >
          <Logo size={28} wordmark />
        </a>
        <nav className="home-nav__links" aria-label={t('home.nav.label')}>
          {hasProjects && link('projects', t('home.nav.projects'))}
          {link('features', t('home.nav.features'))}
          {link('how', t('home.nav.how'))}
          {link('faq', t('home.nav.faq'))}
        </nav>
        <div className="home-nav__actions">
          <LanguageSwitch className="home-nav__lang" />
          <ThemeToggle size="sm" />
          <Button variant="primary" size="sm" icon={<CircleDot size={15} />} onClick={onRecord} className="home-nav__cta">
            <span className="home-nav__cta-long">{t('home.cta.record')}</span>
            <span className="home-nav__cta-short">{t('home.cta.recordShort')}</span>
          </Button>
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
      <div className="home-hero__inner">
        <div className="home-hero__copy">
          <p className="home-hero__eyebrow">
            <span className="home-hero__eyebrow-dot" aria-hidden="true" />
            {t('home.hero.eyebrow')}
          </p>
          <h1 id="home-hero-title" className="home-hero__title">
            {t('home.hero.titleA')} <em className="home-hero__shine serif gradient-text">{t('home.hero.titleB')}</em>
          </h1>
          <p className="home-hero__sub">{t('home.hero.sub')}</p>
          <div className="home-hero__ctas">
            <Button variant="primary" size="lg" icon={<CircleDot size={18} />} onClick={onRecord}>
              {t('home.cta.record')}
            </Button>
            <Button variant="secondary" size="lg" icon={<Upload size={18} />} onClick={onImport}>
              {t('home.cta.import')}
            </Button>
          </div>
          {!recordingSupported && (
            <p className="home-hero__note" role="note">
              <Info size={15} aria-hidden="true" />
              {t('home.hero.unsupported')}
            </p>
          )}
          <ul className="home-hero__chips" role="list">
            <li className="home-chip">
              <MousePointerClick size={14} aria-hidden="true" />
              {t('home.hero.chipDrop')}
            </li>
            <li>
              <button type="button" className="home-chip home-chip--button" onClick={onPaste}>
                <ClipboardPaste size={14} aria-hidden="true" />
                {t('home.hero.chipPaste')}
                <Kbd shortcut="Mod+V" size="sm" />
              </button>
            </li>
          </ul>
        </div>
        <div className="home-hero__demo">
          <HeroDemo />
        </div>
      </div>
      <ul className="home-trust" role="list" aria-label={t('home.hero.trustLabel')}>
        <li>
          <ShieldCheck size={16} aria-hidden="true" />
          {t('home.hero.trustPrivate')}
        </li>
        <li>
          <WifiOff size={16} aria-hidden="true" />
          {t('home.hero.trustOffline')}
        </li>
        <li>
          <Droplet size={16} aria-hidden="true" />
          {t('home.hero.trustWatermark')}
        </li>
        <li>
          <MonitorPlay size={16} aria-hidden="true" />
          {t('home.hero.trust4k')}
        </li>
      </ul>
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
        <Logo size={44} animated className="home-import__logo" />
        <h2 className="home-import__title">{t(IMPORT_TITLE[kind])}</h2>
        <p className="home-import__desc">{t('home.import.desc')}</p>
        <div className="home-import__progress" aria-live="polite">
          <Progress value={progress} size="md" label={t('home.import.progress')} showValue={progress != null} />
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

/**
 * Decorative CSS loops (`.home-anim` subtrees) are paused by default and only run while they are on
 * screen: one IntersectionObserver toggles `.is-inview`. An idle landing page then costs ~0% CPU.
 */
function useInViewAnimations(rootRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const els = root.querySelectorAll<HTMLElement>('.home-anim');
    if (typeof IntersectionObserver === 'undefined') {
      els.forEach((el) => el.classList.add('is-inview'));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) e.target.classList.toggle('is-inview', e.isIntersecting);
    });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [rootRef]);
}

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

  const rootRef = useRef<HTMLDivElement>(null);
  useInViewAnimations(rootRef);

  return (
    <div className="home" ref={rootRef}>
      <div className="home__backdrop" aria-hidden="true" />
      <a className="home-skip" href="#home-main" onClick={(e) => {
        e.preventDefault();
        document.getElementById('home-main')?.focus();
      }}>
        {t('home.skip')}
      </a>
      <Nav hasProjects={hasProjects} onRecord={startRecording} />
      <main id="home-main" tabIndex={-1} className="home-main">
        <Hero onRecord={startRecording} onImport={openPicker} onPaste={pasteFromClipboard} recordingSupported={recordingSupported} />
        {hasProjects && <Library projects={projects} onChanged={reload} onRecord={startRecording} />}
        <Features />
        <HowItWorks />
        <UseCases />
        <Faq />
        <FinalCta onRecord={startRecording} onImport={openPicker} />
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
