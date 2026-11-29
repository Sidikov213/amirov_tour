/** TEMPORARY dev harness for the timeline (removed before hand-off). */
import { StrictMode, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../../../styles/tokens.css';
import '../../../../../styles/global.css';
import { initTheme, ToastHost } from '../../../../kit';
import { useEditor } from '../../../../../state/editorStore';
import { registerPlayer } from '../../../../../app/player';
import { PlaybackEngine } from '../../../../../core/playback/engine';
import { getMedia } from '../../../../../storage/db';
import { Timeline } from '../Timeline';

initTheme();

function Harness({ id }: { id: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current!;
    const engine = new PlaybackEngine({
      canvas,
      onTime: (t) => useEditor.getState().setPlayhead(t),
      onPlayingChange: (p) => useEditor.getState().setPlaying(p),
      onError: (e) => console.error('engine', e),
      onCanvasSize: (s) => {
        canvas.style.width = s.w / 1 + 'px';
        canvas.style.height = s.h / 1 + 'px';
      },
      resolveAsset: (aid) => getMedia(aid),
    });
    engine.setViewportSize({ w: 560, h: 315 });
    registerPlayer({
      seek: (t) => void engine.seek(t),
      play: () => engine.play(),
      pause: () => engine.pause(),
      toggle: () => engine.toggle(),
      currentTime: () => engine.currentTime,
    });
    let loaded = false;
    const unsub = useEditor.subscribe((s, prev) => {
      if (s.status === 'ready' && s.project && s.media && !loaded) {
        loaded = true;
        engine.load(s.project, s.media).catch(() => {});
      } else if (loaded && s.project && s.project !== prev.project) engine.update(s.project);
    });
    void useEditor.getState().open(id);
    (window as unknown as { __engine: unknown }).__engine = engine;
    return () => {
      unsub();
      registerPlayer(null);
      engine.destroy();
      void useEditor.getState().close();
    };
  }, [id]);
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      <div style={{ flex: 1, display: 'grid', placeItems: 'center', minHeight: 0 }}>
        <canvas ref={canvasRef} />
      </div>
      <div style={{ height: 222, borderTop: '1px solid var(--border)' }}>
        <Timeline />
      </div>
      <ToastHost />
    </div>
  );
}

const id = new URLSearchParams(location.search).get('id') ?? '';
(window as unknown as { __store: unknown }).__store = useEditor;
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness id={id} />
  </StrictMode>,
);
