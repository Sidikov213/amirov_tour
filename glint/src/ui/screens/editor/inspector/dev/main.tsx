import { createRoot } from 'react-dom/client';
import { useEffect, useRef } from 'react';
import '../../../../../styles/tokens.css';
import '../../../../../styles/global.css';
import { initTheme, ToastHost } from '../../../../kit';
import { Inspector } from '../Inspector';
import { useEditor } from '../../../../../state/editorStore';
import { useEditorUI } from '../../../../../app/uiStore';
import { player, registerPlayer } from '../../../../../app/player';
import { PlaybackEngine } from '../../../../../core/playback/engine';
import { getMedia } from '../../../../../storage/db';
import * as projectService from '../../../../../app/projectService';
import { setLocale } from '../../../../../i18n';

initTheme();
Object.assign(window, { __ed: { useEditor, useEditorUI, player, projectService, setLocale } });

function Harness() {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const status = useEditor((s) => s.status);
  const ready = status === 'ready';
  useEffect(() => {
    if (!ready || !canvas.current || !wrap.current) return;
    const engine = new PlaybackEngine({
      canvas: canvas.current,
      onTime: (t) => useEditor.getState().setPlayhead(t),
      onPlayingChange: (p) => useEditor.getState().setPlaying(p),
      onCanvasSize: (s) => {
        const dpr = devicePixelRatio || 1;
        canvas.current!.style.width = `${s.w / dpr}px`;
        canvas.current!.style.height = `${s.h / dpr}px`;
      },
      resolveAsset: (id) => getMedia(id),
    });
    const fit = () => {
      const r = wrap.current!.getBoundingClientRect();
      const dpr = devicePixelRatio || 1;
      engine.setViewportSize({ w: Math.floor(r.width * dpr), h: Math.floor(r.height * dpr) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap.current);
    const st = useEditor.getState();
    void engine.load(st.project!, st.media!).then(() => fit());
    registerPlayer({ seek: (t) => void engine.seek(t), play: () => engine.play(), pause: () => engine.pause(), toggle: () => engine.toggle(), currentTime: () => engine.currentTime });
    let last = st.project;
    const unsub = useEditor.subscribe((s) => {
      if (s.project && s.project !== last) {
        last = s.project;
        engine.update(s.project);
      }
    });
    (window as unknown as { __engine: PlaybackEngine }).__engine = engine;
    return () => {
      unsub();
      ro.disconnect();
      registerPlayer(null);
      engine.destroy();
    };
  }, [ready]);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', height: '100vh', background: 'var(--bg)' }}>
      <div ref={wrap} style={{ display: 'grid', placeItems: 'center', minWidth: 0, minHeight: 0, overflow: 'hidden' }}>
        <canvas ref={canvas} />
      </div>
      <div style={{ borderLeft: '1px solid var(--border)', minHeight: 0 }}>
        <Inspector />
      </div>
      <ToastHost />
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Harness />);
