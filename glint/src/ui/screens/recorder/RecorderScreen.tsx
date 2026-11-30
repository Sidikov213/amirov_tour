/** Recorder screen: setup → (picker) → countdown → recording HUD → processing → editor. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { saveFile } from '../../../app/saveFile';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { Button, LanguageSwitch, Logo, Modal, openLayerCount, toast } from '../../kit';
import { t, useLocale, useT } from '../../../i18n';
import { navigate, parseRoute, type Route } from '../../../app/router';
import { createFromRecording, importFile } from '../../../app/projectService';
import { ScreenRecorder, isRecordingSupported, type RecorderOptions, type RecordingResult } from '../../../recorder/recorder';
import { SetupView } from './SetupView';
import { Countdown } from './Countdown';
import { PipPortal, RecordingHud, usePip } from './Hud';
import { DeniedView, ErrorView, ProcessingView, UnsupportedView } from './StatusViews';
import { loadOptions, saveOptions, isAbort } from './options';
import { useRecorderState } from './hooks';
import { notifyLibraryChanged } from '../home/libraryEvents';
import './recorder.css';

type View =
  | { kind: 'main' }
  | { kind: 'processing'; message?: 'import' }
  | { kind: 'error'; message: string; raw?: RecordingResult }
  | { kind: 'denied' | 'notfound' };

/** A held navigation: where to, and the history entry to traverse to when it was Back / Forward. */
interface LeaveTarget {
  route: Route;
  historyKey: string | null;
}

// The slice of the Navigation API used here (Chromium; not in TypeScript's DOM lib yet).
interface NavigateEventLike extends Event {
  readonly navigationType: 'push' | 'replace' | 'reload' | 'traverse';
  readonly destination: { readonly url: string; readonly key: string; readonly sameDocument: boolean };
}
interface NavigationLike extends EventTarget {
  traverseTo(key: string): { committed: Promise<unknown>; finished: Promise<unknown> };
}
const navigationApi = (): NavigationLike | null => (window as unknown as { navigation?: NavigationLike }).navigation ?? null;

/**
 * The screen is going away mid-capture without "Discard" (a navigation the browser wouldn't let us
 * hold): finish the recording into a project rather than dropping it, and say where it went.
 */
async function keepInBackground(rec: ScreenRecorder): Promise<void> {
  const id = 'rec-kept-in-background';
  toast.info(t('recorder.keptSaving'), { id, duration: 0 });
  try {
    const project = await createFromRecording(await rec.stop());
    notifyLibraryChanged();
    toast.success(t('recorder.keptSaved'), {
      id,
      action: { label: t('common.open'), onClick: () => navigate({ name: 'edit', id: project.id }) },
    });
  } catch (e) {
    console.error('[recorder] saving the interrupted recording failed', e);
    toast.error(t('recorder.errorGeneric'), { id });
  }
}

export function RecorderScreen() {
  const t = useT();
  const [locale] = useLocale();
  useEffect(() => {
    document.title = `${t('recorder.title')} — ${t('common.appName')}`;
  }, [locale, t]);
  const [rec] = useState(() => new ScreenRecorder());
  const state = useRecorderState(rec);
  const [options, setOptions] = useState<RecorderOptions>(loadOptions);
  const [view, setView] = useState<View>({ kind: 'main' });
  const [progress, setProgress] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  /** Where the user tried to go (browser Back / an edited URL) while recording; asks before discarding. */
  const [leaveTo, setLeaveTo] = useState<LeaveTarget | null>(null);
  const supported = useMemo(() => isRecordingSupported(), []);

  const mounted = useRef(true);
  const finishing = useRef(false);
  const startingRef = useRef(false);
  const leaving = useRef(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const pip = usePip(() => undefined);
  const closePip = pip.close;

  const patchOptions = useCallback((patch: Partial<RecorderOptions>) => {
    setOptions((o) => {
      const next = { ...o, ...patch };
      saveOptions(next);
      return next;
    });
  }, []);

  // A persisted "on" for mic/camera must not trigger a permission prompt on page load.
  useEffect(() => {
    const o = optionsRef.current;
    const check = async (name: 'microphone' | 'camera', patch: Partial<RecorderOptions>) => {
      try {
        const s = await navigator.permissions.query({ name: name as PermissionName });
        if (s.state !== 'granted' && mounted.current) patchOptions(patch);
      } catch {
        if (mounted.current) patchOptions(patch);
      }
    };
    if (o.mic) void check('microphone', { mic: false });
    if (o.webcam) void check('camera', { webcam: false });
  }, [patchOptions]);

  // Cleanup on unmount: never drop footage silently; cancel only a capture that hasn't recorded anything.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (finishing.current) {
        /* a finished recording is being handed to the editor */
      } else if (rec.state === 'recording' || rec.state === 'paused' || rec.state === 'stopping') {
        finishing.current = true; // a Stop already in flight must not create a second project via finish()
        void keepInBackground(rec);
      } else {
        rec.cancel();
      }
      rec.stopCameraPreview();
    };
  }, [rec]);
  useEffect(() => () => closePip(), [closePip]);

  // --- finishing a recording -------------------------------------------------
  const finish = useCallback(
    async (result: RecordingResult) => {
      if (finishing.current) return;
      finishing.current = true;
      closePip();
      setProgress(0);
      setView({ kind: 'processing' });
      try {
        const project = await createFromRecording(result, (p) => mounted.current && setProgress(p));
        navigate({ name: 'edit', id: project.id }, true);
      } catch (e) {
        console.error('[recorder] createFromRecording failed', e);
        finishing.current = false;
        if (!mounted.current) return;
        const msg = e instanceof Error && /empty|nothing was captured/i.test(e.message) ? t('recorder.errorEmpty') : t('recorder.errorGeneric');
        setView({ kind: 'error', message: msg, raw: result });
      }
    },
    [closePip, t],
  );

  useEffect(() => {
    if (state === 'done' && rec.result) void finish(rec.result);
    if (state === 'error' && !finishing.current) {
      closePip();
      setView({ kind: 'error', message: t('recorder.errorEmpty') });
    }
  }, [state, rec, finish, closePip, t]);

  // The share ending before the recording started comes through as an AbortError event.
  useEffect(
    () =>
      rec.on('error', (e) => {
        if (isAbort(e)) toast.info(t('recorder.shareEnded'), { id: 'rec-share-ended' });
        else console.error('[recorder]', e);
      }),
    [rec, t],
  );

  // --- actions ----------------------------------------------------------------
  const resetToSetup = useCallback(() => {
    finishing.current = false;
    startingRef.current = false;
    setStarting(false);
    setView({ kind: 'main' });
  }, []);

  const start = useCallback(async () => {
    if (startingRef.current || !['idle', 'done', 'error'].includes(rec.state)) return;
    startingRef.current = true;
    setStarting(true);
    setView({ kind: 'main' });
    const t0 = performance.now();
    try {
      // getDisplayMedia is called synchronously inside acquire(), so the click's user activation is used for it first.
      const acquiring = rec.acquire(optionsRef.current);
      if (pip.supported) void pip.open();
      await acquiring;
      await rec.start();
    } catch (e) {
      closePip();
      if (!mounted.current) return;
      if (rec.state !== 'idle') rec.cancel();
      const name = e instanceof Error ? e.name : '';
      const message = e instanceof Error ? e.message : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        // A dismissed picker also reports NotAllowedError; only treat quick / system-level refusals as "blocked".
        const blocked = /system/i.test(message) || performance.now() - t0 < 350;
        if (blocked) setView({ kind: 'denied' });
      } else if (name === 'NotFoundError' || name === 'NotReadableError') {
        setView({ kind: 'notfound' });
      } else if (!isAbort(e)) {
        console.error('[recorder] start failed', e);
        setView({ kind: 'error', message: t('recorder.errorGeneric') });
      }
    } finally {
      startingRef.current = false;
      if (mounted.current) setStarting(false);
    }
  }, [rec, pip, closePip, t]);

  const stop = useCallback(async () => {
    try {
      const result = await rec.stop();
      await finish(result);
    } catch (e) {
      if (!isAbort(e) && rec.state !== 'done') console.error('[recorder] stop failed', e);
    }
  }, [rec, finish]);

  const discard = useCallback(() => {
    closePip();
    rec.cancel();
    resetToSetup();
  }, [rec, closePip, resetToSetup]);

  const cancelCountdown = useCallback(() => rec.cancel(), [rec]);

  const actions = useMemo(
    () => ({ onPause: () => rec.pause(), onResume: () => rec.resume(), onStop: () => void stop(), onDiscard: discard }),
    [rec, stop, discard],
  );

  const importVideo = useCallback(
    async (file: File) => {
      setProgress(0);
      setView({ kind: 'processing', message: 'import' });
      try {
        const project = await importFile(file, (p) => mounted.current && setProgress(p));
        navigate({ name: 'edit', id: project.id }, true);
      } catch (e) {
        console.error('[recorder] import failed', e);
        if (mounted.current) {
          toast.error(t('recorder.importFailed'));
          setView({ kind: 'main' });
        }
      }
    },
    [t],
  );

  // Enter / Space start the recording when nothing else has focus.
  useEffect(() => {
    if (view.kind !== 'main' || state !== 'idle' || !supported) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      if (el && el !== document.body && el.tagName !== 'HTML') return;
      if (openLayerCount() > 0) return;
      e.preventDefault();
      void start();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view.kind, state, supported, start]);

  // Browser Back / Forward or an edited URL would unmount this screen mid-capture. Where the Navigation
  // API can cancel that navigation, ask first (while the capture is being finalised, just stay: the
  // editor opens next). Where it can't, the unmount cleanup keeps the recording as a project instead.
  const capturing = state === 'recording' || state === 'paused';
  const holdNavigation = capturing || state === 'stopping';
  useEffect(() => {
    const nav = navigationApi();
    if (!holdNavigation || !nav) return;
    const onNavigate = (event: Event) => {
      const e = event as NavigateEventLike;
      if (leaving.current || finishing.current || !e.cancelable || !e.destination.sameDocument) return;
      const route = parseRoute(new URL(e.destination.url).hash);
      if (route.name === 'record') return;
      e.preventDefault();
      if (rec.state === 'recording' || rec.state === 'paused') {
        setLeaveTo({ route, historyKey: e.navigationType === 'traverse' ? e.destination.key : null });
      }
    };
    nav.addEventListener('navigate', onNavigate);
    return () => nav.removeEventListener('navigate', onNavigate);
  }, [holdNavigation, rec]);
  useEffect(() => {
    if (!capturing) setLeaveTo(null);
  }, [capturing]);

  const discardAndLeave = useCallback(() => {
    const target = leaveTo;
    setLeaveTo(null);
    if (!target) return;
    leaving.current = true;
    closePip();
    rec.cancel();
    // Finish the navigation the user started: Back stays Back (the history entry isn't duplicated).
    const nav = navigationApi();
    if (target.historyKey && nav) {
      const { committed, finished } = nav.traverseTo(target.historyKey);
      committed.catch(() => navigate(target.route, true));
      finished.catch(() => undefined);
    } else {
      navigate(target.route);
    }
  }, [leaveTo, rec, closePip]);

  const active = state === 'countdown' || capturing;
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = t('recorder.beforeUnload');
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [active, t]);

  const saveRaw = (raw: RecordingResult) => {
    void saveFile(raw.screen, `glint-recording.${raw.screenMimeType.includes('mp4') ? 'mp4' : 'webm'}`);
  };

  // --- render -----------------------------------------------------------------
  let body: React.ReactNode;
  if (view.kind === 'processing') {
    body = <ProcessingView progress={progress} message={view.message === 'import' ? t('recorder.processingImport') : undefined} />;
  } else if (view.kind === 'error') {
    const raw = view.raw;
    body = <ErrorView message={view.message} onRetry={() => { rec.cancel(); resetToSetup(); }} onSaveRaw={raw ? () => saveRaw(raw) : undefined} />;
  } else if (view.kind === 'denied' || view.kind === 'notfound') {
    body = <DeniedView kind={view.kind} onRetry={() => { resetToSetup(); void start(); }} onBack={resetToSetup} />;
  } else if (!supported) {
    body = <UnsupportedView onImport={(f) => void importVideo(f)} />;
  } else if (state === 'stopping' || state === 'done') {
    body = <ProcessingView progress={null} message={t('recorder.processingFinishing')} />;
  } else if (state === 'recording' || state === 'paused') {
    body = (
      <RecordingHud
        rec={rec}
        state={state}
        showMic={options.mic && !rec.warnings.some((w) => /icrophone/.test(w))}
        pipSupported={pip.supported}
        pipOpen={!!pip.win}
        onTogglePip={() => (pip.win ? pip.close() : void pip.open())}
        {...actions}
      />
    );
  } else {
    body = (
      <SetupView
        rec={rec}
        options={options}
        onChange={patchOptions}
        busy={starting || state === 'acquiring' || state === 'ready' || state === 'countdown'}
        counting={state === 'countdown'}
        onStart={() => void start()}
      />
    );
  }

  const showNav = !active && view.kind !== 'processing' && state !== 'stopping' && state !== 'done';

  return (
    <div className="rec-page">
      <header className="rec-top">
        <div className="rec-top__left">
          {showNav ? (
            <>
              <a href="#/" className="rec-top__logo" aria-label="Glint">
                <Logo size={22} wordmark />
              </a>
              <Button variant="ghost" size="sm" icon={<ArrowLeft size={15} />} onClick={() => navigate({ name: 'home' })}>
                {t('recorder.back')}
              </Button>
            </>
          ) : (
            <Logo size={22} wordmark />
          )}
        </div>
        <div className="rec-top__right">
          <span className="rec-top__meta">{t('recorder.localOnly')}</span>
          {/* The landing's plain "EN / RU" text switch (the dense editor keeps its icon menu). */}
          <LanguageSwitch variant="text" />
        </div>
      </header>
      <div className="rec-body">{body}</div>
      {state === 'countdown' && <Countdown rec={rec} initial={options.countdown} onCancel={cancelCountdown} />}
      {pip.win && <PipPortal win={pip.win} rec={rec} state={state} actions={actions} />}
      <Modal
        open={leaveTo !== null && capturing}
        onClose={() => setLeaveTo(null)}
        size="sm"
        title={t('recorder.leaveTitle')}
        description={t('recorder.leaveBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setLeaveTo(null)} data-autofocus>
              {t('recorder.discardKeep')}
            </Button>
            <Button variant="danger" icon={<Trash2 size={15} />} onClick={discardAndLeave}>
              {t('recorder.leaveConfirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}
