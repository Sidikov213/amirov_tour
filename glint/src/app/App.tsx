import { Suspense, lazy, useEffect } from 'react';
import { useRoute } from './router';
import { useLocale } from '../i18n';
import { HomeScreen } from '../ui/screens/home/HomeScreen';
import { Spinner, ToastHost } from '../ui/kit';

// The recorder and editor (and the media engine they need) load on demand: the landing page stays light.
const RecorderScreen = lazy(() => import('../ui/screens/recorder/RecorderScreen').then((m) => ({ default: m.RecorderScreen })));
const EditorScreen = lazy(() => import('../ui/screens/editor/EditorScreen').then((m) => ({ default: m.EditorScreen })));

function ScreenFallback() {
  return (
    <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
      <Spinner size="lg" />
    </div>
  );
}

export function App() {
  const route = useRoute();
  const [locale] = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <>
      {route.name === 'home' && <HomeScreen />}
      <Suspense fallback={<ScreenFallback />}>
        {route.name === 'record' && <RecorderScreen />}
        {route.name === 'edit' && <EditorScreen key={route.id} projectId={route.id} />}
      </Suspense>
      <ToastHost />
    </>
  );
}
