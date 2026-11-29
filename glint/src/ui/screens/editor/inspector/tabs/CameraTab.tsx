import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Plus, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import { Badge, Button, Progress, Section, Segmented, Switch, cx } from '../../../../kit';
import { useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import { player } from '../../../../../app/player';
import { ease } from '../../../../../core/camera';
import { formatTime } from '../../../../../core/timeline';
import type { ZoomEasing } from '../../../../../core/types';
import { addZoomAt } from '../../timeline/actions';
import { Hint, ScaledSlider, num, patchSettings, plural, times, useRafLoop, useReducedMotion, zoomOutputRange } from '../shared';

const EASINGS: ZoomEasing[] = ['smooth', 'snappy', 'cinematic', 'linear'];

/** Remembered across tab switches (UI-only, not part of the project). */
let sensitivityMemory = 0.5;

export function CameraTab() {
  const t = useT();
  const camera = useEditor((s) => s.project?.settings.camera);
  if (!camera) return null;
  return (
    <>
      <AutoZoomCard />
      <Section title={t('inspector.camera.motion')}>
        <Segmented<ZoomEasing>
          fullWidth
          size="sm"
          aria-label={t('inspector.camera.easing')}
          value={camera.easing}
          options={EASINGS.map((e) => ({ value: e, label: t(`inspector.camera.easing.${e}`) }))}
          onChange={(easing) => patchSettings({ camera: { easing } })}
        />
        <CurvePreview easing={camera.easing} duration={camera.transition} />
        <ScaledSlider label={t('inspector.camera.transition')} value={camera.transition} min={0.15} max={2} step={0.05} decimals={2} unit={` ${t('inspector.unit.s')}`} defaultValue={0.8} onValue={(transition) => patchSettings({ camera: { transition } }, 'camera:transition')} />
        <Switch checked={camera.motionBlur} onChange={(motionBlur) => patchSettings({ camera: { motionBlur } })} label={t('inspector.camera.motionBlur')} description={t('inspector.camera.motionBlurHint')} />
      </Section>
      <ZoomList />
    </>
  );
}

function AutoZoomCard() {
  const t = useT();
  const auto = useEditor((s) => s.autoZoom);
  const autoCount = useEditor((s) => s.project?.zooms.filter((z) => z.auto).length ?? 0);
  const [sens, setSens] = useState(sensitivityMemory);
  const running = auto.status === 'running';
  // Status line under the buttons: progress, the error, or what auto-zoom put on the timeline
  // (also after a reload, when the run itself is long gone). Empty otherwise, and then collapsed.
  let status: ReactNode = null;
  if (running) status = <Progress value={auto.progress} size="xs" label={t('inspector.camera.analyzing')} />;
  else if (auto.status === 'error') status = <span className="insp-status insp-status--err">{t('inspector.camera.autoError')}</span>;
  else if (autoCount > 0) status = <span className="insp-status insp-status--ok">{plural('inspector.camera.onTimeline', autoCount)}</span>;
  else if (auto.status === 'done' && auto.found === 0) status = <span className="insp-status">{t('inspector.camera.foundNone')}</span>;
  return (
    <Section title={t('inspector.camera.auto')} icon={<Sparkles size={14} />}>
      <div className="insp-autocard">
        <p className="insp-hint">{t('inspector.camera.autoDesc')}</p>
        <ScaledSlider
          label={t('inspector.camera.sensitivity')}
          value={sens}
          min={0}
          max={1}
          scale={100}
          step={5}
          unit="%"
          defaultValue={0.5}
          disabled={running}
          onValue={(v) => {
            sensitivityMemory = v;
            setSens(v);
          }}
        />
        <div className="insp-col insp-col--stretch">
          <Button size="sm" variant="primary" fullWidth icon={<WandSparkles size={14} />} loading={running} onClick={() => void useEditor.getState().runAutoZoom({ sensitivity: sens })}>
            {running ? t('inspector.camera.analyzing') : t('inspector.camera.rerun')}
          </Button>
          <Button size="sm" variant="ghost" fullWidth icon={<Trash2 size={14} />} disabled={running || autoCount === 0} onClick={() => useEditor.getState().clearAutoZooms()}>
            {t('inspector.camera.clear')}
          </Button>
        </div>
        <div aria-live="polite" className="insp-autostatus">
          {status}
        </div>
      </div>
    </Section>
  );
}

/** Tiny animated plot of the easing curve plus a mini screen whose viewport zooms along it. */
function CurvePreview({ easing, duration }: { easing: ZoomEasing; duration: number }) {
  const t = useT();
  const dot = useRef<SVGCircleElement>(null);
  const box = useRef<SVGRectElement>(null);
  const reduced = useReducedMotion();
  const W = 280;
  const H = 56;
  const X0 = 8;
  const X1 = 188;
  const path = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 56; i++) {
      const x = i / 56;
      pts.push(`${i === 0 ? 'M' : 'L'}${(X0 + x * (X1 - X0)).toFixed(1)} ${(H - 8 - ease(easing, x) * (H - 16)).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [easing]);
  const frame = (ms: number) => {
    const period = 2400;
    const ph = (ms % period) / period;
    const p = reduced ? 1 : ph < 0.15 ? 0 : ph > 0.85 ? 1 : (ph - 0.15) / 0.7;
    const e = ease(easing, p);
    dot.current?.setAttribute('cx', (X0 + p * (X1 - X0)).toFixed(1));
    dot.current?.setAttribute('cy', (H - 8 - e * (H - 16)).toFixed(1));
    // Mini viewport (1x -> 2x zoom) inside a 56x36 "screen" at x=214..270.
    const s = 1 / (1 + e);
    const bw = 56 * s;
    const bh = 36 * s;
    box.current?.setAttribute('width', bw.toFixed(1));
    box.current?.setAttribute('height', bh.toFixed(1));
    box.current?.setAttribute('x', (214 + (56 - bw) * 0.7).toFixed(1));
    box.current?.setAttribute('y', (10 + (36 - bh) * 0.3).toFixed(1));
  };
  useRafLoop(frame, !reduced);
  return (
    <div className="insp-curve" role="img" aria-label={t('inspector.camera.curveLabel', { name: t(`inspector.camera.easing.${easing}`), s: num(duration, 2) })}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <line x1={X0} y1={H - 8} x2={X1} y2={H - 8} className="insp-curve__axis" />
        <line x1={X0} y1={8} x2={X1} y2={8} className="insp-curve__axis" />
        <path d={path} className="insp-curve__line" fill="none" />
        <circle ref={dot} r="3.5" cx={X0} cy={H - 8} className="insp-curve__dot" />
        <rect x="214" y="10" width="56" height="36" rx="4" className="insp-curve__screen" />
        <rect ref={box} x="214" y="10" width="56" height="36" rx="2" className="insp-curve__view" />
      </svg>
    </div>
  );
}

function ZoomList() {
  const t = useT();
  const zooms = useEditor((s) => s.project?.zooms);
  const clips = useEditor((s) => s.project?.clips);
  const sel = useEditor((s) => s.selection);
  return (
    <Section title={t('inspector.camera.zooms')} actions={zooms?.length ? <Badge size="sm">{zooms.length}</Badge> : undefined}>
      <Button size="sm" variant="secondary" fullWidth icon={<Plus size={14} />} onClick={() => addZoomAt(useEditor.getState().playhead)}>
        {t('inspector.camera.addZoom')}
      </Button>
      {!zooms?.length ? (
        <Hint>{t('inspector.camera.noZooms')}</Hint>
      ) : (
        <ul className="insp-list" aria-label={t('inspector.camera.zooms')}>
          {zooms.map((z) => {
            const out = clips ? zoomOutputRange(clips, z) : null;
            const selected = sel?.kind === 'zoom' && sel.id === z.id;
            return (
              <li key={z.id}>
                <button
                  type="button"
                  className={cx('insp-listitem', selected && 'is-selected')}
                  aria-current={selected || undefined}
                  onClick={() => {
                    useEditor.getState().select({ kind: 'zoom', id: z.id });
                    if (out) player.seek(out.start);
                  }}
                >
                  <span className="insp-listitem__time tabular">{out ? formatTime(out.start) : '—'}</span>
                  <span className="insp-listitem__main">
                    <span className="tabular">{times(z.scale)}</span>
                    <span className="insp-listitem__sub">{z.mode === 'follow' ? t('inspector.zoom.mode.follow') : t('inspector.zoom.mode.fixed')}</span>
                  </span>
                  {z.auto && (
                    <Badge size="sm" tone="glint" icon={<Sparkles size={10} />}>
                      {t('inspector.zoom.auto')}
                    </Badge>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
