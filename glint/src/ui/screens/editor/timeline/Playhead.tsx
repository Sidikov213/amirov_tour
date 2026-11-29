/**
 * Playhead: an accent line across all tracks with a draggable head on the ruler. It follows the
 * store playhead at 60fps by writing a transform (never through React state), keeps itself visible
 * while playing (page-flip auto-scroll) and when moved from elsewhere while paused.
 */
import { memo, useEffect, useRef, type PointerEvent as RPointerEvent } from 'react';
import { formatTime } from '../../../../core/timeline';
import { useEditor } from '../../../../state/editorStore';
import { registerPlayheadMover, startScrub } from './interaction';
import { useView } from './view';

export const Playhead = memo(function Playhead() {
  const view = useView();
  const ref = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let shown = useEditor.getState().playhead;
    const place = (tt: number) => {
      shown = tt;
      const el = ref.current;
      if (!el) return;
      const h = view.hold;
      const x = view.x(tt) + (h && tt >= h.fromTime - 1e-6 ? h.sec * view.pps : 0);
      el.style.transform = `translate3d(${x}px,0,0)`;
      const label = labelRef.current;
      if (label && (view.scrubbing || el.matches(':hover'))) label.textContent = formatTime(tt);
    };
    registerPlayheadMover(place);
    place(shown);

    const offView = view.subscribe((why) => {
      if (why === 'zoom' || why === 'resize' || why === 'hold') place(view.scrubbing ? shown : useEditor.getState().playhead);
    });
    const offStore = useEditor.subscribe((s, prev) => {
      if (s.playhead === prev.playhead && s.playing === prev.playing) return;
      if (view.scrubbing) return; // the pointer drives the playhead while scrubbing
      place(s.playhead);
      if (view.interacting) return;
      if (s.playing) view.reveal(s.playhead, 'page');
      else if (s.playhead !== prev.playhead) view.reveal(s.playhead, 'nearest', true);
    });
    return () => {
      registerPlayheadMover(null);
      offView();
      offStore();
    };
  }, [view]);

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (labelRef.current) labelRef.current.textContent = formatTime(useEditor.getState().playhead);
    ref.current?.classList.add('is-scrubbing');
    startScrub(view, e.nativeEvent, (tt) => {
      if (tt === null) ref.current?.classList.remove('is-scrubbing');
    });
  };

  return (
    <div ref={ref} className="tl-playhead" aria-hidden="true">
      <div
        className="tl-playhead-grip"
        onPointerDown={onPointerDown}
        onPointerEnter={() => {
          if (labelRef.current) labelRef.current.textContent = formatTime(useEditor.getState().playhead);
        }}
        onMouseDown={(e) => e.preventDefault()}
      >
        <svg className="tl-playhead-head" width="13" height="17" viewBox="0 0 13 17" aria-hidden="true">
          <path d="M2.5 0h8A2.5 2.5 0 0 1 13 2.5v7.4a2.5 2.5 0 0 1-.86 1.9l-4.5 3.9a2 2 0 0 1-2.28 0L.86 11.8A2.5 2.5 0 0 1 0 9.9V2.5A2.5 2.5 0 0 1 2.5 0z" />
        </svg>
        <span ref={labelRef} className="tl-playhead-time tabular" />
      </div>
      <div className="tl-playhead-line" />
    </div>
  );
});
