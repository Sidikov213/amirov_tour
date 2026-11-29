import { useMemo, useRef, useState } from 'react';
import { Plus, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import { Badge, Button, Progress, Section, Segmented, Switch, cx } from '../../../../kit';
import { useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import { player } from '../../../../../app/player';
import { ease } from '../../../../../core/camera';
import { formatTime, sourceToOutput } from '../../../../../core/timeline';
import type { ZoomEasing } from '../../../../../core/types';
import { Hint, ScaledSlider, patchSettings, useRafLoop, useReducedMotion } from '../shared';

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
        <ScaledSlider label={t('inspector.camera.transition')} value={camera.transition} min={0.15} max={2} step={0.05} decimals={2} unit=" s" defaultValue={0.8} onValue={(transition) => patchSettings({ camera: { transition } }, 'camera:transition')} />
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
        <div className="insp-row">
          <Button size="sm" variant="primary" icon={<WandSparkles size={14} />} loading={running} onClick={() => void useEditor.getState().runAutoZoom({ sensitivity: sens })}>
            {running ? t('inspector.camera.analyzing') : t('inspector.camera.rerun')}
          </Button>
          <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} disabled={running || autoCount === 0} onClick={() => useEditor.getState().clearAutoZooms()}>
            {t('inspector.camera.clear')}
          </Button>
        </div>
        <div aria-live="polite" className="insp-autostatus">
          {running && <Progress value={auto.progress} size="xs" label={t('inspector.camera.analyzing')} />}
          {!running && auto.status === 'done' && <span className="insp-status insp-status--ok">{t('inspector.camera.found', { count: autoCount })}</span>}
          {!running && auto.status === 'error' && <span className="insp-status insp-status--err">{t('inspector.camera.autoError')}</span>}
        </div>
      </div>
    </Section>
  );
}

/** Tiny animated plot of the easing curve: a dot rides the curve in a loop. */
function CurvePreview({ easing, duration }: { easing: ZoomEasing; duration: number }) {
  const t = useT();
  const dot = useRef<SVGCircleElement>(null);
  const box = useRef<SVGRectElement>(null);
  const reduced = useReducedMotion();
  const W = 120;
  const H = 44;
  const path = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 48; i++) {
      const x = i / 48;
      pts.push(`${i === 0 ? 'M' : 'L'}${(4 + x * (W - 8)).toFixed(1)} ${(H - 5 - ease(easing, x) * (H - 10)).toFixed(1)}`);
    }
    return pts.join(' ');
  }, [easing]);
  useRafLoop((ms) => {
    const period = 2200;
    const ph = (ms % period) / period;
    const p = ph < 0.15 ? 0 : ph > 0.85 ? 1 : (ph - 0.15) / 0.7;
    const e = ease(easing, p);
    dot.current?.setAttribute('cx', (4 + p * (W - 8)).toFixed(1));
    dot.current?.setAttribute('cy', (H - 5 - e * (H - 10)).toFixed(1));
    // Mini "viewport" grows with the eased value (1x -> 2x zoom).
    const s = 1 / (1 + e);
    const bw = 38 * s;
    const bh = 24 * s;
    box.current?.setAttribute('width', bw.toFixed(1));
    box.current?.setAttribute('height', bh.toFixed(1));
    box.current?.setAttribute('x', (W - 46 + (38 - bw) / 2).toFixed(1));
    box.current?.setAttribute('y', (6 + (24 - bh) / 2).toFixed(1));
  }, !reduced);
  return (
    <div className="insp-curve" role="img" aria-label={t('inspector.camera.curveLabel', { name: t(`inspector.camera.easing.${easing}`), s: duration.toFixed(2) })}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <path d={path} className="insp-curve__line" fill="none" />
        <circle ref={dot} r="3.2" cx={W - 4} cy="5" className="insp-curve__dot" />
      </svg>
    </div>
  );
}

function ZoomList() {
  const t = useT();
  const zooms = useEditor((s) => s.project?.zooms);
  const clips = useEditor((s) => s.project?.clips);
  const sel = useEditor((s) => s.selection);
  const outStart = (start: number) => (clips ? sourceToOutput(clips, start) : null);
  return (
    <Section title={t('inspector.camera.zooms')} actions={zooms?.length ? <Badge size="sm">{zooms.length}</Badge> : undefined}>
      <Button size="sm" variant="secondary" fullWidth icon={<Plus size={14} />} onClick={() => useEditor.getState().addZoomAtPlayhead()}>
        {t('inspector.camera.addZoom')}
      </Button>
      {!zooms?.length ? (
        <Hint>{t('inspector.camera.noZooms')}</Hint>
      ) : (
        <ul className="insp-list" aria-label={t('inspector.camera.zooms')}>
          {zooms.map((z) => {
            const out = outStart(z.start);
            const selected = sel?.kind === 'zoom' && sel.id === z.id;
            return (
              <li key={z.id}>
                <button
                  type="button"
                  className={cx('insp-listitem', selected && 'is-selected')}
                  aria-current={selected || undefined}
                  onClick={() => {
                    useEditor.getState().select({ kind: 'zoom', id: z.id });
                    player.seek(out ?? 0);
                  }}
                >
                  <span className="insp-listitem__time tabular">{formatTime(out ?? z.start)}</span>
                  <span className="insp-listitem__main">
                    <span className="tabular">{z.scale.toFixed(1)}×</span>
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
