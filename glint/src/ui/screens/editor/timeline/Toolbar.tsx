/**
 * Timeline toolbar: edit tools (split, delete, clip speed, clip mute), add tools (zoom, auto-zoom,
 * text) and view controls (snapping, timeline zoom, fit). Unavailable tools stay focusable with
 * aria-disabled so their tooltip can explain why.
 */
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  Gauge,
  Magnet,
  Minus,
  MoveHorizontal,
  Plus,
  RotateCcw,
  Scissors,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  Eraser,
  ZoomIn,
} from 'lucide-react';
import { MAX_SPEED, MIN_CLIP_DURATION, clampSpeed, clipIndexAtOutput } from '../../../../core/timeline';
import { useEditor } from '../../../../state/editorStore';
import { useT } from '../../../../i18n';
import { plural } from '../inspector/shared';
import { Button, Divider, IconButton, Menu, Slider, Spinner, Tooltip, cx, type MenuItem } from '../../../kit';
import { AutoGlyph } from '../shell/AutoMark';
import { addTextAt, addZoomAt, targetClip } from './actions';
import { formatSpeed } from './format';
import { MAX_PPS, ppsToSlider, sliderToPps, useView } from './view';

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 8, MAX_SPEED];
const SENSITIVITY = { fewer: 0.3, balanced: 0.5, more: 0.75 } as const;
type Sens = keyof typeof SENSITIVITY;
let lastSensitivity: Sens = 'balanced';
const SNAP_KEY = 'glint.timeline.snap';

/** Can the playhead split a clip right now? Allocation-free (runs on every playhead change). */
function canSplitAt(s: ReturnType<typeof useEditor.getState>): boolean {
  const clips = s.project?.clips;
  if (!clips || clips.length === 0) return false;
  let acc = 0;
  const tt = s.playhead;
  for (const c of clips) {
    const speed = clampSpeed(c.speed);
    const end = acc + (c.sourceEnd - c.sourceStart) / speed;
    if (tt < end - 1e-9) {
      const src = c.sourceStart + (tt - acc) * speed;
      return src - c.sourceStart >= MIN_CLIP_DURATION && c.sourceEnd - src >= MIN_CLIP_DURATION;
    }
    acc = end;
  }
  return false;
}

interface ToolProps {
  icon: ReactNode;
  label: string;
  hint: string;
  shortcut?: string;
  disabled?: boolean;
  disabledHint?: string;
  onClick: () => void;
  className?: string;
}

/** Labelled ghost button with tooltip; label collapses to icon-only on narrow timelines. */
function Tool({ icon, label, hint, shortcut, disabled, disabledHint, onClick, className }: ToolProps) {
  return (
    <Tooltip content={disabled && disabledHint ? disabledHint : hint} shortcut={disabled ? undefined : shortcut} describeChild={false}>
      <Button
        size="sm"
        variant="ghost"
        icon={icon}
        className={cx('tl-tool', disabled && 'is-disabled', className)}
        aria-disabled={disabled || undefined}
        aria-label={label}
        onClick={() => {
          if (!disabled) onClick();
        }}
      >
        <span className="tl-tool-label">{label}</span>
      </Button>
    </Tooltip>
  );
}

export const TimelineToolbar = memo(function TimelineToolbar() {
  const t = useT();
  const view = useView();
  const s = useEditor;
  const clips = s((st) => st.project?.clips);
  const zooms = s((st) => st.project?.zooms);
  const hasAudio = s((st) => !!st.project?.screen.hasAudio);
  const selection = s((st) => st.selection);
  const playheadClip = s((st) => (st.project ? clipIndexAtOutput(st.project.clips, st.playhead) : -1));
  const canSplit = s(canSplitAt);
  const azStatus = s((st) => st.autoZoom.status);
  const pps = s((st) => st.pxPerSecond);
  const duration = s((st) => st.duration);

  const [snap, setSnap] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SNAP_KEY) !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    view.snapEnabled = snap;
  }, [snap, view]);

  const selectedClipId = selection?.kind === 'clip' ? selection.id : null;
  const target = useMemo(() => {
    if (!clips) return null;
    const ph = useEditor.getState().playhead;
    return targetClip(clips, selectedClipId, ph);
    // playheadClip: re-evaluate when the playhead crosses into another clip.
  }, [clips, selectedClipId, playheadClip]);
  const speed = target ? clampSpeed(target.speed) : 1;
  const autoCount = useMemo(() => (zooms ? zooms.filter((z) => z.auto).length : 0), [zooms]);
  const running = azStatus === 'running';

  const deleteBlocked = !selection ? 'none' : selection.kind === 'clip' && (clips?.length ?? 0) <= 1 ? 'last' : null;

  const selectTarget = () => {
    if (target && selectedClipId !== target.id) useEditor.getState().select({ kind: 'clip', id: target.id });
  };

  const speedItems: MenuItem[] = [
    { type: 'label', label: t('timeline.speedHint') },
    ...SPEEDS.map<MenuItem>((v) => ({
      id: `s${v}`,
      // Values are data: mono, like the inspector's readouts.
      label: <span className="tl-speed-val">{formatSpeed(v)}</span>,
      description: v === 1 ? t('timeline.speedNormal') : undefined,
      checked: Math.abs(v - speed) < 1e-6,
      onSelect: () => {
        if (!target) return;
        selectTarget();
        useEditor.getState().setClipSpeed(target.id, v);
      },
    })),
  ];

  const runAuto = (sens: Sens) => {
    lastSensitivity = sens;
    void useEditor.getState().runAutoZoom({ sensitivity: SENSITIVITY[sens] });
  };
  const autoItems: MenuItem[] = [
    {
      id: 'rerun',
      label: autoCount > 0 || azStatus === 'done' ? t('timeline.autoZoomRerun') : t('timeline.autoZoomRun'),
      description: t('timeline.autoZoomRerunDesc'),
      icon: <RotateCcw />,
      onSelect: () => runAuto(lastSensitivity),
    },
    { type: 'separator' },
    { type: 'label', label: t('timeline.autoZoomAmount') },
    ...(['fewer', 'balanced', 'more'] as Sens[]).map<MenuItem>((k) => ({
      id: k,
      label: t(k === 'fewer' ? 'timeline.sensFewer' : k === 'more' ? 'timeline.sensMore' : 'timeline.sensBalanced'),
      checked: lastSensitivity === k,
      onSelect: () => runAuto(k),
    })),
    { type: 'separator' },
    {
      id: 'clear',
      label: t('timeline.autoZoomClear'),
      description: autoCount > 0 ? plural('timeline.autoZoomClearDesc', autoCount) : undefined,
      icon: <Eraser />,
      danger: true,
      disabled: autoCount === 0,
      onSelect: () => useEditor.getState().clearAutoZooms(),
    },
  ];

  const minPps = view.minPps();
  const sliderValue = ppsToSlider(pps, minPps);

  return (
    <div className="tl-toolbar" role="group" aria-label={t('timeline.tools')} onMouseDown={(e) => {
      // Keep keyboard focus where it was (Space keeps playing) when clicking tools with the mouse.
      if ((e.target as HTMLElement).closest('button')) e.preventDefault();
    }}>
      <div className="tl-toolbar-group">
        <Tool
          icon={<Scissors />}
          label={t('timeline.split')}
          hint={t('timeline.splitHint')}
          shortcut="S"
          disabled={!canSplit}
          disabledHint={t('timeline.splitDisabled')}
          onClick={() => useEditor.getState().splitAtPlayhead()}
        />
        <Tool
          icon={<Trash2 />}
          label={t('timeline.delete')}
          hint={t('timeline.deleteHint')}
          shortcut="Delete"
          disabled={deleteBlocked !== null}
          disabledHint={deleteBlocked === 'last' ? t('timeline.deleteLastClip') : t('timeline.deleteNothing')}
          onClick={() => useEditor.getState().deleteSelection()}
        />
        <Divider vertical className="tl-divider" />
        <Tooltip content={t('timeline.speedHint')} describeChild={false}>
          <Menu
            aria-label={t('timeline.speedHint')}
            items={speedItems}
            trigger={
              <Button
                size="sm"
                variant="ghost"
                icon={<Gauge />}
                iconRight={<ChevronDown className="tl-chevron" />}
                className={cx('tl-tool', 'tl-speed', speed !== 1 && 'is-on')}
                aria-label={`${t('timeline.speed')}: ${formatSpeed(speed)}`}
                disabled={!target}
              >
                <span className="tabular">{formatSpeed(speed)}</span>
              </Button>
            }
          />
        </Tooltip>
        <IconButton
          size="sm"
          icon={target?.muted ? <VolumeX /> : <Volume2 />}
          label={!hasAudio ? t('timeline.noAudio') : target?.muted ? t('timeline.unmute') : t('timeline.mute')}
          active={hasAudio ? !!target?.muted : undefined}
          aria-disabled={!hasAudio || !target || undefined}
          className={cx('tl-tool-icon', (!hasAudio || !target) && 'is-disabled')}
          onClick={() => {
            if (!hasAudio || !target) return;
            selectTarget();
            useEditor.getState().toggleClipMute(target.id);
          }}
        />
      </div>

      <div className="tl-toolbar-group">
        <Divider vertical className="tl-divider" />
        <Tool
          icon={<ZoomIn />}
          label={t('timeline.addZoom')}
          hint={t('timeline.addZoomHint')}
          shortcut="Z"
          onClick={() => addZoomAt(useEditor.getState().playhead)}
        />
        {running ? (
          <Tooltip content={t('timeline.finding')} describeChild={false}>
            <Button
              size="sm"
              variant="ghost"
              icon={<Spinner size="sm" />}
              className="tl-tool tl-auto is-running is-disabled"
              aria-disabled
              aria-label={t('timeline.finding')}
            >
              <span className="tl-tool-label">{t('timeline.autoZoom')}</span>
            </Button>
          </Tooltip>
        ) : (
          <Tooltip content={azStatus === 'error' ? t('timeline.autoZoomFailed') : t('timeline.autoZoomHint')} describeChild={false}>
            <Menu
              aria-label={t('timeline.autoZoom')}
              items={autoItems}
              trigger={
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<AutoGlyph size={14} className="tl-autoglyph" />}
                  iconRight={<ChevronDown className="tl-chevron" />}
                  className={cx('tl-tool', 'tl-auto', azStatus === 'error' && 'is-error')}
                  aria-label={t('timeline.autoZoom')}
                >
                  <span className="tl-tool-label">{t('timeline.autoZoom')}</span>
                </Button>
              }
            />
          </Tooltip>
        )}
        <Tool
          icon={<Type />}
          label={t('timeline.addText')}
          hint={t('timeline.addTextHint')}
          shortcut="T"
          onClick={() => addTextAt(useEditor.getState().playhead)}
        />
      </div>

      <div className="tl-toolbar-spacer" />

      <div className="tl-toolbar-group tl-zoomctl">
        <IconButton
          size="sm"
          icon={<Magnet />}
          label={t('timeline.snap')}
          tooltip={t('timeline.snapHint')}
          active={snap}
          className="tl-tool-icon"
          onClick={() =>
            setSnap((v) => {
              try {
                localStorage.setItem(SNAP_KEY, v ? '0' : '1');
              } catch {
                /* per-viewer convenience only */
              }
              return !v;
            })
          }
        />
        <Divider vertical className="tl-divider" />
        <IconButton
          size="sm"
          icon={<Minus />}
          label={t('timeline.zoomOut')}
          shortcut="-"
          className="tl-tool-icon"
          aria-disabled={pps <= minPps + 1e-6 || undefined}
          onClick={() => view.zoomBy(1 / 1.25)}
        />
        <Slider
          className="tl-zoom-slider"
          showValue={false}
          format={(v) => `${Math.round(v)}%`}
          aria-label={t('timeline.zoomLevel')}
          min={0}
          max={100}
          step={0.5}
          value={sliderValue}
          onChange={(v) => view.requestZoom(sliderToPps(v, minPps))}
        />
        <IconButton
          size="sm"
          icon={<Plus />}
          label={t('timeline.zoomIn')}
          shortcut="+"
          className="tl-tool-icon"
          aria-disabled={pps >= MAX_PPS - 1e-6 || undefined}
          onClick={() => view.zoomBy(1.25)}
        />
        <Tool
          icon={<MoveHorizontal />}
          label={t('timeline.fit')}
          hint={t('timeline.fitHint')}
          disabled={duration <= 0}
          onClick={() => view.fit()}
          className="tl-fit"
        />
      </div>
    </div>
  );
});
