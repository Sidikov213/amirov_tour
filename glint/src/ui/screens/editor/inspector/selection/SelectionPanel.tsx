import { ArrowRightToLine, Captions, Clapperboard, Sparkles, Trash2, X, ZoomIn } from 'lucide-react';
import { Badge, Button, ColorInput, IconButton, Segmented, Slider, Switch, TextArea, cx, radioGroupKeyDown, rovingTabIndex } from '../../../../kit';
import { useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import { player } from '../../../../../app/player';
import { MAX_SPEED, clipOutputDuration, clipOutputStarts, formatTime } from '../../../../../core/timeline';
import type { OverlayStyle, Point, TextOverlay, ZoomMode, ZoomSegment } from '../../../../../core/types';
import { clampCenter } from '../../../../../core/camera';
import { FocusPicker } from './FocusPicker';
import { INK_DARK, INK_LIGHT, fitInk } from './textInk';
import { num, times, useSec, zoomOutputRange } from '../shared';

/** Quick picks; any other speed (e.g. set from the timeline menu) is shown as "custom" under them. */
const SPEEDS = [0.5, 1, 1.5, 2, 4, 8, MAX_SPEED];
const OVERLAY_SWATCHES = [INK_LIGHT, INK_DARK, '#ffd36e', '#ff7a59', '#b45cff', '#3dd68c', '#7aa7ff'];
const BG_SWATCHES = ['rgba(17, 17, 24, 0.78)', 'rgba(0, 0, 0, 0.6)', 'rgba(255, 255, 255, 0.9)', '#ffd36e', '#ff7a59', '#b45cff', 'rgba(0, 0, 0, 0)'];
const GRID_X = [0.2, 0.5, 0.8];
const GRID_Y = [0.14, 0.5, 0.86];

export function SelectionPanel() {
  const sel = useEditor((s) => s.selection);
  const exists = useEditor((s) => {
    if (!s.selection || !s.project) return false;
    const { kind, id } = s.selection;
    return (kind === 'clip' ? s.project.clips : kind === 'zoom' ? s.project.zooms : s.project.overlays).some((x) => x.id === id);
  });
  if (!sel || !exists) return null;
  return sel.kind === 'zoom' ? <ZoomPanel id={sel.id} /> : sel.kind === 'clip' ? <ClipPanel id={sel.id} /> : <OverlayPanel id={sel.id} />;
}

function Card({ icon, title, badge, children }: { icon: React.ReactNode; title: string; badge?: React.ReactNode; children: React.ReactNode }) {
  const t = useT();
  return (
    <section className="insp-sel" aria-label={title}>
      <header className="insp-sel__head">
        <span className="insp-sel__icon" aria-hidden="true">
          {icon}
        </span>
        <h2 className="insp-sel__title">{title}</h2>
        {badge}
        <IconButton size="sm" className="insp-sel__close" icon={<X size={14} />} label={t('inspector.sel.deselect')} onClick={() => useEditor.getState().select(null)} />
      </header>
      <div className="insp-sel__body">{children}</div>
    </section>
  );
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div className="insp-readout">
      <span>{label}</span>
      <strong className="tabular">{value}</strong>
    </div>
  );
}

function DeleteButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={onClick} disabled={disabled}>
      {label}
    </Button>
  );
}

/* ------------------------------------------------------------------ zoom */

function ZoomPanel({ id }: { id: string }) {
  const t = useT();
  const sec = useSec();
  const z = useEditor((s) => s.project?.zooms.find((x) => x.id === id));
  const clips = useEditor((s) => s.project?.clips);
  if (!z || !clips) return null;
  // Zooms live in source time; show them in output time, as on the timeline (sped-up clips shorten them).
  const range = zoomOutputRange(clips, z);
  const update = (patch: Partial<ZoomSegment>) => useEditor.getState().updateZoom(id, patch);
  return (
    <Card
      icon={<ZoomIn size={15} />}
      title={t('inspector.sel.zoom')}
      badge={
        z.auto ? (
          <Badge size="sm" tone="glint" icon={<Sparkles size={10} />}>
            {t('inspector.zoom.auto')}
          </Badge>
        ) : undefined
      }
    >
      <Slider
        label={t('inspector.zoom.scale')}
        value={Math.min(4, Math.max(1.1, z.scale))}
        min={1.1}
        max={4}
        step={0.1}
        defaultValue={1.8}
        format={(v) => times(v)}
        onChange={(scale) => update({ scale, focus: clampCenter(z.focus, scale) })}
      />
      <div className="insp-field-col">
        <span className="insp-label">{t('inspector.zoom.mode')}</span>
        <Segmented<ZoomMode>
          fullWidth
          size="sm"
          aria-label={t('inspector.zoom.mode')}
          value={z.mode}
          options={[
            { value: 'fixed', label: t('inspector.zoom.mode.fixed') },
            { value: 'follow', label: t('inspector.zoom.mode.follow') },
          ]}
          onChange={(mode) => update({ mode })}
        />
        <p className="insp-hint">{z.mode === 'follow' ? t('inspector.zoom.followHint') : t('inspector.zoom.fixedHint')}</p>
      </div>
      <div className="insp-field-col">
        <span className="insp-label">{t('inspector.zoom.focus')}</span>
        <FocusPicker zoomId={id} scale={z.scale} focus={z.focus} time={z.start} />
      </div>
      <div className="insp-readouts">
        <Readout label={t('inspector.sel.start')} value={range ? formatTime(range.start) : '—'} />
        <Readout label={t('inspector.sel.duration')} value={range ? sec(range.end - range.start) : '—'} />
      </div>
      {!range && <p className="insp-hint">{t('inspector.zoom.cutOut')}</p>}
      <div className="insp-row insp-row--between">
        <Button size="sm" variant="secondary" icon={<ArrowRightToLine size={14} />} disabled={!range} onClick={() => range && player.seek(range.start)}>
          {t('inspector.sel.jump')}
        </Button>
        <DeleteButton label={t('inspector.sel.delete')} onClick={() => useEditor.getState().removeZoom(id)} />
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ clip */

function ClipPanel({ id }: { id: string }) {
  const t = useT();
  const sec = useSec();
  const clip = useEditor((s) => s.project?.clips.find((c) => c.id === id));
  const clips = useEditor((s) => s.project?.clips);
  const hasAudio = useEditor((s) => s.project?.screen.hasAudio ?? false);
  if (!clip || !clips) return null;
  const known = SPEEDS.includes(clip.speed);
  const index = clips.findIndex((c) => c.id === id);
  const starts = clipOutputStarts(clips);
  return (
    <Card icon={<Clapperboard size={15} />} title={t('inspector.sel.clip')}>
      <div className="insp-field-col">
        <span className="insp-label">{t('inspector.clip.speed')}</span>
        <Segmented<number>
          fullWidth
          size="sm"
          aria-label={t('inspector.clip.speed')}
          value={clip.speed}
          options={SPEEDS.map((s) => ({ value: s, label: times(s, 2) }))}
          onChange={(speed) => useEditor.getState().setClipSpeed(id, speed)}
        />
        {!known && <p className="insp-hint">{t('inspector.clip.customSpeed', { speed: num(clip.speed, 2) })}</p>}
      </div>
      <Switch checked={!!clip.muted} onChange={() => useEditor.getState().toggleClipMute(id)} label={t('inspector.clip.mute')} description={hasAudio ? undefined : t('inspector.clip.noAudio')} disabled={!hasAudio} />
      <div className="insp-readouts">
        <Readout label={t('inspector.sel.start')} value={formatTime(starts[index] ?? 0)} />
        <Readout label={t('inspector.sel.duration')} value={sec(clipOutputDuration(clip))} />
        <Readout label={t('inspector.clip.source')} value={sec(clip.sourceEnd - clip.sourceStart)} />
      </div>
      <div className="insp-row insp-row--between">
        <Button size="sm" variant="secondary" icon={<ArrowRightToLine size={14} />} onClick={() => player.seek(starts[index] ?? 0)}>
          {t('inspector.sel.jump')}
        </Button>
        <DeleteButton label={t('inspector.sel.delete')} disabled={clips.length <= 1} onClick={() => useEditor.getState().deleteSelection()} />
      </div>
    </Card>
  );
}

/* --------------------------------------------------------------- overlay */

function OverlayPanel({ id }: { id: string }) {
  const t = useT();
  const sec = useSec();
  const o = useEditor((s) => s.project?.overlays.find((x) => x.id === id));
  if (!o) return null;
  const update = (patch: Partial<TextOverlay>) => useEditor.getState().updateOverlay(id, patch);
  const hasBg = o.style === 'pill' || o.style === 'caption';
  const styles: OverlayStyle[] = ['pill', 'caption', 'title', 'plain'];
  return (
    <Card icon={<Captions size={15} />} title={t('inspector.sel.text')}>
      <TextArea
        aria-label={t('inspector.text.content')}
        placeholder={t('inspector.text.placeholder')}
        rows={2}
        maxLength={400}
        value={o.text}
        onValueChange={(text) => update({ text })}
      />
      <div className="insp-field-col">
        <span className="insp-label">{t('inspector.text.style')}</span>
        <Segmented<OverlayStyle>
          fullWidth
          size="sm"
          aria-label={t('inspector.text.style')}
          value={o.style}
          options={styles.map((s) => ({ value: s, label: t(`inspector.text.style.${s}`) }))}
          onChange={(style) => {
            update({ style });
            fitInk(id);
          }}
        />
      </div>
      <Slider label={t('inspector.text.size')} value={Math.round(o.size * 1000) / 10} min={2} max={15} step={0.5} defaultValue={4.5} format={(v) => `${num(v, 1)}%`} onChange={(v) => update({ size: v / 100 })} />
      <div className="insp-colors">
        <div className="insp-field-col">
          <span className="insp-label">{t('inspector.text.color')}</span>
          <ColorInput size="sm" aria-label={t('inspector.text.color')} value={o.color} swatches={OVERLAY_SWATCHES} onChange={(color) => update({ color })} />
        </div>
        {hasBg && (
          <div className="insp-field-col">
            <span className="insp-label">{t('inspector.text.background')}</span>
            <ColorInput size="sm" aria-label={t('inspector.text.background')} value={o.background} swatches={BG_SWATCHES}
              onChange={(background) => {
                update({ background });
                fitInk(id);
              }}
            />
          </div>
        )}
      </div>
      <div className="insp-field-col">
        <span className="insp-label">{t('inspector.text.position')}</span>
        <div className="insp-posrow">
          <PositionGrid value={o.position} onChange={(position) => update({ position })} />
          <p className="insp-hint">{t('inspector.text.positionHint')}</p>
        </div>
      </div>
      <div className="insp-readouts">
        <Readout label={t('inspector.sel.start')} value={formatTime(o.start)} />
        <Readout label={t('inspector.sel.duration')} value={sec(o.end - o.start)} />
      </div>
      <p className="insp-hint">{t('inspector.text.timingHint')}</p>
      <div className="insp-row insp-row--between">
        <Button size="sm" variant="secondary" icon={<ArrowRightToLine size={14} />} onClick={() => player.seek(o.start)}>
          {t('inspector.sel.jump')}
        </Button>
        <DeleteButton label={t('inspector.sel.delete')} onClick={() => useEditor.getState().removeOverlay(id)} />
      </div>
    </Card>
  );
}

const POS_NAMES = [
  ['topLeft', 'topCenter', 'topRight'],
  ['middleLeft', 'center', 'middleRight'],
  ['bottomLeft', 'bottomCenter', 'bottomRight'],
];

function PositionGrid({ value, onChange }: { value: Point; onChange: (p: Point) => void }) {
  const t = useT();
  const near = (a: number, b: number) => Math.abs(a - b) < 0.06;
  const anyOn = GRID_Y.some((y) => near(value.y, y)) && GRID_X.some((x) => near(value.x, x));
  return (
    <div className="insp-posgrid" role="radiogroup" aria-label={t('inspector.text.position')} onKeyDown={radioGroupKeyDown}>
      {GRID_Y.map((y, r) =>
        GRID_X.map((x, c) => {
          const on = near(value.x, x) && near(value.y, y);
          return (
            <button
              key={`${r}${c}`}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={rovingTabIndex(on, r * GRID_X.length + c, anyOn)}
              aria-label={t(`inspector.text.pos.${POS_NAMES[r][c]}`)}
              title={t(`inspector.text.pos.${POS_NAMES[r][c]}`)}
              className={cx('insp-posgrid__cell', on && 'is-selected')}
              onClick={() => onChange({ x, y })}
            >
              <span />
            </button>
          );
        }),
      )}
    </div>
  );
}
