/**
 * Hero media: the real compositor + camera rendering a synthetic recording on a <canvas>, framed like a
 * camera monitor (hairline frame, corner crop marks, mono status bar). The bar is real information: the
 * loop's timecode, the camera's current zoom, the aspect / fps the engine draws at and the background
 * preset in use. It is updated straight from the engine's frame callback (no React render per frame).
 *
 * Pauses off-screen / in hidden tabs / after two idle minutes, shows a still frame for
 * prefers-reduced-motion and can be paused by the visitor (WCAG 2.2.2).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pause, Play } from 'lucide-react';
import { tOr, useLocale, useT } from '../../../i18n';
import { getPreset } from '../../../core/render/backgrounds';
import { cx } from '../../kit';
import { DEMO_PRESETS, DemoEngine, STATIC_T, type DemoCopy, type DemoFrameInfo } from './demo/engine';
import type { DemoTexts } from './demo/scene';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
/** The demo pauses after this long without any input on the page (resumes on the next one). */
const IDLE_PAUSE_MS = 120_000;

function subscribeReduced(cb: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia(REDUCED_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
const getReduced = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.(REDUCED_QUERY).matches;

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, getReduced, () => false);
}

function list<N extends number>(s: string, n: N, fallback: string): string[] & { length: N } {
  const parts = s.split('|');
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(parts[i] ?? fallback);
  return out as string[] & { length: N };
}

/** The fictional app's texts in the current locale (also used to render the landing screenshots). */
export function buildDemoCopy(t: (k: string) => string): DemoCopy {
  const a = (k: string) => t(`home.demo.app.${k}`);
  const app: DemoTexts = {
    brand: a('brand'),
    workspace: a('workspace'),
    nav: list(a('nav'), 6, '') as DemoTexts['nav'],
    search: a('search'),
    share: a('share'),
    crumbs: a('crumbs'),
    title: a('title'),
    subtitle: a('subtitle'),
    newProject: a('newProject'),
    projectName: a('projectName'),
    placeholder: a('placeholder'),
    typed: a('typed'),
    team: list(a('team'), 3, '') as DemoTexts['team'],
    create: a('create'),
    created: a('created'),
    weekly: a('weekly'),
    delta: '+12%',
    tasks: a('tasks'),
    tooltip: a('tooltip'),
    recent: a('recent'),
    viewAll: a('viewAll'),
    cols: list(a('cols'), 4, '') as DemoTexts['cols'],
    rows: list(a('rows'), 5, '—') as DemoTexts['rows'],
    owners: list(a('owners'), 5, '—') as DemoTexts['owners'],
    status: { planning: a('planning'), progress: a('progress'), review: a('review'), done: a('done'), fresh: a('fresh') },
    you: a('you'),
    trial: a('trial'),
    trialLeft: a('trialLeft'),
  };
  return { app, chromeTitle: t('home.demo.chrome'), callouts: [t('home.demo.callout1'), t('home.demo.callout2')] };
}

const pad2 = (n: number): string => (n < 10 ? '0' : '') + n;

/** SMPTE-style timecode HH:MM:SS:FF of a loop time at the engine's frame rate. */
export function timecode(t: number, fps: number): string {
  const total = Math.max(0, t);
  const s = Math.floor(total);
  const f = Math.min(fps - 1, Math.floor((total - s) * fps));
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}:${pad2(f)}`;
}

/** "1.8×" (one decimal is what a person can read while it moves). */
const zoomText = (z: number): string => `${(Math.round(z * 10) / 10).toFixed(1)}×`;

export function HeroDemo() {
  const t = useT();
  const [locale] = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<DemoEngine | null>(null);
  const tcRef = useRef<HTMLSpanElement>(null);
  const zoomRef = useRef<HTMLSpanElement>(null);
  const zoomLabelRef = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const [presetId, setPresetId] = useState(DEMO_PRESETS[0] ?? 'studio');
  const [fps, setFps] = useState(30);
  // Rebuilt only when the locale changes (t is a stable module function).
  const copy = useMemo(() => buildDemoCopy(t), [locale]);
  const copyRef = useRef(copy);
  copyRef.current = copy;
  const labels = useRef({ zoom: '', auto: '' });
  labels.current = { zoom: t('home.demo.zoom'), auto: t('home.demo.autoZoom') };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let lastFps = 30;
    let lastZoomed: boolean | null = null;
    const onFrame = (info: DemoFrameInfo) => {
      if (tcRef.current) tcRef.current.textContent = timecode(info.t, info.fps);
      if (zoomRef.current) zoomRef.current.textContent = zoomText(info.zoom);
      const zoomed = info.zoom > 1.005;
      if (zoomed !== lastZoomed && zoomLabelRef.current) {
        lastZoomed = zoomed;
        zoomLabelRef.current.textContent = zoomed ? labels.current.auto : labels.current.zoom;
        zoomLabelRef.current.parentElement?.classList.toggle('is-active', zoomed);
      }
      if (info.fps !== lastFps) {
        lastFps = info.fps;
        setFps(info.fps);
      }
    };
    let engine: DemoEngine;
    try {
      engine = new DemoEngine(canvas, copyRef.current, { onPresetChange: setPresetId, onFrame });
    } catch {
      setFailed(true);
      return;
    }
    engineRef.current = engine;
    let inView = true;
    // Nobody has touched the page for a while (a tab left open): stop animating until they're back.
    let idle = false;
    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let lastPoke = 0;
    const update = () => engine.setVisible(inView && !idle && document.visibilityState !== 'hidden');
    const armIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        idle = true;
        update();
      }, IDLE_PAUSE_MS);
    };
    const poke = () => {
      const now = Date.now();
      if (!idle && now - lastPoke < 1000) return;
      lastPoke = now;
      if (idle) {
        idle = false;
        update();
      }
      armIdle();
    };
    const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart'] as const;
    for (const ev of ACTIVITY) window.addEventListener(ev, poke, { passive: true, capture: true });
    armIdle();
    const ro = new ResizeObserver((entries) => {
      const r = entries[entries.length - 1]?.contentRect;
      if (r && r.width > 0 && r.height > 0) engine.resize(r.width, r.height, window.devicePixelRatio || 1);
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(
      (entries) => {
        inView = entries[entries.length - 1]?.isIntersecting ?? true;
        update();
      },
      { threshold: 0.02 },
    );
    io.observe(canvas);
    document.addEventListener('visibilitychange', update);
    update();
    return () => {
      clearTimeout(idleTimer);
      for (const ev of ACTIVITY) window.removeEventListener(ev, poke, { capture: true });
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', update);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => engineRef.current?.setCopy(copy), [copy]);
  useEffect(() => engineRef.current?.setPaused(paused), [paused]);
  useEffect(() => engineRef.current?.setReducedMotion(reduced), [reduced]);

  const preset = getPreset(presetId);
  const presetName = tOr(`inspector.bg.preset.${presetId}`, preset?.name ?? presetId);
  const running = !reduced && !paused && !failed;
  const state = reduced || failed ? t('home.demo.still') : paused ? t('home.demo.paused') : t('home.demo.rec');

  return (
    <figure className="home-monitor" aria-labelledby="home-monitor-caption">
      <div className="home-monitor__screen">
        <span className="home-monitor__mark home-monitor__mark--tl" aria-hidden="true" />
        <span className="home-monitor__mark home-monitor__mark--tr" aria-hidden="true" />
        <span className="home-monitor__mark home-monitor__mark--bl" aria-hidden="true" />
        <span className="home-monitor__mark home-monitor__mark--br" aria-hidden="true" />
        {failed ? (
          <div className="home-monitor__fallback" role="img" aria-label={t('home.demo.aria')} />
        ) : (
          <canvas ref={canvasRef} className="home-demo__canvas home-monitor__canvas" role="img" aria-label={t('home.demo.aria')} />
        )}
      </div>
      <div className="home-monitor__bar">
        <span className={cx('home-monitor__state', running && 'is-rec')}>
          <span className="home-monitor__dot" aria-hidden="true" />
          {state}
        </span>
        <span className="home-monitor__tc" ref={tcRef} aria-hidden="true">
          {timecode(reduced ? STATIC_T : 0, fps)}
        </span>
        <span className="home-monitor__zoom" aria-hidden="true">
          <span ref={zoomLabelRef}>{t('home.demo.zoom')}</span> <span ref={zoomRef}>1.0×</span>
        </span>
        <span className="home-monitor__spec">
          16:9 · {t('home.demo.fps', { fps })} · <span className="home-monitor__preset">{presetName}</span>
        </span>
        {!reduced && !failed && (
          <button
            type="button"
            className="home-monitor__toggle"
            aria-label={paused ? t('home.demo.play') : t('home.demo.pause')}
            title={paused ? t('home.demo.play') : t('home.demo.pause')}
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
          </button>
        )}
      </div>
      <figcaption className="home-monitor__caption" id="home-monitor-caption">
        {t('home.demo.caption')}
      </figcaption>
    </figure>
  );
}
