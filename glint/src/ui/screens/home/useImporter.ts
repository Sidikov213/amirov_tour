/**
 * Import flow for the home screen: files (picker / drop), paste events and the async clipboard.
 * Shows progress through `busy` (the modal appears only if the import takes longer than a blink),
 * reports errors as toasts, asks for persistent storage after a success and opens the editor.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Project } from '../../../core/types';
import { getLocale, t } from '../../../i18n';
import { navigate } from '../../../app/router';
import { isImageBlob, isVideoBlob } from '../../../core/media/kind';
import { MediaFileError } from '../../../core/media/errors';

/** The media engine (mediabunny) is loaded lazily so the landing page stays light. */
const loadService = () => import('../../../app/projectService');
/** Warm the import pipeline in the background once the landing page is idle. */
export function preloadImporter(): void {
  void loadService().catch(() => undefined);
}
const importFile = async (file: File | Blob, onProgress?: (p: number) => void) => (await loadService()).importFile(file, onProgress);
import { requestPersistence } from '../../../storage/db';
import { isApplePlatform, shortcutKeys, toast } from '../../kit';

export type ImportKind = 'video' | 'image' | 'file';

export interface ImportBusy {
  kind: ImportKind;
  /** 0..1, or null when indeterminate. */
  progress: number | null;
}

/** Delay before the progress modal appears (fast imports never flash a dialog). */
const SHOW_DELAY = 220;

export const IMPORT_ACCEPT = 'video/*,image/*,.mp4,.m4v,.mov,.webm,.mkv,.png,.jpg,.jpeg,.webp,.gif';

function kindOf(f: Blob): ImportKind {
  if (isImageBlob(f)) return 'image';
  if (isVideoBlob(f)) return 'video';
  return 'file';
}

/** Friendly, localized error text (projectService/db/media throw English messages). */
export function importErrorText(e: unknown): string {
  if (e instanceof MediaFileError) return t(`home.mediaError.${e.code}`);
  const msg = e instanceof Error ? e.message : '';
  const name = (e as { name?: string } | null)?.name;
  if (/unsupported file type/i.test(msg)) return t('home.import.unsupported');
  if (/empty|could not be read/i.test(msg)) return t('home.mediaError.empty');
  if (name === 'QuotaExceededError' || /storage space|quota/i.test(msg)) return t('home.import.quota');
  return getLocale() === 'en' && msg ? msg : t('home.import.generic');
}

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
}

function clipboardFiles(e: ClipboardEvent): File[] {
  const data = e.clipboardData;
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  if (files.length) return files;
  const out: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file') continue;
    const f = item.getAsFile();
    if (f) out.push(f);
  }
  return out;
}

export function useImporter() {
  const [busy, setBusy] = useState<ImportBusy | null>(null);
  const [visible, setVisible] = useState(false);
  const running = useRef(false);
  const progressRef = useRef<number | null>(null);
  const raf = useRef(0);
  const showTimer = useRef(0);

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      clearTimeout(showTimer.current);
    },
    [],
  );

  const run = useCallback(async (kind: ImportKind, determinate: boolean, job: (onProgress: (p: number) => void) => Promise<Project | null>) => {
    if (running.current) {
      toast.info(t('home.import.busy'));
      return;
    }
    running.current = true;
    progressRef.current = determinate ? 0 : null;
    setBusy({ kind, progress: progressRef.current });
    clearTimeout(showTimer.current);
    showTimer.current = window.setTimeout(() => setVisible(true), SHOW_DELAY);
    const onProgress = (p: number) => {
      if (!Number.isFinite(p)) return;
      progressRef.current = Math.max(progressRef.current ?? 0, Math.min(1, p));
      if (raf.current) return;
      raf.current = requestAnimationFrame(() => {
        raf.current = 0;
        setBusy((b) => (b ? { ...b, progress: progressRef.current } : b));
      });
    };
    let project: Project | null = null;
    try {
      project = await job(onProgress);
    } catch (e) {
      toast.error(t('home.import.failed'), { description: importErrorText(e) });
    } finally {
      running.current = false;
      clearTimeout(showTimer.current);
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      setVisible(false);
      setBusy(null);
    }
    if (project) {
      void requestPersistence();
      navigate({ name: 'edit', id: project.id });
    }
    return project;
  }, []);

  const importFiles = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (!file) return;
      void run(kindOf(file), true, (p) => importFile(file, p));
    },
    [run],
  );

  const noImageToast = () =>
    toast.info(t('home.import.noImage'), { description: t('home.import.noImageHint', { shortcut: shortcutKeys('Mod+V').join(isApplePlatform() ? '' : '+') }) });

  /** "Paste a screenshot" button: reads the async clipboard (may ask for permission). */
  const pasteFromClipboard = useCallback(() => {
    void run('image', false, async () => {
      const p = await (await loadService()).importFromClipboard();
      if (!p) noImageToast();
      return p;
    });
  }, [run]);

  // Warm up the (lazy) media engine once the page is idle so the first import starts instantly.
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(preloadImporter, { timeout: 4000 });
    else setTimeout(preloadImporter, 2500);
  }, []);

  // Document-level paste: images go through importFromClipboard (must run synchronously inside the
  // event, clipboardData is cleared afterwards); a pasted video file is imported like a dropped one.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target)) return;
      const files = clipboardFiles(e);
      const hasImage = files.some((f) => isImageBlob(f)) || Array.from(e.clipboardData?.items ?? []).some((i) => i.kind === 'file' && i.type.startsWith('image/'));
      if ((hasImage || files.length > 0) && running.current) {
        e.preventDefault();
        toast.info(t('home.import.busy'));
        return;
      }
      if (hasImage) {
        e.preventDefault();
        // clipboardData is cleared after the event: grab the image File synchronously, import it afterwards.
        const fromItems = Array.from(e.clipboardData?.items ?? [])
          .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
          .map((i) => i.getAsFile())
          .filter((f): f is File => !!f);
        const image = files.find((f) => isImageBlob(f)) ?? fromItems[0];
        if (!image) return;
        const typed = image.type ? image : new Blob([image], { type: 'image/png' });
        void run('image', false, (p) => importFile(typed, p));
        return;
      }
      const video = files.find((f) => isVideoBlob(f));
      if (video) {
        e.preventDefault();
        void run('video', true, (p) => importFile(video, p));
        return;
      }
      if (files.length) toast.warning(t('common.unsupportedFile'), { description: files.map((f) => f.name).join(', ') });
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [run]);

  return { busy, modalOpen: visible && !!busy, importFiles, pasteFromClipboard };
}
