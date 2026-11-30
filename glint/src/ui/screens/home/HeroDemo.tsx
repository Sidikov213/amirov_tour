/**
 * Hero "wow" demo: the real compositor + camera rendering a synthetic recording on a <canvas>.
 * Pauses off-screen / in hidden tabs / after two idle minutes, shows a still frame for
 * prefers-reduced-motion and can be paused by the visitor (WCAG 2.2.2).
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pause, Play } from 'lucide-react';
import { tOr, useLocale, useT } from '../../../i18n';
import { backgroundToCss, getPreset } from '../../../core/render/backgrounds';
import { IconButton } from '../../kit';
import { DEMO_PRESETS, DemoEngine, type DemoCopy } from './demo/engine';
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

function buildCopy(t: (k: string) => string): DemoCopy {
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

export function HeroDemo() {
  const t = useT();
  const [locale] = useLocale();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<DemoEngine | null>(null);
  const reduced = useReducedMotion();
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const [presetId, setPresetId] = useState(DEMO_PRESETS[0] ?? 'glint');
  // Rebuilt only when the locale changes (t is a stable module function).
  const copy = useMemo(() => buildCopy(t), [locale]);
  const copyRef = useRef(copy);
  copyRef.current = copy;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let engine: DemoEngine;
    try {
      engine = new DemoEngine(canvas, copyRef.current, { onPresetChange: setPresetId });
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
  const swatch = preset ? backgroundToCss(preset.background) : undefined;

  return (
    <figure className="home-demo" aria-labelledby="home-demo-caption">
      <div className="home-demo__glow" aria-hidden="true" style={swatch ? { background: swatch } : undefined} />
      <div className="home-demo__frame">
        {failed ? (
          <div className="home-demo__fallback" style={swatch ? { background: swatch } : undefined} role="img" aria-label={t('home.demo.aria')} />
        ) : (
          <canvas ref={canvasRef} className="home-demo__canvas" role="img" aria-label={t('home.demo.aria')} />
        )}
      </div>
      <figcaption className="home-demo__bar" id="home-demo-caption">
        <span className="home-demo__live home-anim">
          <span className="home-demo__live-dot" aria-hidden="true" />
          <span className="home-demo__live-long">{t('home.demo.live')}</span>
          <span className="home-demo__live-short">{t('home.demo.liveShort')}</span>
        </span>
        <span className="home-demo__meta">
          <span className="home-demo__preset" aria-live="off">
            <span className="home-demo__swatch" style={swatch ? { background: swatch } : undefined} aria-hidden="true" />
            <span className="text-3">{t('home.demo.background')}</span>
            <span className="home-demo__preset-name">{tOr(`inspector.bg.preset.${presetId}`, preset?.name ?? presetId)}</span>
          </span>
          {!reduced && !failed && (
            <IconButton
              size="sm"
              variant="ghost"
              icon={paused ? <Play size={14} /> : <Pause size={14} />}
              label={paused ? t('home.demo.play') : t('home.demo.pause')}
              onClick={() => setPaused((p) => !p)}
            />
          )}
        </span>
      </figcaption>
    </figure>
  );
}
