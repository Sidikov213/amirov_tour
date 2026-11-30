import { useId } from 'react';
import { Crop, RotateCcw } from 'lucide-react';
import { AutoGlyph } from '../../shell/AutoMark';
import { Button, ColorInput, Field, Section, Switch, TextInput, cx, radioGroupKeyDown, rovingTabIndex } from '../../../../kit';
import { useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import { useEditorUI } from '../../../../../app/uiStore';
import { DEFAULT_BROWSER_TITLE } from '../../../../../core/render/chrome';
import { autoStandardAspect } from '../../../../../core/render/layout';
import { screenSizeOf } from '../../../../../core/export/sizing';
import type { AspectRatio, WindowChrome } from '../../../../../core/types';
import { Dimmed, Group, Hint, ScaledSlider, patchSettings } from '../shared';

const ASPECTS: { id: AspectRatio; w: number; h: number; label: string }[] = [
  { id: 'auto', w: 0, h: 0, label: 'inspector.frame.aspect.auto' },
  { id: '16:9', w: 16, h: 9, label: '16:9' },
  { id: '9:16', w: 9, h: 16, label: '9:16' },
  { id: '1:1', w: 1, h: 1, label: '1:1' },
  { id: '4:5', w: 4, h: 5, label: '4:5' },
  { id: '4:3', w: 4, h: 3, label: '4:3' },
];

const CHROMES: WindowChrome[] = ['none', 'macos-light', 'macos-dark', 'browser-light', 'browser-dark'];

const ASPECT_HINT: Record<AspectRatio, string> = { auto: 'auto', '16:9': '169', '9:16': '916', '1:1': '11', '4:5': '45', '4:3': '43' };

const BORDER_SWATCHES = ['rgba(255,255,255,0.18)', 'rgba(255,255,255,0.6)', '#ffffff', '#000000', 'rgba(0,0,0,0.3)', '#8b8c90'];

export function FrameTab() {
  const t = useT();
  const settings = useEditor((s) => s.project?.settings);
  const isImage = useEditor((s) => s.project?.kind === 'image');
  // The standard ratio 'auto' snapped to (e.g. "16:9"), or null when the source is far from every standard ratio.
  const autoRatio = useEditor((s) => (s.project && s.project.settings.aspect === 'auto' ? autoStandardAspect(s.project.settings, screenSizeOf(s.project))?.label ?? null : null));
  const titleId = useId();
  if (!settings) return null;
  const { frame, aspect, crop, watermark } = settings;

  return (
    <>
      <Section title={t('inspector.frame.aspect')}>
        <div className="insp-aspects" role="radiogroup" aria-label={t('inspector.frame.aspect')} onKeyDown={radioGroupKeyDown}>
          {ASPECTS.map((a, i) => {
            const selected = aspect === a.id;
            const label = a.id === 'auto' ? t(a.label) : a.label;
            const long = Math.max(a.w, a.h) || 1;
            return (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={rovingTabIndex(selected, i, ASPECTS.some((x) => x.id === aspect))}
                className={cx('insp-aspect', selected && 'is-selected')}
                onClick={() => patchSettings({ aspect: a.id })}
              >
                <span className="insp-aspect__box">
                  {a.id === 'auto' ? (
                    <span className="insp-aspect__shape insp-aspect__shape--auto" aria-hidden="true">
                      <AutoGlyph size={10} />
                    </span>
                  ) : (
                    <span className="insp-aspect__shape" style={{ width: `${(a.w / long) * 100}%`, height: `${(a.h / long) * 100}%` }} aria-hidden="true" />
                  )}
                </span>
                <span className="insp-aspect__label">{label}</span>
              </button>
            );
          })}
        </div>
        <Hint>
          {aspect === 'auto'
            ? autoRatio
              ? t(isImage ? 'inspector.frame.aspectHint.autoImageRatio' : 'inspector.frame.aspectHint.autoRatio', { ratio: autoRatio })
              : t(isImage ? 'inspector.frame.aspectHint.autoImage' : 'inspector.frame.aspectHint.auto')
            : t(`inspector.frame.aspectHint.${ASPECT_HINT[aspect] ?? 'auto'}`)}
        </Hint>
      </Section>

      <Section title={t('inspector.frame.card')}>
        <ScaledSlider label={t('inspector.frame.padding')} value={frame.padding} min={0} max={0.35} scale={100} step={0.5} unit="%" decimals={1} defaultValue={0.08} onValue={(padding) => patchSettings({ frame: { padding } }, 'frame:padding')} />
        <ScaledSlider label={t('inspector.frame.radius')} value={frame.radius} min={0} max={0.08} scale={100} step={0.1} unit="%" decimals={1} defaultValue={0.018} onValue={(radius) => patchSettings({ frame: { radius } }, 'frame:radius')} />
        <ScaledSlider label={t('inspector.frame.shadow')} value={frame.shadow} min={0} max={1} scale={100} step={1} unit="%" defaultValue={0.6} onValue={(shadow) => patchSettings({ frame: { shadow } }, 'frame:shadow')} />
        <Group>
          <ScaledSlider label={t('inspector.frame.border')} value={frame.borderWidth} min={0} max={0.012} scale={100} step={0.05} unit="%" decimals={2} defaultValue={0} onValue={(borderWidth) => patchSettings({ frame: { borderWidth } }, 'frame:border')} />
          <Dimmed off={frame.borderWidth <= 0}>
            <Field label={t('inspector.frame.borderColor')} layout="column">
              <ColorInput size="sm" aria-label={t('inspector.frame.borderColor')} value={frame.borderColor} swatches={BORDER_SWATCHES} onChange={(borderColor) => patchSettings({ frame: { borderColor } }, 'frame:borderColor')} />
            </Field>
          </Dimmed>
        </Group>
      </Section>

      <Section title={t('inspector.frame.window')}>
        <div className="insp-chromes" role="radiogroup" aria-label={t('inspector.frame.window')} onKeyDown={radioGroupKeyDown}>
          {CHROMES.map((c, i) => (
            <button key={c} type="button" role="radio" aria-checked={frame.chrome === c} tabIndex={rovingTabIndex(frame.chrome === c, i, CHROMES.includes(frame.chrome))} className={cx('insp-chrome', frame.chrome === c && 'is-selected')} onClick={() => patchSettings({ frame: { chrome: c } })}>
              <span className={cx('insp-chrome__thumb', `insp-chrome__thumb--${c}`)} aria-hidden="true">
                <span className="insp-chrome__bar">
                  {c.startsWith('macos') && (
                    <>
                      <i /> <i /> <i />
                    </>
                  )}
                  {c.startsWith('browser') && (
                    <>
                      <i /> <i /> <i />
                      <b />
                    </>
                  )}
                </span>
                <span className="insp-chrome__body" />
              </span>
              <span className="insp-chrome__label">{t(`inspector.frame.chrome.${c}`)}</span>
            </button>
          ))}
        </div>
        {frame.chrome !== 'none' && (
          <Field label={t('inspector.frame.chromeTitle')} htmlFor={titleId} layout="column">
            <TextInput
              id={titleId}
              fullWidth
              size="sm"
              value={frame.chromeTitle ?? ''}
              // An empty title draws the default address in a browser bar and nothing on a macOS bar.
              placeholder={frame.chrome.startsWith('browser') ? DEFAULT_BROWSER_TITLE : t('inspector.frame.chromeTitlePlaceholder')}
              maxLength={80}
              onValueChange={(chromeTitle) => patchSettings({ frame: { chromeTitle } }, 'frame:chromeTitle')}
            />
          </Field>
        )}
      </Section>

      <Section title={t('inspector.frame.crop')}>
        <div className="insp-row">
          <Button size="sm" icon={<Crop size={14} />} onClick={() => useEditorUI.getState().setCropMode(true)}>
            {t('inspector.frame.cropButton')}
          </Button>
          {crop && (
            <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => patchSettings({ crop: null })}>
              {t('inspector.frame.cropReset')}
            </Button>
          )}
        </div>
        <Hint>{crop ? t('inspector.frame.cropActive', { w: Math.round(crop.w * 100), h: Math.round(crop.h * 100) }) : t('inspector.frame.cropHint')}</Hint>
      </Section>

      <Section title={t('inspector.frame.watermark')} collapsible={false}>
        <Switch checked={watermark} onChange={(v) => patchSettings({ watermark: v })} label={t('inspector.frame.watermarkLabel')} description={t('inspector.frame.watermarkHint')} />
      </Section>
    </>
  );
}
