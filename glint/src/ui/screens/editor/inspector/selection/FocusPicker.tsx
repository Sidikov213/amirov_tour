/** Mini preview of the source frame at a zoom's start with a draggable viewport rectangle (1/scale of the content). */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Crosshair } from 'lucide-react';
import { IconButton } from '../../../../kit';
import { useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import { clampCenter } from '../../../../../core/camera';
import { makeThumbnail } from '../../../../../core/media/media';
import type { Point, Rect } from '../../../../../core/types';
import { makeCache } from '../shared';

const cache = makeCache<string>();

function useFrameThumb(blob: Blob | undefined, mediaId: string, time: number): { url: string | null; failed: boolean } {
  const key = `${mediaId}@${time.toFixed(1)}`;
  const [state, setState] = useState<{ key: string; url: string | null; failed: boolean }>(() => ({ key, url: cache.get(key) ?? null, failed: false }));
  useEffect(() => {
    const hit = cache.get(key);
    if (hit) {
      setState({ key, url: hit, failed: false });
      return;
    }
    if (!blob) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      makeThumbnail(blob, 'video', time, 480)
        .then((url) => {
          cache.set(key, url);
          if (!cancelled) setState({ key, url, failed: false });
        })
        .catch(() => {
          if (!cancelled) setState({ key, url: null, failed: true });
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [blob, key, time]);
  // While a new frame loads keep showing the previous one (no flashing skeleton during start-time edits).
  return { url: state.url, failed: state.failed && state.key === key };
}

interface Props {
  zoomId: string;
  scale: number;
  focus: Point;
  /** Source time of the zoom start (the frame shown). */
  time: number;
}

export function FocusPicker({ zoomId, scale, focus, time }: Props) {
  const t = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const screen = useEditor((s) => s.project?.screen);
  const crop = useEditor((s) => s.project?.settings.crop ?? null);
  const blob = useEditor((s) => s.media?.screen);
  const { url, failed } = useFrameThumb(blob, screen?.id ?? '', time);
  const [active, setActive] = useState(false);

  const c = useMemo(() => clampCenter(focus, scale), [focus, scale]);
  const size = 1 / Math.max(1, scale);

  const rect: Rect = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const aspect = screen ? (rect.w * screen.width) / Math.max(1e-6, rect.h * screen.height) : 16 / 9;
  const bgStyle = url
    ? {
        backgroundImage: `url(${url})`,
        backgroundSize: `${100 / rect.w}% ${100 / rect.h}%`,
        backgroundPosition: `${rect.w >= 1 ? 0 : (rect.x / (1 - rect.w)) * 100}% ${rect.h >= 1 ? 0 : (rect.y / (1 - rect.h)) * 100}%`,
      }
    : undefined;

  const setFocus = (p: Point) => useEditor.getState().updateZoom(zoomId, { focus: clampCenter(p, scale) });

  const fromEvent = (e: PointerEvent) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return;
    setFocus({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
  };

  const onKey = (e: KeyboardEvent) => {
    const step = (e.shiftKey ? 0.1 : 0.02) / 1;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    e.stopPropagation();
    setFocus({ x: c.x + dx, y: c.y + dy });
  };

  return (
    <div className="insp-focus">
      <div
        ref={boxRef}
        className={`insp-focus__frame${active ? ' is-active' : ''}`}
        style={{ aspectRatio: String(aspect), ...bgStyle }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          dragging.current = true;
          setActive(true);
          e.currentTarget.setPointerCapture(e.pointerId);
          fromEvent(e);
        }}
        onPointerMove={(e) => dragging.current && fromEvent(e)}
        onPointerUp={(e) => {
          dragging.current = false;
          setActive(false);
          e.currentTarget.releasePointerCapture?.(e.pointerId);
        }}
        onPointerCancel={() => {
          dragging.current = false;
          setActive(false);
        }}
      >
        {!url && !failed && <div className="skeleton insp-focus__skeleton" aria-hidden="true" />}
        {failed && <div className="insp-focus__fail">{t('inspector.zoom.noPreview')}</div>}
        <div
          className="insp-focus__rect"
          tabIndex={0}
          role="group"
          aria-label={t('inspector.zoom.focusArea', { x: Math.round(c.x * 100), y: Math.round(c.y * 100) })}
          onKeyDown={onKey}
          style={{ left: `${(c.x - size / 2) * 100}%`, top: `${(c.y - size / 2) * 100}%`, width: `${size * 100}%`, height: `${size * 100}%` }}
        >
          <span className="insp-focus__cross" aria-hidden="true" />
        </div>
      </div>
      <div className="insp-focus__bar">
        <span className="insp-hint">{t('inspector.zoom.focusHint')}</span>
        <IconButton size="sm" icon={<Crosshair size={14} />} label={t('inspector.zoom.centerFocus')} onClick={() => setFocus({ x: 0.5, y: 0.5 })} />
      </div>
    </div>
  );
}
