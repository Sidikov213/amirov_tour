/**
 * Time ruler: adaptive ticks drawn on a windowed canvas, click/drag to scrub, hover "skim" line,
 * and keyboard control of the playhead (it is the timeline's slider for assistive tech).
 */
import { memo, useCallback, useEffect, useRef, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { formatTime } from '../../../../core/timeline';
import { clamp } from '../../../../core/ids';
import { player } from '../../../../app/player';
import { useEditor } from '../../../../state/editorStore';
import { useT } from '../../../../i18n';
import { readColors, useWindowedCanvas, type CanvasWindow } from './canvasLayer';
import { drawRuler, maskedLabels, type RulerDrawInfo, type RulerMask } from './draw';
import { startScrub } from './interaction';
import { RULER_H, useView } from './view';

const FRAME = 1 / 30;

/** The playhead's timecode tag (timeline.css .tl-playhead-time): 11 px mono, 4 px padding, 3 px outline. */
function tagMask(px: number, text: string): RulerMask {
  const left = px + 5;
  return { x0: left - 4, x1: left + text.length * 6.6 + 8 + 4 };
}

export const Ruler = memo(function Ruler({ duration }: { duration: number }) {
  const t = useT();
  const view = useView();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  const hoverLabelRef = useRef<HTMLSpanElement>(null);

  // Tick labels under the playhead's tag are skipped (they would peek out around it).
  const maskRef = useRef<RulerMask | null>(null);
  const infoRef = useRef<RulerDrawInfo>({ major: 0, labelW: 0 });
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, win: CanvasWindow) => {
      const c = readColors(rootRef.current);
      infoRef.current = drawRuler(
        ctx,
        win,
        view.pps,
        duration,
        {
          text: c.text3,
          tick: c.tick,
          tickMajor: c.tickMajor,
          font: c.mono,
        },
        maskRef.current,
      );
    },
    [view, duration],
  );
  const { renderNow } = useWindowedCanvas(view, canvasRef, RULER_H, draw);
  useEffect(() => {
    renderNow();
  }, [draw, renderNow]);

  // Redraw only when the set of hidden labels changes (not on every playhead frame).
  useEffect(() => {
    let key = '';
    const update = (redraw: boolean) => {
      const s = useEditor.getState();
      const h = view.hold;
      const px = view.x(s.playhead) + (h && s.playhead >= h.fromTime - 1e-6 ? h.sec * view.pps : 0);
      maskRef.current = tagMask(px, formatTime(s.playhead));
      const next = maskedLabels(infoRef.current, view.pps, maskRef.current);
      if (next !== key || redraw) {
        key = next;
        renderNow();
      }
    };
    update(true);
    const offStore = useEditor.subscribe((s, prev) => {
      if (s.playhead !== prev.playhead) update(false);
    });
    const offView = view.subscribe((why) => {
      if (why === 'zoom' || why === 'hold') update(false);
    });
    return () => {
      offStore();
      offView();
    };
  }, [view, renderNow]);

  // aria-valuenow follows the playhead without re-rendering.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const write = (p: number, d: number) => {
      el.setAttribute('aria-valuenow', p.toFixed(2));
      el.setAttribute('aria-valuemax', d.toFixed(2));
      el.setAttribute('aria-valuetext', `${formatTime(p)} / ${formatTime(d)}`);
    };
    const s = useEditor.getState();
    write(s.playhead, s.duration);
    let last = 0;
    return useEditor.subscribe((st, prev) => {
      if (st.playhead === prev.playhead && st.duration === prev.duration) return;
      const now = performance.now();
      // Screen readers do not need 60 updates per second.
      if (st.playing && now - last < 250) return;
      last = now;
      write(st.playhead, st.duration);
    });
  }, []);

  const hideHover = () => {
    if (hoverRef.current) hoverRef.current.hidden = true;
  };

  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    const el = hoverRef.current;
    if (!el || view.scrubbing) return;
    const tt = view.timeAtClientX(e.clientX);
    if (tt < 0 || tt > duration) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.style.transform = `translate3d(${view.x(tt)}px,0,0)`;
    if (hoverLabelRef.current) hoverLabelRef.current.textContent = formatTime(tt);
  };

  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    hideHover();
    startScrub(view, e.nativeEvent);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const s = useEditor.getState();
    const cur = player.currentTime();
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowLeft':
        next = cur - (e.shiftKey ? 1 : FRAME);
        break;
      case 'ArrowRight':
        next = cur + (e.shiftKey ? 1 : FRAME);
        break;
      case 'PageUp':
        next = cur - 5;
        break;
      case 'PageDown':
        next = cur + 5;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = s.duration;
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    player.seek(clamp(next, 0, s.duration));
  };

  return (
    <div
      ref={rootRef}
      className="tl-ruler"
      role="slider"
      tabIndex={0}
      aria-label={t('timeline.playhead')}
      aria-valuemin={0}
      aria-orientation="horizontal"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerLeave={hideHover}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
    >
      <canvas ref={canvasRef} className="tl-canvas" aria-hidden="true" />
      <div ref={hoverRef} className="tl-skim" hidden aria-hidden="true">
        <span ref={hoverLabelRef} className="tl-skim-label tabular" />
      </div>
    </div>
  );
});
