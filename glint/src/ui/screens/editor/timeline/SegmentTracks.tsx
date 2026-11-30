/**
 * Zoom track (segments anchored in SOURCE time, drawn at their mapped output range) and text track
 * (overlays anchored in OUTPUT time). Blocks can be selected, moved and resized with snapping;
 * double-clicking empty space adds a new one there.
 */
import {
  memo,
  useCallback,
  useMemo,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent as RMouseEvent,
  type PointerEvent as RPointerEvent,
} from 'react';
import { Type, ZoomIn } from 'lucide-react';
import { AutoGlyph } from '../shell/AutoMark';
import { clamp } from '../../../../core/ids';
import {
  MIN_OVERLAY_DURATION,
  clipOutputStarts,
  formatTime,
  outputToSourceTime,
  sourceRangeToOutputRanges,
} from '../../../../core/timeline';
import type { OutputRange } from '../../../../core/timeline';
import type { TextOverlay, ZoomSegment } from '../../../../core/types';
import { player } from '../../../../app/player';
import { useEditor } from '../../../../state/editorStore';
import { useT } from '../../../../i18n';
import { cx } from '../../../kit';
import { addTextAt, addZoomAt } from './actions';
import { formatDuration, formatScale } from './format';
import { outputToSourceEnd, snapTargets, snapTimes, startDrag, startScrub, type DragMods } from './interaction';
import type { TrimInfo } from './VideoTrack';
import { useView, type TimelineView } from './view';

type Part = 'body' | 'start' | 'end';
const EMPTY_Z: ZoomSegment[] = [];
const EMPTY_O: TextOverlay[] = [];
/** Overlays are dropped by the store below MIN_OVERLAY_DURATION: keep a safety margin. */
const MIN_TEXT = MIN_OVERLAY_DURATION + 0.05;
/** Zoom segments: the store enforces 0.4s; never ask for less. */
const MIN_ZOOM_OUT = 0.4;

// ---------------------------------------------------------------------------
// Shared block
// ---------------------------------------------------------------------------

interface SegBlockProps {
  id: string;
  kind: 'zoom' | 'overlay';
  t0: number;
  t1: number;
  selected: boolean;
  held?: boolean;
  auto?: boolean;
  /** Zoom blocks: camera ease-in/out duration drawn as ramps (seconds). */
  ramp?: number;
  /** Text blocks that overlap others: sub-lane index and count (labels never overprint). */
  lane?: number;
  lanes?: number;
  label: string;
  ariaLabel: string;
  onPointerDown(id: string, part: Part, e: RPointerEvent<HTMLDivElement>): void;
  onKeyDown(id: string, e: KeyboardEvent<HTMLDivElement>): void;
}

const SegBlock = memo(function SegBlock(p: SegBlockProps) {
  const t = useT();
  return (
    <div
      className={cx(
        'tl-block',
        'tl-seg',
        `tl-seg--${p.kind}`,
        p.selected && 'is-selected',
        p.held && 'is-held',
        p.auto && 'is-auto',
        (p.lanes ?? 1) > 1 && 'is-stacked',
      )}
      style={{ '--t0': p.t0, '--t1': p.t1, '--ramp': p.ramp ?? 0, '--lane': p.lane ?? 0, '--lanes': p.lanes ?? 1 } as CSSProperties}
      role="button"
      tabIndex={0}
      aria-pressed={p.selected}
      aria-label={p.ariaLabel}
      aria-description={t('timeline.blockKeys')}
      onPointerDown={(e) => {
        const part = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part as Part | undefined;
        p.onPointerDown(p.id, part ?? 'body', e);
      }}
      onMouseDown={(e) => e.preventDefault()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => p.onKeyDown(p.id, e)}
    >
      <span className="tl-handle tl-handle--start" data-part="start" title={t('timeline.resizeStart')} />
      <span className="tl-seg-label">
        <span className="tl-seg-icon" aria-hidden="true">
          {p.kind === 'zoom' ? <ZoomIn /> : <Type />}
        </span>
        <span className="tl-seg-text">{p.label}</span>
        {p.auto && (
          <span className="tl-seg-auto" aria-hidden="true">
            <AutoGlyph size={10} />
            {t('timeline.auto')}
          </span>
        )}
      </span>
      <span className="tl-handle tl-handle--end" data-part="end" title={t('timeline.resizeEnd')} />
    </div>
  );
});

/** Pointerdown / double-click on the empty part of a lane. */
function useLaneHandlers(view: TimelineView, add: (t: number) => void) {
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    useEditor.getState().select(null);
    startScrub(view, e.nativeEvent);
  };
  const onDoubleClick = (e: RMouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const tt = view.timeAtClientX(e.clientX);
    const dur = useEditor.getState().duration;
    if (tt < 0 || tt > dur) return;
    add(tt);
  };
  return { onPointerDown, onDoubleClick };
}

function nudgeDelta(e: KeyboardEvent): number | null {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return null;
  return (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1);
}

// ---------------------------------------------------------------------------
// Zoom track
// ---------------------------------------------------------------------------

interface ZoomItem {
  z: ZoomSegment;
  r: OutputRange;
}

export const ZoomTrack = memo(function ZoomTrack({ trim }: { trim: TrimInfo | null }) {
  const t = useT();
  const view = useView();
  const zooms = useEditor((s) => s.project?.zooms ?? EMPTY_Z);
  const clips = useEditor((s) => s.project?.clips);
  const transition = useEditor((s) => s.project?.settings.camera.transition ?? 0.6);
  const selectedId = useEditor((s) => (s.selection?.kind === 'zoom' ? s.selection.id : null));
  const azStatus = useEditor((s) => s.autoZoom.status);
  const azProgress = useEditor((s) => s.autoZoom.progress);

  const items = useMemo<ZoomItem[]>(() => {
    if (!clips) return [];
    const out: ZoomItem[] = [];
    for (const z of zooms) {
      const r = sourceRangeToOutputRanges(clips, z.start, z.end)[0];
      if (r && r.end - r.start > 1e-6) out.push({ z, r });
    }
    return out;
  }, [zooms, clips]);

  // Output time from which blocks are visually held during a shrinking trim.
  const holdFrom = useMemo(() => {
    if (!trim || !clips) return Infinity;
    if (trim.fromClip >= clips.length) return Infinity;
    return clipOutputStarts(clips)[trim.fromClip];
  }, [trim, clips]);

  const onBlockPointerDown = useCallback(
    (id: string, part: Part, e: RPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const s = useEditor.getState();
      const p = s.project;
      if (!p) return;
      const z = p.zooms.find((x) => x.id === id);
      const r = z ? sourceRangeToOutputRanges(p.clips, z.start, z.end)[0] : null;
      if (!z || !r) return;
      s.select({ kind: 'zoom', id });
      const startT = view.timeAtClientX(e.clientX);
      const targets = snapTargets(p, { zoomId: id });
      const srcLen = z.end - z.start;
      const key = `tl-zoom:${id}`;
      const width = r.end - r.start;
      startDrag(
        view,
        e.nativeEvent,
        {
          move(clientX: number, mods: DragMods) {
            const st = useEditor.getState();
            const cur = st.project;
            if (!cur) return;
            const dur = st.duration;
            const dt = view.timeAtClientX(clientX) - startT;
            const snapOn = view.snapEnabled && !mods.alt;
            let snapped: number | null = null;
            if (part === 'body') {
              let a = r.start + dt;
              if (snapOn) {
                const sn = snapTimes([a, a + width], targets, view.pps);
                if (sn) {
                  a += sn.delta;
                  snapped = sn.at;
                }
              }
              a = clamp(a, 0, Math.max(0, dur - MIN_ZOOM_OUT));
              const ns = outputToSourceTime(cur.clips, a);
              st.updateZoom(id, { start: ns, end: ns + srcLen }, { coalesceKey: key });
              const nz = useEditor.getState().project?.zooms.find((x) => x.id === id);
              const nr = nz ? sourceRangeToOutputRanges(cur.clips, nz.start, nz.end)[0] : null;
              view.showReadout(nr ? nr.start : a, formatTime(nr ? nr.start : a));
            } else if (part === 'start') {
              let a = clamp(r.start + dt, 0, r.end - MIN_ZOOM_OUT);
              if (snapOn) {
                const sn = snapTimes([a], targets, view.pps);
                if (sn && sn.at < r.end - MIN_ZOOM_OUT) {
                  a = sn.at;
                  snapped = sn.at;
                }
              }
              st.updateZoom(id, { start: outputToSourceTime(cur.clips, a) }, { coalesceKey: key });
              const nz = useEditor.getState().project?.zooms.find((x) => x.id === id);
              const nr = nz ? sourceRangeToOutputRanges(cur.clips, nz.start, nz.end)[0] : null;
              if (nr) view.showReadout(nr.start, formatDuration(nr.end - nr.start));
            } else {
              let b = clamp(r.end + dt, r.start + MIN_ZOOM_OUT, dur);
              if (snapOn) {
                const sn = snapTimes([b], targets, view.pps);
                if (sn && sn.at > r.start + MIN_ZOOM_OUT) {
                  b = sn.at;
                  snapped = sn.at;
                }
              }
              st.updateZoom(id, { end: outputToSourceEnd(cur.clips, b) }, { coalesceKey: key });
              const nz = useEditor.getState().project?.zooms.find((x) => x.id === id);
              const nr = nz ? sourceRangeToOutputRanges(cur.clips, nz.start, nz.end)[0] : null;
              if (nr) view.showReadout(nr.end, formatDuration(nr.end - nr.start), 'before');
            }
            view.showSnap(snapped);
          },
          end() {
            view.showSnap(null);
            view.showReadout(null);
          },
        },
        {
          cursor: part === 'body' ? 'grabbing' : 'ew-resize',
          onClick: (ev) => {
            // Put the playhead inside the zoom so the preview shows it.
            const ph = useEditor.getState().playhead;
            if (ph < r.start || ph >= r.end) player.seek(clamp(view.timeAtClientX(ev.clientX), r.start, r.end - 1e-3));
          },
        },
      );
    },
    [view],
  );

  const onBlockKeyDown = useCallback((id: string, e: KeyboardEvent<HTMLDivElement>) => {
    const s = useEditor.getState();
    const p = s.project;
    if (!p) return;
    const z = p.zooms.find((x) => x.id === id);
    const r = z ? sourceRangeToOutputRanges(p.clips, z.start, z.end)[0] : null;
    if (!z || !r) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      s.select({ kind: 'zoom', id });
      return;
    }
    const d = nudgeDelta(e);
    if (d === null) return;
    e.preventDefault();
    e.stopPropagation();
    const a = clamp(r.start + d, 0, Math.max(0, s.duration - MIN_ZOOM_OUT));
    const ns = outputToSourceTime(p.clips, a);
    s.select({ kind: 'zoom', id });
    s.updateZoom(id, { start: ns, end: ns + (z.end - z.start) }, { coalesceKey: `tl-zoom-key:${id}` });
  }, []);

  const lane = useLaneHandlers(view, addZoomAt);
  const running = azStatus === 'running';
  const pct = Math.round(azProgress * 100);

  return (
    <div
      className={cx('tl-track', 'tl-track--zoom', running && 'is-analyzing')}
      role="group"
      aria-label={t('timeline.track.zoom')}
      onPointerDown={lane.onPointerDown}
      onDoubleClick={lane.onDoubleClick}
    >
      {items.length === 0 && !running && (
        <span className="tl-hint" aria-hidden="true">
          {azStatus === 'error' ? t('timeline.autoZoomFailed') : t('timeline.hint.zoom')}
        </span>
      )}
      {items.map(({ z, r }) => (
        <SegBlock
          key={z.id}
          id={z.id}
          kind="zoom"
          t0={r.start}
          t1={r.end}
          selected={z.id === selectedId}
          held={r.start >= holdFrom - 1e-6}
          auto={!!z.auto}
          label={formatScale(z.scale)}
          ariaLabel={
            t('timeline.zoomLabel', { scale: formatScale(z.scale), start: formatTime(r.start), end: formatTime(r.end) }) +
            (z.auto ? `, ${t('timeline.autoZoomLabel')}` : '')
          }
          ramp={Math.min(transition, (r.end - r.start) / 2)}
          onPointerDown={onBlockPointerDown}
          onKeyDown={onBlockKeyDown}
        />
      ))}
      {running && (
        <div className="tl-analyzing" aria-hidden="true">
          <span className="tl-analyzing-label">
            <AutoGlyph />
            <span>{t('timeline.finding')}</span>
            <span className="tabular tl-analyzing-pct">{pct}%</span>
          </span>
          <span className="tl-analyzing-bar" style={{ transform: `scaleX(${azProgress})` }} />
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------------------
// Text track
// ---------------------------------------------------------------------------

/** At most this many sub-lanes; more simultaneous texts reuse them (rare, and still selectable). */
const MAX_TEXT_LANES = 3;

/**
 * Sub-lane per overlay so texts shown at the same time sit one above the other instead of drawing
 * their labels on top of each other. Greedy interval partitioning: the first lane that is free when the
 * text starts. `lanes` is the number of lanes used by the group of overlapping texts it belongs to.
 */
export function textLanes(overlays: readonly TextOverlay[]): Map<string, { lane: number; lanes: number }> {
  const out = new Map<string, { lane: number; lanes: number }>();
  const sorted = [...overlays].sort((a, b) => a.start - b.start || a.end - b.end);
  let group: string[] = [];
  let groupEnd = -Infinity;
  let ends: number[] = [];
  const flush = () => {
    const lanes = Math.min(MAX_TEXT_LANES, Math.max(1, ends.length));
    for (const id of group) {
      const v = out.get(id);
      if (v) v.lanes = lanes;
    }
    group = [];
    ends = [];
  };
  for (const o of sorted) {
    if (o.start >= groupEnd - 1e-6) flush();
    let lane = ends.findIndex((e) => e <= o.start + 1e-6);
    if (lane < 0) {
      lane = ends.length;
      ends.push(o.end);
    } else ends[lane] = o.end;
    out.set(o.id, { lane: lane % MAX_TEXT_LANES, lanes: 1 });
    group.push(o.id);
    groupEnd = Math.max(groupEnd, o.end);
  }
  flush();
  return out;
}

export const TextTrack = memo(function TextTrack() {
  const t = useT();
  const view = useView();
  const overlays = useEditor((s) => s.project?.overlays ?? EMPTY_O);
  const selectedId = useEditor((s) => (s.selection?.kind === 'overlay' ? s.selection.id : null));
  const lanes = useMemo(() => textLanes(overlays), [overlays]);

  const onBlockPointerDown = useCallback(
    (id: string, part: Part, e: RPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const s = useEditor.getState();
      const p = s.project;
      const o = p?.overlays.find((x) => x.id === id);
      if (!p || !o) return;
      s.select({ kind: 'overlay', id });
      const startT = view.timeAtClientX(e.clientX);
      const targets = snapTargets(p, { overlayId: id });
      const key = `tl-text:${id}`;
      const len = o.end - o.start;
      startDrag(
        view,
        e.nativeEvent,
        {
          move(clientX: number, mods: DragMods) {
            const st = useEditor.getState();
            const dur = st.duration;
            const dt = view.timeAtClientX(clientX) - startT;
            const snapOn = view.snapEnabled && !mods.alt;
            let snapped: number | null = null;
            if (part === 'body') {
              let a = o.start + dt;
              if (snapOn) {
                const sn = snapTimes([a, a + len], targets, view.pps);
                if (sn) {
                  a += sn.delta;
                  snapped = sn.at;
                }
              }
              a = clamp(a, 0, Math.max(0, dur - len));
              st.updateOverlay(id, { start: a, end: a + len }, { coalesceKey: key });
              view.showReadout(a, formatTime(a));
            } else if (part === 'start') {
              let a = clamp(o.start + dt, 0, o.end - MIN_TEXT);
              if (snapOn) {
                const sn = snapTimes([a], targets, view.pps);
                if (sn && sn.at <= o.end - MIN_TEXT && sn.at >= 0) {
                  a = sn.at;
                  snapped = sn.at;
                }
              }
              st.updateOverlay(id, { start: a }, { coalesceKey: key });
              view.showReadout(a, formatDuration(o.end - a));
            } else {
              let b = clamp(o.end + dt, o.start + MIN_TEXT, dur);
              if (snapOn) {
                const sn = snapTimes([b], targets, view.pps);
                if (sn && sn.at >= o.start + MIN_TEXT && sn.at <= dur) {
                  b = sn.at;
                  snapped = sn.at;
                }
              }
              st.updateOverlay(id, { end: b }, { coalesceKey: key });
              view.showReadout(b, formatDuration(b - o.start), 'before');
            }
            view.showSnap(snapped);
          },
          end() {
            view.showSnap(null);
            view.showReadout(null);
          },
        },
        {
          cursor: part === 'body' ? 'grabbing' : 'ew-resize',
          onClick: (ev) => {
            const ph = useEditor.getState().playhead;
            if (ph < o.start || ph >= o.end) player.seek(clamp(view.timeAtClientX(ev.clientX), o.start, o.end - 1e-3));
          },
        },
      );
    },
    [view],
  );

  const onBlockKeyDown = useCallback((id: string, e: KeyboardEvent<HTMLDivElement>) => {
    const s = useEditor.getState();
    const o = s.project?.overlays.find((x) => x.id === id);
    if (!o) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      s.select({ kind: 'overlay', id });
      return;
    }
    const d = nudgeDelta(e);
    if (d === null) return;
    e.preventDefault();
    e.stopPropagation();
    const len = o.end - o.start;
    const a = clamp(o.start + d, 0, Math.max(0, s.duration - len));
    s.select({ kind: 'overlay', id });
    s.updateOverlay(id, { start: a, end: a + len }, { coalesceKey: `tl-text-key:${id}` });
  }, []);

  const lane = useLaneHandlers(view, addTextAt);

  return (
    <div
      className="tl-track tl-track--text"
      role="group"
      aria-label={t('timeline.track.text')}
      onPointerDown={lane.onPointerDown}
      onDoubleClick={lane.onDoubleClick}
    >
      {overlays.length === 0 && (
        <span className="tl-hint" aria-hidden="true">
          {t('timeline.hint.text')}
        </span>
      )}
      {overlays.map((o) => {
        const text = o.text.trim().replace(/\s+/g, ' ');
        const l = lanes.get(o.id);
        return (
          <SegBlock
            key={o.id}
            id={o.id}
            kind="overlay"
            lane={l?.lane}
            lanes={l?.lanes}
            t0={o.start}
            t1={o.end}
            selected={o.id === selectedId}
            label={text || t('timeline.emptyText')}
            ariaLabel={t('timeline.textLabel', {
              text: text || t('timeline.emptyText'),
              start: formatTime(o.start),
              end: formatTime(o.end),
            })}
            onPointerDown={onBlockPointerDown}
            onKeyDown={onBlockKeyDown}
          />
        );
      })}
    </div>
  );
});
