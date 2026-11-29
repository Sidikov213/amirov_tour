import { Component, Suspense, lazy, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { ArrowLeft, RotateCcw, TriangleAlert } from 'lucide-react';
import { navigate, routeToHash, setLeaveGuard, useRoute } from './router';
import { t, useLocale, useT } from '../i18n';
import { HomeScreen } from '../ui/screens/home/HomeScreen';
import { Button, EmptyState, Spinner, ToastHost } from '../ui/kit';

// The recorder and editor (and the media engine they need) load on demand: the landing page stays light.
const RecorderScreen = lazy(() => import('../ui/screens/recorder/RecorderScreen').then((m) => ({ default: m.RecorderScreen })));
const EditorScreen = lazy(() => import('../ui/screens/editor/EditorScreen').then((m) => ({ default: m.EditorScreen })));

/** t() with an English fallback for keys a dictionary may not have yet. */
function tOr(key: string, fallback: string): string {
  const s = t(key);
  return s === key ? fallback : s;
}

function ScreenFallback() {
  return (
    <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
      <Spinner size="lg" />
    </div>
  );
}

function CrashScreen({ onHome }: { onHome: () => void }) {
  const tr = useT();
  return (
    <div role="alert" style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', padding: 16, background: 'var(--bg)' }}>
      <EmptyState
        icon={<TriangleAlert />}
        title={tr('common.unknownError')}
        description={tOr('common.crash.hint', 'This screen hit an unexpected error. Your projects are safe in this browser.')}
        action={
          <div className="row gap-8">
            <Button variant="primary" icon={<ArrowLeft />} onClick={onHome}>
              {tr('editor.backToLibrary')}
            </Button>
            <Button variant="secondary" icon={<RotateCcw />} onClick={() => location.reload()}>
              {tr('common.retry')}
            </Button>
          </div>
        }
      />
    </div>
  );
}

/** Catches render errors of a screen (and failed lazy chunk loads) so the app never goes blank. */
class ScreenBoundary extends Component<{ children: ReactNode; onHome: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('Glint: a screen crashed', error, info.componentStack);
  }

  render(): ReactNode {
    return this.state.failed ? <CrashScreen onHome={this.props.onHome} /> : this.props.children;
  }
}

/** Ask before leaving the editor while its latest edits could not be written to storage. */
function useEditorLeaveGuard(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let remove: (() => void) | null = null;
    // Same chunk the editor screen loads; importing it lazily keeps the landing page light.
    void import('../state/editorStore').then(({ useEditor }) => {
      if (cancelled) return;
      remove = setLeaveGuard(
        (from) =>
          from.name !== 'edit' ||
          !useEditor.getState().hasUnsavedChanges() ||
          window.confirm(
            tOr(
              'editor.leave.unsavedConfirm',
              'Your latest changes couldn’t be saved to this browser’s storage (it may be full). They stay in this tab until you close it, and reopening the project retries the save. Leave the editor anyway?',
            ),
          ),
      );
    });
    return () => {
      cancelled = true;
      remove?.();
    };
  }, [active]);
}

export function App() {
  const route = useRoute();
  const [locale] = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEditorLeaveGuard(route.name === 'edit');
  const goHome = () => navigate({ name: 'home' });
  return (
    <>
      {/* Keyed by route: navigating away from a crashed screen gives the next one a fresh boundary. */}
      <ScreenBoundary key={routeToHash(route)} onHome={goHome}>
        {route.name === 'home' && <HomeScreen />}
        <Suspense fallback={<ScreenFallback />}>
          {route.name === 'record' && <RecorderScreen />}
          {route.name === 'edit' && <EditorScreen key={route.id} projectId={route.id} />}
        </Suspense>
      </ScreenBoundary>
      <ToastHost />
    </>
  );
}
