/**
 * Playhead: a thin REC-red line across all tracks with a small square, draggable head on the ruler
 * and a mono timecode beside it. It follows the store playhead at 60fps by writing a transform (never
 * through React state; the timecode text only when it changes), keeps itself visible while playing
 * (page-flip auto-scroll) and when moved from elsewhere while paused.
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
    let text = '';
    const place = (tt: number) => {
      shown = tt;
      const el = ref.current;
      if (!el) return;
      const h = view.hold;
      const x = view.x(tt) + (h && tt >= h.fromTime - 1e-6 ? h.sec * view.pps : 0);
      el.style.transform = `translate3d(${x}px,0,0)`;
      const label = labelRef.current;
      const next = formatTime(tt);
      if (label && next !== text) {
        text = next;
        label.textContent = next;
      }
    };
    registerPlayheadMover(place);
    place(shown);

    const offView = view.subscribe((why) => {
      if (why === 'zoom' || why === 'resize' || why === 'hold') place(shown);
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
        onMouseDown={(e) => e.preventDefault()}
      >
        <svg className="tl-playhead-head" width="9" height="9" viewBox="0 0 9 9" aria-hidden="true">
          <rect width="9" height="9" rx="1" />
        </svg>
        <span ref={labelRef} className="tl-playhead-time tabular" />
      </div>
      <div className="tl-playhead-line" />
    </div>
  );
});
