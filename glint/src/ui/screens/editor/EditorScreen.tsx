/**
 * OWNER: agent "editor-shell" (Phase 2). Editor layout: top bar, preview, inspector, timeline, shortcuts.
 * Lifecycle: opens the project in the editor store on mount and closes it (flushing autosave) on unmount.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useEditor } from '../../../state/editorStore';
import { useEditorUI } from '../../../app/uiStore';
import { getLocale, t, useLocale, useT } from '../../../i18n';
import { toast } from '../../kit';
import { Inspector } from './inspector/Inspector';
import { Timeline } from './timeline/Timeline';
import { ExportDialog } from './export/ExportDialog';
import { TopBar } from './shell/TopBar';
import { PreviewStage } from './shell/PreviewStage';
import { PlaybackBar } from './shell/PlaybackBar';
import { ShortcutsModal, useEditorShortcuts } from './shell/shortcuts';
import { EditorError, EditorSkeleton } from './shell/EditorStates';
import { resetPreview, stopEditingOverlay, usePreview } from './shell/previewStore';
import './shell/editor.css';

/** "Auto-zoom added 3 zooms" with proper plural forms (EN: one/other, RU: one/few/many). */
function plural(base: string, count: number): string {
  let rule = 'other';
  try {
    rule = new Intl.PluralRules(getLocale()).select(count);
  } catch {
    /* very old engines: fall back to "other" */
  }
  const key = `${base}.${rule}`;
  const text = t(key, { count });
  return text === key ? t(`${base}.other`, { count }) : text;
}

/** Phone layout (mirrors the breakpoint in shell/editor.css): one column, one bottom panel at a time. */
const PHONE_QUERY = '(max-width: 720px)';

function subscribePhone(onChange: () => void): () => void {
  const mq = window.matchMedia(PHONE_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function usePhoneLayout(): boolean {
  return useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE_QUERY).matches, () => false);
}

/** Toasts that belong to the open project: they must not outlive it (their actions act on "the" project). */
const PROJECT_TOASTS = ['ed-autozoom', 'ed-playback-error', 'tl-zoom-full'];

function useProjectLifecycle(projectId: string): void {
  useEffect(() => {
    void useEditor.getState().open(projectId);
    return () => {
      for (const id of PROJECT_TOASTS) toast.dismiss(id);
      const ui = useEditorUI.getState();
      ui.setCropMode(false);
      ui.setExportOpen(false);
      ui.setShortcutsOpen(false);
      stopEditingOverlay();
      resetPreview();
      void useEditor.getState().close();
    };
  }, [projectId]);
}

/** "<project> — Glint" while editing; the app's own title again when leaving (each screen sets its own). */
function useDocumentTitle(): void {
  const name = useEditor((s) => s.project?.name);
  const [locale] = useLocale();
  useEffect(
    () => () => {
      document.title = `${t('common.appName')} — ${t('common.tagline')}`;
    },
    [],
  );
  useEffect(() => {
    document.title = name ? `${name} — ${t('common.appName')}` : `${t('editor.workspace')} — ${t('common.appName')}`;
  }, [name, locale]);
}

/**
 * Warn before leaving while edits could not be written. Pending edits need no prompt: the store writes
 * them itself on pagehide/beforeunload (a self-committing put) and when the tab is hidden.
 */
function useUnloadGuard(): void {
  const saveStatus = useEditor((s) => s.saveStatus);
  useEffect(() => {
    if (saveStatus !== 'error') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveStatus]);
}

/** Toast when auto-zoom finishes: count + Undo, or a hint when nothing was found. */
function useAutoZoomToast(): void {
  useEffect(
    () =>
      useEditor.subscribe((s, prev) => {
        const cur = s.autoZoom.status;
        if (cur === prev.autoZoom.status || prev.autoZoom.status !== 'running') return;
        if (cur === 'done') {
          const count = s.autoZoom.found;
          if (count > 0) {
            const produced = s.project;
            const projectId = produced?.id;
            toast.success(plural('editor.autoZoom.added', count), {
              id: 'ed-autozoom',
              description: t('editor.autoZoom.addedHint'),
              action: {
                label: t('common.undo'),
                onClick: () => {
                  const st = useEditor.getState();
                  // A stale toast must never touch another project (it is also dismissed on close).
                  if (!st.project || st.project.id !== projectId) return;
                  // Undo exactly the auto-zoom step if nothing else happened since; otherwise just remove auto zooms.
                  if (st.project === produced) st.undo();
                  else st.clearAutoZooms();
                },
              },
            });
          } else {
            toast.info(t('editor.autoZoom.none'), { id: 'ed-autozoom' });
          }
        } else if (cur === 'error' && !usePreview.getState().loadError) {
          // (When the recording itself can't be decoded the stage already explains it.)
          toast.error(t('editor.autoZoom.error'), { id: 'ed-autozoom', description: t('editor.autoZoom.errorHint') });
        }
      }),
    [],
  );
}

export function EditorScreen({ projectId }: { projectId: string }) {
  const tr = useT();
  const status = useEditor((s) => s.status);
  const error = useEditor((s) => s.error);
  const kind = useEditor((s) => s.project?.kind);
  const exportOpen = useEditorUI((s) => s.exportOpen);
  const cropMode = useEditorUI((s) => s.cropMode);
  const phone = usePhoneLayout();
  // Until the user toggles it, the inspector is open except on phones while editing a video, where
  // the timeline gets the bottom of the screen (screenshots open straight into their settings).
  const [inspectorChoice, setInspectorChoice] = useState<boolean | null>(null);
  const inspectorOpen = inspectorChoice ?? (!phone || kind === 'image');

  useProjectLifecycle(projectId);
  useDocumentTitle();
  useUnloadGuard();
  useAutoZoomToast();
  useEditorShortcuts();

  if (status === 'error') return <EditorError message={error} onRetry={() => void useEditor.getState().open(projectId)} />;
  if (status !== 'ready' || !kind) return <EditorSkeleton />;

  const video = kind === 'video';
  return (
    <div
      className="ed-root"
      data-kind={kind}
      data-inspector={inspectorOpen ? 'open' : 'closed'}
      data-crop={cropMode || undefined}
    >
      <TopBar inspectorOpen={inspectorOpen} onToggleInspector={() => setInspectorChoice(!inspectorOpen)} />
      <div className="ed-main">
        <main className="ed-center" aria-label={tr('editor.workspace')}>
          <PreviewStage />
          {video && <PlaybackBar />}
        </main>
        <aside id="ed-inspector" className="ed-inspector" aria-label={tr('editor.inspector.label')}>
          <Inspector />
        </aside>
      </div>
      {video && (
        <section className="ed-timeline" aria-label={tr('editor.timeline.label')}>
          <Timeline />
        </section>
      )}
      <ExportDialog open={exportOpen} onClose={() => useEditorUI.getState().setExportOpen(false)} />
      <ShortcutsModal />
    </div>
  );
}
