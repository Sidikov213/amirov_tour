/**
 * OWNER: agent "timeline-ui" (Phase 2). Reads/writes everything through useEditor().
 *
 * Bottom panel of the editor: toolbar, ruler, video / zoom / text tracks and the playhead.
 * Scrolling and zooming never re-render React (see view.ts); blocks re-render only when the
 * project data they show changes.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Film, Type, ZoomIn } from 'lucide-react';
import { useEditor } from '../../../../state/editorStore';
import { useT } from '../../../../i18n';
import { Tooltip } from '../../../kit';
import { Playhead } from './Playhead';
import { Ruler } from './Ruler';
import { TextTrack, ZoomTrack } from './SegmentTracks';
import { TimelineToolbar } from './Toolbar';
import { VideoTrack, type TrimInfo } from './VideoTrack';
import { TimelineView, ViewContext } from './view';
import './timeline.css';

export function Timeline() {
  const t = useT();
  const projectId = useEditor((s) => s.project?.id ?? null);
  const kind = useEditor((s) => s.project?.kind ?? null);
  const status = useEditor((s) => s.status);
  const duration = useEditor((s) => s.duration);

  if (status === 'loading') {
    return (
      <section className="tl tl--loading" aria-label={t('timeline.label')} aria-busy="true">
        <div className="tl-toolbar tl-toolbar--skeleton">
          <span className="skeleton tl-sk tl-sk--btn" />
          <span className="skeleton tl-sk tl-sk--btn" />
          <span className="skeleton tl-sk tl-sk--btn" />
        </div>
        <div className="tl-sk-tracks">
          <span className="skeleton tl-sk tl-sk--ruler" />
          <span className="skeleton tl-sk tl-sk--video" />
          <span className="skeleton tl-sk tl-sk--lane" />
          <span className="skeleton tl-sk tl-sk--lane" />
        </div>
        <span className="visually-hidden">{t('timeline.loading')}</span>
      </section>
    );
  }
  if (status !== 'ready' || !projectId || kind !== 'video') return null;
  return <TimelineBody key={projectId} projectId={projectId} duration={duration} />;
}

function TimelineBody({ projectId, duration }: { projectId: string; duration: number }) {
  const t = useT();
  const [view] = useState(() => new TimelineView());
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const snapRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const [trim, setTrim] = useState<TrimInfo | null>(null);

  // Register DOM + mirror the store zoom level before the first paint.
  useLayoutEffect(() => {
    view.scroller = scrollerRef.current;
    view.content = contentRef.current;
    view.snapEl = snapRef.current;
    view.readoutEl = readoutRef.current;
    view.pps = useEditor.getState().pxPerSecond;
    view.duration = useEditor.getState().duration;
    view.viewportWidth = scrollerRef.current?.clientWidth ?? 0;
    view.writeLayout();
    return () => {
      view.scroller = null;
      view.content = null;
      view.snapEl = null;
      view.readoutEl = null;
    };
  }, [view]);

  useLayoutEffect(() => {
    view.setDuration(duration);
  }, [view, duration]);

  // Zoom level: the store is the source of truth (the shell's +/- keys write it too).
  useEffect(() => {
    return useEditor.subscribe((s, prev) => {
      if (s.pxPerSecond === prev.pxPerSecond) return;
      const c = view.clampPps(s.pxPerSecond);
      if (Math.abs(c - s.pxPerSecond) > 1e-6) {
        queueMicrotask(() => useEditor.getState().setPxPerSecond(c));
        return;
      }
      view.applyPps(s.pxPerSecond);
    });
  }, [view]);

  // Viewport size, scroll, wheel (scroll / zoom around the cursor), first fit.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let fitted = false;
    const ro = new ResizeObserver(() => {
      view.setViewportWidth(el.clientWidth);
      if (!fitted && el.clientWidth > 0 && view.duration > 0) {
        fitted = true;
        view.fit();
      } else if (view.pps < view.minPps() - 1e-6 || view.pps > view.clampPps(view.pps) + 1e-6) {
        view.requestZoom(view.pps);
      }
    });
    ro.observe(el);
    const onScroll = () => {
      view.scrollLeft = el.scrollLeft;
      view.notify('scroll');
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        // Mouse wheels send big discrete steps; trackpad pinches send small continuous deltas.
        const factor = Math.abs(dy) >= 40 ? (dy > 0 ? 1 / 1.2 : 1.2) : Math.exp(-dy * 0.012);
        view.zoomBy(factor, e.clientX);
        return;
      }
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * view.viewportWidth : e.deltaY;
        view.setScroll(el.scrollLeft + dy);
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
    };
  }, [view, projectId]);

  return (
    <ViewContext.Provider value={view}>
      <section className="tl" aria-label={t('timeline.label')}>
        <TimelineToolbar />
        <div className="tl-body">
          <div className="tl-gutter" aria-hidden="true">
            <span className="tl-gutter-cell tl-gutter-cell--ruler" />
            <Tooltip content={t('timeline.track.video')} side="right">
              <span className="tl-gutter-cell tl-gutter-cell--video">
                <Film />
              </span>
            </Tooltip>
            <Tooltip content={t('timeline.track.zoom')} side="right">
              <span className="tl-gutter-cell tl-gutter-cell--lane tl-gutter-cell--zoom">
                <ZoomIn />
              </span>
            </Tooltip>
            <Tooltip content={t('timeline.track.text')} side="right">
              <span className="tl-gutter-cell tl-gutter-cell--lane tl-gutter-cell--text">
                <Type />
              </span>
            </Tooltip>
          </div>
          <div ref={scrollerRef} className="tl-scroller">
            <div ref={contentRef} className="tl-content" style={{ '--tl-dur': duration } as CSSProperties}>
              <Ruler duration={duration} />
              <div className="tl-tracks">
                <VideoTrack trim={trim} onTrim={setTrim} />
                <ZoomTrack trim={trim} />
                <TextTrack />
              </div>
              <div ref={snapRef} className="tl-snapline" hidden aria-hidden="true" />
              <div ref={readoutRef} className="tl-readout tabular" hidden aria-hidden="true" />
              <Playhead />
            </div>
          </div>
        </div>
        <AutoZoomAnnouncer />
      </section>
    </ViewContext.Provider>
  );
}

/** Polite status for assistive tech: auto-zoom start, progress in quarters, completion. */
function AutoZoomAnnouncer() {
  const t = useT();
  const status = useEditor((s) => s.autoZoom.status);
  const quarter = useEditor((s) => Math.floor(s.autoZoom.progress * 4) * 25);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (status === 'running') setSeen(true);
  }, [status]);
  let msg = '';
  if (status === 'running') msg = quarter > 0 ? t('timeline.findingPct', { pct: quarter }) : t('timeline.finding');
  else if (seen && status === 'done') msg = t('timeline.autoZoomDone');
  else if (seen && status === 'error') msg = t('timeline.autoZoomFailed');
  return (
    <div className="visually-hidden" role="status" aria-live="polite">
      {msg}
    </div>
  );
}
