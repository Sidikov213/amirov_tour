import { useEffect, useMemo, useRef, useState } from 'react';
import { ImageUp, Minus, Plus, Upload } from 'lucide-react';
import { Button, ColorInput, IconButton, Section, Segmented, Tooltip, cx, radioGroupKeyDown, rovingTabIndex, toast } from '../../../../kit';
import { tOr, useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import { BACKGROUND_PRESETS, backgroundToCss } from '../../../../../core/render/backgrounds';
import type { Background, GradientStop } from '../../../../../core/types';
import { Hint, ScaledSlider, setBackground } from '../shared';

type Mode = 'gradient' | 'solid' | 'image' | 'transparent';

/** Quiet, low-saturation picks for a custom colour (white, paper, studio grey, sand, sage, slate, charcoal, black). */
const SWATCHES = ['#ffffff', '#f1efea', '#d9d9d6', '#e8dccb', '#b9c6b4', '#4a5563', '#2a2a2d', '#0e0e10'];

/** Starting point when a gradient is created from scratch: the soft "fog" two-tone. */
const DEFAULT_STOPS: GradientStop[] = [
  { color: '#dce3ea', pos: 0 },
  { color: '#c7d0da', pos: 1 },
];

type Preset = (typeof BACKGROUND_PRESETS)[number];

/** Is `bg` this preset? Gradients and meshes carry the preset id; a solid preset matches by colour. */
function isPreset(bg: Background, p: Preset): boolean {
  if (bg.type === 'mesh' || bg.type === 'gradient') return bg.presetId === p.id;
  if (bg.type === 'solid' && p.background.type === 'solid') return bg.color.toLowerCase() === p.background.color.toLowerCase();
  return false;
}

function evenStops(colors: string[]): GradientStop[] {
  const n = colors.length;
  return colors.map((color, i) => ({ color, pos: n === 1 ? 0 : i / (n - 1) }));
}

function toGradient(bg: Background): Background {
  if (bg.type === 'mesh') {
    const c = bg.colors;
    return { type: 'gradient', angle: 135, stops: evenStops([c[1] ?? c[0] ?? DEFAULT_STOPS[0].color, c[3] ?? c[2] ?? DEFAULT_STOPS[1].color]) };
  }
  if (bg.type === 'solid') return { type: 'gradient', angle: 135, stops: evenStops([bg.color, DEFAULT_STOPS[1].color]) };
  return { type: 'gradient', angle: 135, stops: DEFAULT_STOPS.map((s) => ({ ...s })) };
}

function primaryColor(bg: Background): string {
  if (bg.type === 'solid') return bg.color;
  if (bg.type === 'gradient') return bg.stops[0]?.color ?? '#1a1a1d';
  if (bg.type === 'mesh') return bg.colors[1] ?? bg.colors[0] ?? '#1a1a1d';
  return '#1a1a1d';
}

export function BackgroundTab() {
  const t = useT();
  const bg = useEditor((s) => s.project?.settings.background);
  const kind = useEditor((s) => s.project?.kind);
  const [forced, setForced] = useState<Mode | null>(null);
  const bgType = bg?.type;
  useEffect(() => setForced(null), [bgType]);
  if (!bg) return null;

  const derived: Mode | '' = bg.type === 'mesh' ? '' : bg.type;
  const mode: Mode | '' = forced ?? derived;

  const options: { value: Mode; label: string }[] = [
    { value: 'gradient', label: t('inspector.bg.gradient') },
    { value: 'solid', label: t('inspector.bg.solid') },
    { value: 'image', label: t('inspector.bg.image') },
  ];
  if (kind === 'image') options.push({ value: 'transparent', label: t('inspector.bg.transparent') });

  const pickMode = (m: Mode) => {
    if (m === 'gradient') {
      if (bg.type !== 'gradient') setBackground(toGradient(bg));
      setForced(null);
    } else if (m === 'solid') {
      if (bg.type !== 'solid') setBackground({ type: 'solid', color: primaryColor(bg) });
      setForced(null);
    } else if (m === 'transparent') {
      if (bg.type !== 'transparent') setBackground({ type: 'transparent' });
      setForced(null);
    } else {
      setForced(bg.type === 'image' ? null : 'image');
    }
  };

  const anyPreset = BACKGROUND_PRESETS.some((p) => isPreset(bg, p));
  return (
    <>
      <Section title={t('inspector.bg.presets')}>
        <div className="insp-swatches" role="radiogroup" aria-label={t('inspector.bg.presets')} onKeyDown={radioGroupKeyDown}>
          {BACKGROUND_PRESETS.map((p, i) => {
            const selected = isPreset(bg, p);
            const name = tOr(`inspector.bg.preset.${p.id}`, p.name);
            return (
              <Tooltip key={p.id} content={name} delay={150}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={rovingTabIndex(selected, i, anyPreset)}
                  aria-label={name}
                  className={cx('insp-swatch', selected && 'is-selected')}
                  style={{ background: backgroundToCss(p.background) }}
                  onClick={() => {
                    setBackground(structuredClone(p.background));
                    setForced(null);
                  }}
                />
              </Tooltip>
            );
          })}
        </div>
      </Section>

      <Section title={t('inspector.bg.custom')}>
        <Segmented<Mode | ''>
          fullWidth
          size="sm"
          aria-label={t('inspector.bg.custom')}
          options={options}
          value={mode}
          onChange={(v) => v && pickMode(v)}
        />
        {mode === '' && <Hint>{t('inspector.bg.presetNote')}</Hint>}
        {mode === 'gradient' && bg.type === 'gradient' && <GradientEditor bg={bg} />}
        {mode === 'solid' && bg.type === 'solid' && (
          <ColorInput
            aria-label={t('inspector.bg.color')}
            value={bg.color}
            swatches={SWATCHES}
            onChange={(color) => setBackground({ type: 'solid', color }, 'bg:solid')}
          />
        )}
        {mode === 'image' && <ImageEditor bg={bg.type === 'image' ? bg : null} />}
        {mode === 'transparent' && <Hint>{t('inspector.bg.transparentNote')}</Hint>}
      </Section>
    </>
  );
}

function GradientEditor({ bg }: { bg: Extract<Background, { type: 'gradient' }> }) {
  const t = useT();
  const stops = bg.stops;
  const css = useMemo(() => backgroundToCss({ ...bg, angle: 90 }), [bg]);
  const write = (next: GradientStop[], angle = bg.angle, key?: string) => setBackground({ type: 'gradient', angle, stops: next }, key);
  return (
    <div className="insp-stack">
      <div className="insp-gradbar" style={{ background: css }} aria-hidden="true" />
      <div className="insp-stops">
        {stops.map((s, i) => (
          <div className="insp-stop" key={i}>
            <ColorInput
              size="sm"
              aria-label={t('inspector.bg.stop', { n: i + 1 })}
              value={s.color}
              swatches={SWATCHES}
              onChange={(color) => write(stops.map((x, j) => (j === i ? { ...x, color } : x)), bg.angle, `bg:stop${i}`)}
            />
            {stops.length > 2 && (
              <IconButton size="sm" icon={<Minus size={14} />} label={t('inspector.bg.removeStop')} onClick={() => write(evenStops(stops.filter((_, j) => j !== i).map((x) => x.color)))} />
            )}
          </div>
        ))}
        {stops.length < 3 && (
          <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => write(evenStops([...stops.map((s) => s.color), stops[stops.length - 1]?.color ?? '#ffffff']))}>
            {t('inspector.bg.addStop')}
          </Button>
        )}
      </div>
      <ScaledSlider label={t('inspector.bg.angle')} value={bg.angle} min={0} max={360} step={1} unit="°" onValue={(angle) => write(stops, Math.round(angle), 'bg:angle')} defaultValue={135} />
    </div>
  );
}

function ImageEditor({ bg }: { bg: Extract<Background, { type: 'image' }> | null }) {
  const t = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  const blob = useEditor((s) => (bg ? s.media?.assets?.[bg.mediaId] : undefined));
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error(t('inspector.bg.notImage'));
      return;
    }
    setBusy(true);
    try {
      await useEditor.getState().setBackgroundImage(file);
    } catch {
      toast.error(t('inspector.bg.uploadFailed'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="insp-stack">
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
      {url ? (
        <div className="insp-imgpick">
          <div className="insp-imgpick__thumb" style={{ backgroundImage: `url(${url})` }} role="img" aria-label={t('inspector.bg.imageCurrent')} />
          <Button size="sm" icon={<Upload size={14} />} loading={busy} onClick={() => fileRef.current?.click()}>
            {t('inspector.bg.replace')}
          </Button>
        </div>
      ) : (
        <button type="button" className="insp-upload" onClick={() => fileRef.current?.click()} disabled={busy}>
          <ImageUp size={20} aria-hidden="true" />
          <span className="insp-upload__title">{t('inspector.bg.upload')}</span>
          <span className="insp-upload__hint">{t('inspector.bg.uploadHint')}</span>
        </button>
      )}
      {bg && (
        <>
          <ScaledSlider label={t('inspector.bg.blur')} value={bg.blur} min={0} max={60} step={1} unit=" px" onValue={(blur) => setBackground({ ...bg, blur: Math.round(blur) }, 'bg:blur')} defaultValue={0} />
          <ScaledSlider label={t('inspector.bg.dim')} value={bg.dim} min={0} max={1} scale={100} step={1} unit="%" onValue={(dim) => setBackground({ ...bg, dim }, 'bg:dim')} defaultValue={0} />
        </>
      )}
    </div>
  );
}
