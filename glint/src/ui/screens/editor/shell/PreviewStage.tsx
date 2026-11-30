/**
 * Live preview: owns the ONE PlaybackEngine of the editor, sizes the canvas to the stage (letterboxed,
 * centred, soft shadow), registers the player bridge and hosts the interactive HTML overlays.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { VideoOff } from 'lucide-react';
import { PlaybackEngine } from '../../../../core/playback/engine';
import type { Size } from '../../../../core/types';
import { getMedia } from '../../../../storage/db';
import { useEditor } from '../../../../state/editorStore';
import { useEditorUI } from '../../../../app/uiStore';
import { registerPlayer } from '../../../../app/player';
import { navigate } from '../../../../app/router';
import { useT, t as translate } from '../../../../i18n';
import { Button, Kbd, toast } from '../../../kit';
import { engineProject } from './geometry';
import { usePreview } from './previewStore';
import { OverlayLayer } from './overlays/OverlayLayer';
import { CropEditor, CropToolbar } from './overlays/CropEditor';
import './stage.css';

/** Device-pixel budget for the preview backing store (perf on big/HiDPI screens). */
const MAX_PIXELS = 3_500_000;
const MAX_DPR = 2;

function currentProjectForEngine() {
  const p = useEditor.getState().project;
  if (!p) return null;
  return engineProject(p, useEditorUI.getState().cropMode, usePreview.getState().editingOverlay);
}

export function PreviewStage() {
  const t = useT();
  const stageRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dprRef = useRef(1);
  /** True while engine.load() runs: its failure is reported by the rejection, not onError. */
  const loadingRef = useRef(false);

  const status = useEditor((s) => s.status);
  const engine = usePreview((s) => s.engine);
  const ready = usePreview((s) => s.ready);
  const loadError = usePreview((s) => s.loadError);
  const cropMode = useEditorUI((s) => s.cropMode);

  // ---- engine lifecycle -------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const applySize = (size: Size) => {
      const dpr = dprRef.current || 1;
      const css = { w: size.w / dpr, h: size.h / dpr };
      const wrap = wrapRef.current;
      if (wrap) {
        wrap.style.width = `${css.w}px`;
        wrap.style.height = `${css.h}px`;
      }
      usePreview.setState({ canvas: { ...size }, css });
    };
    const eng: PlaybackEngine = new PlaybackEngine({
      canvas,
      onTime: (time) => useEditor.getState().setPlayhead(time),
      onPlayingChange: (playing) => useEditor.getState().setPlaying(playing),
      onEnded: () => {
        if (usePreview.getState().loop) setTimeout(() => eng.play(), 0);
      },
      onError: (err) => {
        // load() failures are handled through its rejection (stage error state) — avoid double reports.
        if (loadingRef.current) return;
        console.error('Glint: playback error', err);
        toast.error(translate('editor.preview.playbackError'), { description: translate('editor.preview.playbackErrorHint'), id: 'ed-playback-error' });
      },
      onCanvasSize: applySize,
      resolveAsset: (id) => getMedia(id),
    });
    usePreview.setState({ engine: eng, ready: false, loadError: null });

    const api = {
      seek(time: number) {
        if (!usePreview.getState().ready) {
          useEditor.getState().setPlayhead(time);
          return;
        }
        void eng.seek(time).catch(() => undefined);
        useEditor.getState().setPlayhead(eng.currentTime);
      },
      play: () => eng.play(),
      pause: () => eng.pause(),
      toggle: () => eng.toggle(),
      currentTime: () => (usePreview.getState().ready ? eng.currentTime : useEditor.getState().playhead),
    };
    registerPlayer(api);

    // Project / UI-mode changes → instant re-render. Store playhead moved by someone else → seek.
    const unsubEditor = useEditor.subscribe((s, prev) => {
      if (s.project && s.project !== prev.project) {
        const p = currentProjectForEngine();
        if (p) eng.update(p);
      }
      if (s.media && s.media !== prev.media && s.media.assets) {
        const before = prev.media?.assets ?? {};
        for (const [id, blob] of Object.entries(s.media.assets)) if (!(id in before)) eng.addAsset(id, blob);
      }
      if (
        s.playhead !== prev.playhead &&
        usePreview.getState().ready &&
        !eng.playing &&
        Math.abs(s.playhead - eng.currentTime) > 1e-3
      ) {
        void eng.seek(s.playhead).catch(() => undefined);
      }
    });
    const unsubUI = useEditorUI.subscribe((s, prev) => {
      if (s.cropMode !== prev.cropMode) {
        const p = currentProjectForEngine();
        if (p) eng.update(p);
      }
    });
    const unsubPreview = usePreview.subscribe((s, prev) => {
      if (s.editingOverlay !== prev.editingOverlay) {
        const p = currentProjectForEngine();
        if (p) eng.update(p);
      }
      if (s.volume !== prev.volume || s.muted !== prev.muted) eng.setPreviewVolume(s.muted ? 0 : s.volume);
    });

    return () => {
      unsubEditor();
      unsubUI();
      unsubPreview();
      registerPlayer(null);
      eng.destroy();
      if (usePreview.getState().engine === eng) usePreview.setState({ engine: null, ready: false });
    };
  }, []);

  // ---- load media once the store is ready ---------------------------------------------
  useEffect(() => {
    if (!engine || status !== 'ready') return;
    const { project, media } = useEditor.getState();
    if (!project || !media) return;
    let cancelled = false;
    loadingRef.current = true;
    usePreview.setState({ ready: false, loadError: null });
    const prev = usePreview.getState();
    engine.setPreviewVolume(prev.muted ? 0 : prev.volume);
    engine
      .load(engineProject(project, useEditorUI.getState().cropMode, prev.editingOverlay), media)
      .then(() => {
        loadingRef.current = false;
        if (cancelled) return;
        usePreview.setState({ ready: true });
        const latest = currentProjectForEngine();
        if (latest) engine.update(latest);
        const ph = useEditor.getState().playhead;
        if (ph > 0) void engine.seek(ph).catch(() => undefined);
      })
      .catch((err: unknown) => {
        loadingRef.current = false;
        if (cancelled) return;
        console.error('Glint: preview failed to load', err);
        usePreview.setState({ loadError: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [engine, status]);

  // ---- fit the canvas into the stage ----------------------------------------------------
  useEffect(() => {
    const fit = fitRef.current;
    if (!fit || !engine) return;
    const measure = () => {
      const rect = fit.getBoundingClientRect();
      const cs = getComputedStyle(fit);
      const w = Math.max(0, rect.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
      const h = Math.max(0, rect.height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom));
      if (w < 2 || h < 2) return;
      let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      if (w * h * dpr * dpr > MAX_PIXELS) dpr = Math.max(0.5, Math.sqrt(MAX_PIXELS / (w * h)));
      const dprChanged = Math.abs(dpr - dprRef.current) > 1e-3;
      dprRef.current = dpr;
      engine.setViewportSize({ w: Math.floor(w * dpr), h: Math.floor(h * dpr) });
      if (dprChanged) {
        // Same backing size but a different CSS scale: re-apply the CSS size.
        const size = engine.getCanvasSize();
        if (size.w > 0) {
          const css = { w: size.w / dpr, h: size.h / dpr };
          const wrap = wrapRef.current;
          if (wrap) {
            wrap.style.width = `${css.w}px`;
            wrap.style.height = `${css.h}px`;
          }
          usePreview.setState({ canvas: size, css });
        }
      }
    };
    const ro = new ResizeObserver(measure);
    ro.observe(fit);
    measure();
    return () => ro.disconnect();
  }, [engine]);

  // ---- fullscreen state ----------------------------------------------------------------
  useEffect(() => {
    const on = () => usePreview.setState({ fullscreen: document.fullscreenElement === stageRef.current && !!stageRef.current });
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const onStagePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || cropMode) return;
    const target = e.target as HTMLElement;
    // Clicks on empty stage / canvas (not on an interactive overlay) clear the selection.
    if (target.closest('[data-ed-interactive]')) return;
    if (usePreview.getState().editingOverlay) {
      // Blurring the inline editor commits it.
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    const sel = useEditor.getState().selection;
    if (sel && sel.kind === 'overlay') useEditor.getState().select(null);
  };

  const showSkeleton = !ready && !loadError;

  return (
    <div
      ref={stageRef}
      id="ed-stage"
      className="ed-stage"
      data-crop={cropMode || undefined}
      onPointerDown={onStagePointerDown}
      role="region"
      aria-label={t('editor.preview.label')}
    >
      <div ref={fitRef} className="ed-stage__fit">
        <div ref={wrapRef} className="ed-canvas-wrap" data-ready={ready || undefined}>
          <canvas ref={canvasRef} className="ed-canvas" aria-hidden="true" />
          {ready && !cropMode && <OverlayLayer />}
          {ready && cropMode && <CropEditor />}
        </div>
        {showSkeleton && (
          <div className="ed-stage__skeleton" aria-hidden="true">
            <span className="ed-stage__skeleton-card skeleton" />
          </div>
        )}
      </div>
      {ready && cropMode && (
        <>
          <CropToolbar />
          <CropHint stageRef={stageRef} wrapRef={wrapRef} />
        </>
      )}
      {showSkeleton && (
        <p className="visually-hidden" role="status">
          {t('editor.preview.loading')}
        </p>
      )}
      {loadError && (
        <div className="ed-stage__error" role="alert">
          <div className="ed-stage__error-icon" aria-hidden="true">
            <VideoOff size={22} />
          </div>
          <h2 className="ed-stage__error-title">{t('editor.preview.loadErrorTitle')}</h2>
          <p className="ed-stage__error-desc">{t('editor.preview.loadError')}</p>
          <details className="ed-error-details">
            <summary>{t('editor.error.details')}</summary>
            <pre>{loadError}</pre>
          </details>
          <Button variant="secondary" onClick={() => navigate({ name: 'home' })}>
            {t('editor.back')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The crop keys as caps; the sentence around them stays in the UI font. */
const CROP_KEYS: Record<string, ReactNode> = {
  arrows: (
    <span className="ed-crop-hint__keys">
      <Kbd size="sm">←</Kbd>
      <Kbd size="sm">→</Kbd>
    </span>
  ),
  enter: <Kbd size="sm">Enter</Kbd>,
  esc: <Kbd size="sm">Esc</Kbd>,
};

/**
 * One line of help under the crop frame: 12 px below the canvas (an image project floats in the middle
 * of the stage), or at the stage's bottom edge when the canvas leaves no room under it.
 */
function CropHint({ stageRef, wrapRef }: { stageRef: RefObject<HTMLDivElement | null>; wrapRef: RefObject<HTMLDivElement | null> }) {
  const t = useT();
  const ref = useRef<HTMLParagraphElement>(null);
  const [top, setTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const wrap = wrapRef.current;
    if (!stage || !wrap) return;
    const measure = () => {
      const s = stage.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      const h = ref.current?.offsetHeight ?? 20;
      setTop(Math.round(Math.min(w.bottom - s.top + 12, s.height - 16 - h)));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    ro.observe(wrap);
    measure();
    return () => ro.disconnect();
  }, [stageRef, wrapRef]);
  const parts = t('editor.crop.help').split(/\{(\w+)\}/);
  return (
    <p ref={ref} className="ed-crop-hint" aria-hidden="true" style={top == null ? undefined : { top, bottom: 'auto' }}>
      {parts.map((p, i) => (i % 2 ? <Fragment key={i}>{CROP_KEYS[p] ?? p}</Fragment> : p))}
    </p>
  );
}
