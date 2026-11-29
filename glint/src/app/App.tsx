import { useEffect } from 'react';
import { useRoute } from './router';
import { useLocale } from '../i18n';
import { HomeScreen } from '../ui/screens/home/HomeScreen';
import { RecorderScreen } from '../ui/screens/recorder/RecorderScreen';
import { EditorScreen } from '../ui/screens/editor/EditorScreen';
import { ToastHost } from '../ui/kit';

export function App() {
  const route = useRoute();
  const [locale] = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <>
      {route.name === 'home' && <HomeScreen />}
      {route.name === 'record' && <RecorderScreen />}
      {route.name === 'edit' && <EditorScreen key={route.id} projectId={route.id} />}
      <ToastHost />
    </>
  );
}
