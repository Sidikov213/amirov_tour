import { Circle, RotateCcw, Square, SquareRoundCorner } from 'lucide-react';
import { Button, ColorInput, Field, Section, Segmented, Switch, cx, radioGroupKeyDown, rovingTabIndex } from '../../../../kit';
import { useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import type { WebcamCorner, WebcamShape } from '../../../../../core/types';
import { Dimmed, Hint, ScaledSlider, patchSettings } from '../shared';

const CORNERS: WebcamCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
const BORDER_SWATCHES = ['#ffffff', '#000000', 'rgba(255,255,255,0.4)', '#d9d9d6', '#4a5563', '#e5322d'];

export function WebcamTab() {
  const t = useT();
  const w = useEditor((s) => s.project?.settings.webcam);
  if (!w) return null;
  const custom = !!w.customPosition;
  return (
    <>
      <Section title={t('inspector.webcam.title')} collapsible={false}>
        <Switch checked={w.enabled} onChange={(enabled) => patchSettings({ webcam: { enabled } })} label={t('inspector.webcam.show')} description={t('inspector.webcam.showHint')} />
      </Section>
      <Dimmed off={!w.enabled}>
        <Section title={t('inspector.webcam.look')}>
          <Field label={t('inspector.webcam.shape')}>
            <Segmented<WebcamShape>
              fullWidth
              size="sm"
              aria-label={t('inspector.webcam.shape')}
              value={w.shape}
              options={[
                { value: 'circle', icon: <Circle size={15} />, title: t('inspector.webcam.shape.circle') },
                { value: 'rounded', icon: <SquareRoundCorner size={15} />, title: t('inspector.webcam.shape.rounded') },
                { value: 'square', icon: <Square size={15} />, title: t('inspector.webcam.shape.square') },
              ]}
              onChange={(shape) => patchSettings({ webcam: { shape } })}
            />
          </Field>
          <ScaledSlider label={t('inspector.webcam.size')} value={w.size} min={0.1} max={0.5} scale={100} step={1} unit="%" defaultValue={0.22} onValue={(size) => patchSettings({ webcam: { size } }, 'webcam:size')} />
          <Switch checked={w.mirror} onChange={(mirror) => patchSettings({ webcam: { mirror } })} label={t('inspector.webcam.mirror')} />
          <Switch checked={w.shrinkOnZoom} onChange={(shrinkOnZoom) => patchSettings({ webcam: { shrinkOnZoom } })} label={t('inspector.webcam.shrink')} description={t('inspector.webcam.shrinkHint')} />
        </Section>

        <Section title={t('inspector.webcam.position')}>
          <div className="insp-corner-row">
            <div className="insp-corners" role="radiogroup" aria-label={t('inspector.webcam.corner')} onKeyDown={radioGroupKeyDown}>
              {CORNERS.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={!custom && w.corner === c}
                  tabIndex={rovingTabIndex(!custom && w.corner === c, i, !custom && CORNERS.includes(w.corner))}
                  aria-label={t(`inspector.webcam.corner.${c}`)}
                  title={t(`inspector.webcam.corner.${c}`)}
                  className={cx('insp-corner', `insp-corner--${c}`, !custom && w.corner === c && 'is-selected')}
                  onClick={() => patchSettings({ webcam: { corner: c, customPosition: null } })}
                />
              ))}
              {custom && w.customPosition && <span className="insp-corners__custom" style={{ left: `${w.customPosition.x * 100}%`, top: `${w.customPosition.y * 100}%` }} />}
            </div>
            <div className="insp-col">
              {custom ? (
                <>
                  <span className="insp-chip">{t('inspector.webcam.custom')}</span>
                  <Button size="sm" variant="ghost" icon={<RotateCcw size={13} />} onClick={() => patchSettings({ webcam: { customPosition: null } })}>
                    {t('inspector.webcam.resetPosition')}
                  </Button>
                </>
              ) : (
                <Hint>{t('inspector.webcam.dragHint')}</Hint>
              )}
            </div>
          </div>
          <ScaledSlider label={t('inspector.webcam.margin')} value={w.margin} min={0} max={0.1} scale={100} step={0.5} decimals={1} unit="%" defaultValue={0.04} disabled={custom} onValue={(margin) => patchSettings({ webcam: { margin } }, 'webcam:margin')} />
        </Section>

        <Section title={t('inspector.webcam.border')}>
          <ScaledSlider label={t('inspector.webcam.borderWidth')} value={w.borderWidth} min={0} max={0.012} scale={1000} step={0.5} decimals={1} defaultValue={0.004} onValue={(borderWidth) => patchSettings({ webcam: { borderWidth } }, 'webcam:border')} />
          <Dimmed off={w.borderWidth <= 0}>
            <Field label={t('inspector.webcam.borderColor')} layout="column">
              <ColorInput size="sm" aria-label={t('inspector.webcam.borderColor')} value={w.borderColor} swatches={BORDER_SWATCHES} onChange={(borderColor) => patchSettings({ webcam: { borderColor } }, 'webcam:borderColor')} />
            </Field>
          </Dimmed>
          <ScaledSlider label={t('inspector.webcam.shadow')} value={w.shadow} min={0} max={1} scale={100} step={1} unit="%" defaultValue={0.5} onValue={(shadow) => patchSettings({ webcam: { shadow } }, 'webcam:shadow')} />
        </Section>

        <Section title={t('inspector.webcam.sync')} defaultOpen={w.syncOffset !== 0}>
          <ScaledSlider
            label={t('inspector.webcam.syncOffset')}
            value={w.syncOffset}
            min={-1}
            max={1}
            step={0.01}
            decimals={2}
            defaultValue={0}
            format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} ${t('inspector.unit.s')}`}
            onValue={(syncOffset) => patchSettings({ webcam: { syncOffset: Math.round(syncOffset * 100) / 100 } }, 'webcam:sync')}
          />
          <Hint>{t('inspector.webcam.syncHint')}</Hint>
        </Section>
      </Dimmed>
    </>
  );
}
