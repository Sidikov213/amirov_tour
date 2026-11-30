/**
 * Export dialog: settings → progress → done (video) or inline actions (image projects).
 * Wraps core/export/exporter.ts. State machine lives here; views are in sibling files.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, toast } from '../../../kit';
import { useT } from '../../../../i18n';
import { useEditor } from '../../../../state/editorStore';
import { exportImage, exportSize, exportVideo, isAbortError, ExportError, suggestFileName } from '../../../../core/export/exporter';
import type { ExportOptions, ExportProgress, ExportResult, ImageExportOptions, Size } from '../../../../core/types';
import { getOutputDuration } from '../../../../core/timeline';
import { player } from '../../../../app/player';
import { loadPrefs, savePrefs, triggerDownload } from './prefs';
import { VideoSettings } from './VideoSettings';
import { ImageSettings } from './ImageSettings';
import { AutoZoomWaitView, ProgressView } from './ProgressView';
import { DoneView } from './DoneView';
import { ErrorView } from './ErrorView';
import './export.css';

type Phase =
  | { name: 'settings' }
  /** Export requested while auto-zoom is still analysing: the project is snapshotted once it settles. */
  | { name: 'waiting' }
  | { name: 'running'; confirmCancel: boolean }
  | { name: 'done'; result: ExportResult; url: string; options: ExportOptions; duration: number; size: Size }
  | { name: 'error'; error: unknown };

const IDLE_PROGRESS: ExportProgress = { stage: 'preparing', progress: 0 };

/**
 * Resolves once the auto-zoom analysis is no longer running (done, failed, superseded by another
 * project), or early when `skip` resolves or `signal` aborts. Auto zooms are written to the project
 * before the status leaves 'running', so a snapshot taken afterwards contains them.
 */
function settleAutoZoom(signal: AbortSignal, skip: Promise<void>): Promise<void> {
  return new Promise<void>((resolve) => {
    const projectId = useEditor.getState().project?.id;
    const settled = (s: ReturnType<typeof useEditor.getState>): boolean => s.autoZoom.status !== 'running' || s.project?.id !== projectId;
    if (signal.aborted || settled(useEditor.getState())) return resolve();
    let finished = false;
    const finish = (): void => {
      if (finished) return;
      finished = true;
      unsubscribe();
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const unsubscribe = useEditor.subscribe((s) => {
      if (settled(s)) finish();
    });
    signal.addEventListener('abort', finish, { once: true });
    void skip.then(finish);
  });
}

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const project = useEditor((s) => s.project);
  const media = useEditor((s) => s.media);

  const [video, setVideo] = useState<ExportOptions>(() => loadPrefs().video);
  const [image, setImage] = useState<ImageExportOptions>(() => loadPrefs().image);
  const [phase, setPhase] = useState<Phase>({ name: 'settings' });
  const [progress, setProgress] = useState<ExportProgress>(IDLE_PROGRESS);
  const [frameBusy, setFrameBusy] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  /** Ends the auto-zoom wait early ("Export now without auto-zoom"). */
  const skipWaitRef = useRef<(() => void) | null>(null);
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => savePrefs(video, image), [video, image]);

  const releaseWake = useCallback(() => {
    const w = wakeRef.current;
    wakeRef.current = null;
    w?.release().catch(() => undefined);
  }, []);

  const revokeUrl = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  }, []);

  // The preview never plays behind the dialog: no sound under a modal, and its decoder and compositor
  // would take CPU from the encoder.
  useEffect(() => {
    if (open) player.pause();
  }, [open]);

  // Reset to a clean state each time the dialog closes (also revokes the preview URL).
  useEffect(() => {
    if (open) return;
    abortRef.current?.abort();
    abortRef.current = null;
    releaseWake();
    revokeUrl();
    setPhase({ name: 'settings' });
    setProgress(IDLE_PROGRESS);
  }, [open, releaseWake, revokeUrl]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      wakeRef.current?.release().catch(() => undefined);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  // Re-acquire the wake lock if the tab was hidden and comes back mid-export.
  const running = phase.name === 'running';
  useEffect(() => {
    if (!running) return;
    const onVis = () => {
      if (document.visibilityState === 'visible' && !wakeRef.current) void acquireWake();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);

    async function acquireWake() {
      try {
        wakeRef.current = (await navigator.wakeLock?.request('screen')) ?? null;
        wakeRef.current?.addEventListener('release', () => (wakeRef.current = null));
      } catch {
        /* denied / unsupported */
      }
    }
  }, [running]);

  const isImage = project?.kind === 'image';

  const startVideo = useCallback(
    async () => {
      const startId = useEditor.getState().project?.id;
      if (!startId || !useEditor.getState().media) return;
      player.pause();
      const ctl = new AbortController();
      abortRef.current = ctl;
      setProgress(IDLE_PROGRESS);
      // Auto-zoom still analysing: wait for it (or for "Export now without auto-zoom") so the export
      // never silently ships without the zooms the editor is about to add.
      if (useEditor.getState().autoZoom.status === 'running') {
        setPhase({ name: 'waiting' });
        await settleAutoZoom(ctl.signal, new Promise<void>((r) => (skipWaitRef.current = r)));
        skipWaitRef.current = null;
        if (ctl.signal.aborted) {
          if (abortRef.current === ctl) abortRef.current = null;
          setPhase({ name: 'settings' });
          return;
        }
      }
      // Freeze what is being exported (taken now, after any analysis) so edits after starting can't
      // desync the "done" info.
      const { project: snapshot, media: snapMedia } = useEditor.getState();
      if (!snapshot || !snapMedia || snapshot.id !== startId || snapshot.kind !== 'video') {
        if (abortRef.current === ctl) abortRef.current = null;
        setPhase({ name: 'settings' });
        return;
      }
      setPhase({ name: 'running', confirmCancel: false });
      try {
        wakeRef.current = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null;
      } catch {
        /* unsupported */
      }
      try {
        const result = await exportVideo(snapshot, snapMedia, video, {
          signal: ctl.signal,
          onProgress: (p) => !ctl.signal.aborted && setProgress(p),
        });
        if (ctl.signal.aborted) return;
        revokeUrl();
        const url = URL.createObjectURL(result.blob);
        urlRef.current = url;
        setPhase({ name: 'done', result, url, options: video, duration: getOutputDuration(snapshot.clips ?? []), size: exportSize(snapshot, video) });
      } catch (e) {
        if (isAbortError(e) || ctl.signal.aborted) {
          setPhase({ name: 'settings' });
        } else {
          console.error('[export]', e);
          setPhase({ name: 'error', error: e });
        }
      } finally {
        releaseWake();
        if (abortRef.current === ctl) abortRef.current = null;
      }
    },
    [video, releaseWake, revokeUrl],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const requestClose = useCallback(() => {
    if (phase.name === 'running') {
      setPhase({ name: 'running', confirmCancel: true });
      return;
    }
    onClose();
  }, [phase.name, onClose]);

  const saveFrame = useCallback(async () => {
    if (!project || !media || frameBusy) return;
    setFrameBusy(true);
    try {
      const at = useEditor.getState().playhead;
      const r = await exportImage(project, media, { format: 'png', scale: 1 }, at);
      triggerDownload(r.blob, r.fileName || suggestFileName(project, 'png'));
      toast.success(t('export.frameSaved'));
    } catch (e) {
      console.error('[export] frame', e);
      toast.error(t('export.frameFailed'), { description: e instanceof ExportError ? t(`export.error.${e.code}`) : undefined });
    } finally {
      setFrameBusy(false);
    }
  }, [project, media, frameBusy, t]);

  const backToSettings = useCallback(() => {
    revokeUrl();
    setPhase({ name: 'settings' });
  }, [revokeUrl]);

  const title = ((): string => {
    if (!project) return t('export.title');
    if (isImage) return t('export.titleImage');
    if (phase.name === 'waiting') return t('export.wait.title');
    if (phase.name === 'running') return t('export.progress.title');
    if (phase.name === 'done') return phase.options.format === 'gif' ? t('export.done.titleGif') : t('export.done.title');
    if (phase.name === 'error') return t('export.error.title');
    return t('export.title');
  })();

  const locked = phase.name === 'running';

  let body: React.ReactNode = null;
  if (!project || !media) {
    body = null;
  } else if (isImage) {
    body = <ImageSettings project={project} media={media} options={image} onChange={setImage} onDone={onClose} />;
  } else if (phase.name === 'settings') {
    body = <VideoSettings project={project} options={video} onChange={setVideo} onExport={() => void startVideo()} onSaveFrame={saveFrame} frameBusy={frameBusy} />;
  } else if (phase.name === 'waiting') {
    body = <AutoZoomWaitView onSkip={() => skipWaitRef.current?.()} onCancel={cancel} />;
  } else if (phase.name === 'running') {
    body = (
      <ProgressView
        progress={progress}
        confirmCancel={phase.confirmCancel}
        onAskCancel={() => setPhase({ name: 'running', confirmCancel: true })}
        onKeep={() => setPhase({ name: 'running', confirmCancel: false })}
        onCancel={cancel}
      />
    );
  } else if (phase.name === 'done') {
    body = (
      <DoneView
        result={phase.result}
        url={phase.url}
        options={phase.options}
        duration={phase.duration}
        size={phase.size}
        onAgain={backToSettings}
        onClose={onClose}
      />
    );
  } else {
    body = <ErrorView error={phase.error} onRetry={() => void startVideo()} onBack={backToSettings} />;
  }

  return (
    <Modal
      open={open}
      onClose={requestClose}
      title={title}
      description={phase.name === 'settings' || isImage ? t('export.desc') : undefined}
      size={isImage ? 'md' : 'lg'}
      closeOnBackdrop={!locked}
      className={isImage ? 'exp-modal' : 'exp-modal exp-modal--video'}
      aria-label={t('export.title')}
    >
      {body}
    </Modal>
  );
}
