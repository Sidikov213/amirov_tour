/**
 * Interactive HTML overlays drawn over the preview canvas: the draggable webcam bubble and the text
 * callouts (hover outline, drag to move, double-click to edit inline). Coordinates come from the same
 * layout math the compositor uses, converted from canvas device pixels to CSS pixels.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Point, Rect, Size, TextOverlay, WebcamCorner } from '../../../../../core/types';
import { webcamRectInto } from '../../../../../core/render/layout';
import { bubbleRadius } from '../../../../../core/render/webcam';
import { useEditor } from '../../../../../state/editorStore';
import { useEditorUI } from '../../../../../app/uiStore';
import { useT } from '../../../../../i18n';
import { cx } from '../../../../kit';
import { CORNERS, OVERLAY_METRICS, cornerCenter, overlayBox, overlayPositionBounds, visibleOverlayIds, type OverlayBox } from '../geometry';
import { startEditingOverlay, stopEditingOverlay, usePreview } from '../previewStore';
import './overlays.css';

const DRAG_THRESHOLD = 3; // CSS px before a press becomes a drag
const SNAP_DISTANCE = 0.08; // × output diagonal
/** Each drag gesture is its own undo step (moves within one gesture coalesce). */
let gestureSeq = 0;

export function OverlayLayer() {
  return (
    <div className="ed-overlays">
      <TextHandles />
      <WebcamHandle />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Webcam bubble
// ---------------------------------------------------------------------------

interface WebcamDrag {
  pointerId: number;
  key: string;
  sx: number;
  sy: number;
  start: Point;
  D: number;
  moved: boolean;
}

function WebcamHandle() {
  const t = useT();
  const settings = useEditor((s) => s.project?.settings ?? null);
  const hasWebcam = useEditor((s) => !!s.project?.webcam && s.project.kind === 'video');
  const canvas = usePreview((s) => s.canvas);
  const css = usePreview((s) => s.css);
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<WebcamDrag | null>(null);
  const rectRef = useRef<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const [dragging, setDragging] = useState(false);
  const [snap, setSnap] = useState<WebcamCorner | null>(null);
  const k = canvas.w > 0 ? css.w / canvas.w : 1;

  const computeRect = useCallback((): Rect | null => {
    if (!settings || !hasWebcam) return null;
    const camera = usePreview.getState().engine?.getCamera() ?? null;
    return webcamRectInto(settings, canvas, camera, true, rectRef.current);
  }, [settings, hasWebcam, canvas]);

  const place = useCallback(() => {
    const el = ref.current;
    const r = computeRect();
    if (!el || !r) return;
    el.style.transform = `translate(${r.x * k}px, ${r.y * k}px)`;
    el.style.width = `${r.w * k}px`;
    el.style.height = `${r.h * k}px`;
  }, [computeRect, k]);

  useLayoutEffect(place);

  // The bubble shrinks while zoomed in: follow the camera as the playhead moves.
  const shrink = !!settings?.webcam.shrinkOnZoom;
  useEffect(() => {
    if (!shrink) return;
    return useEditor.subscribe((s, prev) => {
      if (s.playhead !== prev.playhead) place();
    });
  }, [shrink, place]);

  if (!settings || !hasWebcam || !settings.webcam.enabled || canvas.w === 0) return null;

  const shape = settings.webcam.shape;
  const radiusPct = shape === 'circle' ? '50%' : `${(bubbleRadius(shape, 100)).toFixed(2)}%`;

  const nearestCorner = (center: Point, D: number): WebcamCorner | null => {
    const diag = Math.hypot(canvas.w, canvas.h);
    let best: WebcamCorner | null = null;
    let bestDist = SNAP_DISTANCE * diag;
    for (const c of CORNERS) {
      const cc = cornerCenter(settings, canvas, D, c);
      const d = Math.hypot((cc.x - center.x) * canvas.w, (cc.y - center.y) * canvas.h);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best;
  };

  const setCenter = (center: Point, key = `webcam-drag:${++gestureSeq}`) => {
    useEditor.getState().updateSettings({ webcam: { customPosition: center } }, { coalesceKey: key });
  };

  const clampCenter = (p: Point, D: number): Point => {
    const hx = D / 2 / canvas.w;
    const hy = D / 2 / canvas.h;
    return { x: Math.min(Math.max(p.x, hx), 1 - hx), y: Math.min(Math.max(p.y, hy), 1 - hy) };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const r = computeRect();
    if (!r) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
    // Pressing the bubble (click or drag) makes the webcam the thing being edited.
    useEditor.getState().select(null);
    useEditorUI.getState().setInspectorTab('webcam');
    drag.current = {
      pointerId: e.pointerId,
      key: `webcam-drag:${++gestureSeq}`,
      sx: e.clientX,
      sy: e.clientY,
      start: { x: (r.x + r.w / 2) / canvas.w, y: (r.y + r.h / 2) / canvas.h },
      D: r.w,
      moved: false,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const mx = e.clientX - d.sx;
    const my = e.clientY - d.sy;
    if (!d.moved) {
      if (Math.hypot(mx, my) < DRAG_THRESHOLD) return;
      d.moved = true;
      setDragging(true);
    }
    const center = clampCenter({ x: d.start.x + mx / css.w, y: d.start.y + my / css.h }, d.D);
    setCenter(center, d.key);
    setSnap(nearestCorner(center, d.D));
  };

  const finish = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (d.moved) {
      const center = clampCenter(
        { x: d.start.x + (e.clientX - d.sx) / css.w, y: d.start.y + (e.clientY - d.sy) / css.h },
        d.D,
      );
      const corner = nearestCorner(center, d.D);
      if (corner && !cancelled) {
        useEditor.getState().updateSettings({ webcam: { corner, customPosition: null } }, { coalesceKey: d.key });
      }
    }
    setDragging(false);
    setSnap(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const dir: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const v = dir[e.key];
    if (!v || e.metaKey || e.ctrlKey || e.altKey) return;
    const r = computeRect();
    if (!r) return;
    e.preventDefault();
    const c = { x: (r.x + r.w / 2) / canvas.w + v[0] * step, y: (r.y + r.h / 2) / canvas.h + v[1] * step };
    setCenter(clampCenter(c, r.w), 'webcam-nudge');
  };

  const D = rectRef.current.w || computeRect()?.w || 0;
  return (
    <>
      {dragging &&
        CORNERS.map((c) => {
          const cc = cornerCenter(settings, canvas, D, c);
          const style: CSSProperties = {
            width: D * k,
            height: D * k,
            left: (cc.x * canvas.w - D / 2) * k,
            top: (cc.y * canvas.h - D / 2) * k,
            borderRadius: radiusPct,
          };
          return <span key={c} className={cx('ed-webcam-snap', snap === c && 'is-active')} style={style} aria-hidden="true" />;
        })}
      <div
        ref={ref}
        className={cx('ed-webcam', dragging && 'is-dragging')}
        style={{ borderRadius: radiusPct }}
        data-ed-interactive=""
        role="button"
        tabIndex={0}
        aria-label={t('editor.webcam.label')}
        aria-roledescription={t('editor.webcam.roleDescription')}
        title={dragging ? undefined : t('editor.webcam.hint')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
        onKeyDown={onKeyDown}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Text overlays
// ---------------------------------------------------------------------------

function TextHandles() {
  const visibleKey = useEditor((s) =>
    s.project ? visibleOverlayIds(s.project, s.playhead, s.selection?.kind === 'overlay' ? s.selection.id : null) : '',
  );
  const overlays = useEditor((s) => s.project?.overlays ?? null);
  const selection = useEditor((s) => s.selection);
  const editing = usePreview((s) => s.editingOverlay);
  const canvas = usePreview((s) => s.canvas);
  const css = usePreview((s) => s.css);
  const k = canvas.w > 0 ? css.w / canvas.w : 1;

  const list = useMemo(() => {
    if (!overlays) return [];
    const ids = new Set(visibleKey.split('|').filter(Boolean));
    if (editing) ids.add(editing);
    return overlays.filter((o) => ids.has(o.id) && (o.text.trim() || o.id === editing));
  }, [overlays, visibleKey, editing]);

  // Editing target vanished (deleted / undone) → leave edit mode.
  useEffect(() => {
    if (editing && overlays && !overlays.some((o) => o.id === editing)) stopEditingOverlay();
  }, [editing, overlays]);

  if (canvas.w === 0) return null;
  return (
    <>
      {list.map((o) =>
        o.id === editing ? (
          <InlineTextEditor key={o.id} overlay={o} box={overlayBox(o, canvas)} k={k} canvas={canvas} />
        ) : (
          <TextHandle
            key={o.id}
            overlay={o}
            box={overlayBox(o, canvas)}
            k={k}
            canvas={canvas}
            css={css}
            selected={selection?.kind === 'overlay' && selection.id === o.id}
          />
        ),
      )}
    </>
  );
}

interface TextDrag {
  pointerId: number;
  key: string;
  sx: number;
  sy: number;
  start: Point;
  moved: boolean;
}

function TextHandle({
  overlay,
  box,
  k,
  canvas,
  css,
  selected,
}: {
  overlay: TextOverlay;
  box: OverlayBox;
  k: number;
  canvas: Size;
  css: Size;
  selected: boolean;
}) {
  const t = useT();
  const drag = useRef<TextDrag | null>(null);
  const [dragging, setDragging] = useState(false);
  const pad = 6; // CSS px of extra hit area around tight (box-less) styles
  const extra = OVERLAY_METRICS[overlay.style]?.box ? 2 : pad;

  const style: CSSProperties = {
    left: box.x * k - extra,
    top: box.y * k - extra,
    width: box.w * k + 2 * extra,
    height: box.h * k + 2 * extra,
    borderRadius: box.radius > 0 ? box.radius * k + extra : 'var(--radius-xs)',
  };

  const move = (to: Point, key: string) => {
    const b = overlayPositionBounds(overlay, canvas);
    const position = { x: Math.min(Math.max(to.x, b.minX), b.maxX), y: Math.min(Math.max(to.y, b.minY), b.maxY) };
    useEditor.getState().updateOverlay(overlay.id, { position }, { coalesceKey: key });
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    useEditor.getState().select({ kind: 'overlay', id: overlay.id });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointerId: e.pointerId,
      key: `overlay-move:${overlay.id}:${++gestureSeq}`,
      sx: e.clientX,
      sy: e.clientY,
      // Start from where the box is drawn (the renderer clamps positions near the edges).
      start: { x: box.cx / canvas.w, y: box.cy / canvas.h },
      moved: false,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const mx = e.clientX - d.sx;
    const my = e.clientY - d.sy;
    if (!d.moved) {
      if (Math.hypot(mx, my) < DRAG_THRESHOLD) return;
      d.moved = true;
      setDragging(true);
    }
    move({ x: d.start.x + mx / css.w, y: d.start.y + my / css.h }, d.key);
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setDragging(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEditingOverlay(overlay.id, true);
      return;
    }
    const dir: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const v = dir[e.key];
    if (!v || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    const step = e.shiftKey ? 0.05 : 0.01;
    move({ x: box.cx / canvas.w + v[0] * step, y: box.cy / canvas.h + v[1] * step }, `overlay-nudge:${overlay.id}`);
  };

  return (
    <div
      className={cx('ed-text', selected && 'is-selected', dragging && 'is-dragging')}
      style={style}
      data-ed-interactive=""
      role="button"
      tabIndex={0}
      aria-label={t('editor.text.label', { text: overlay.text })}
      aria-pressed={selected}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onDoubleClick={(e) => {
        e.preventDefault();
        startEditingOverlay(overlay.id, true);
      }}
      onFocus={() => {
        if (!drag.current) useEditor.getState().select({ kind: 'overlay', id: overlay.id });
      }}
      onKeyDown={onKeyDown}
    >
      {selected && !dragging && (
        <span className={cx('ed-text__hint', box.y * k < 34 && 'is-below')} aria-hidden="true">
          {t('editor.text.hint')}
        </span>
      )}
    </div>
  );
}

function InlineTextEditor({ overlay, box, k, canvas }: { overlay: TextOverlay; box: OverlayBox; k: number; canvas: Size }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const spec = OVERLAY_METRICS[overlay.style] ?? OVERLAY_METRICS.pill;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = overlay.text;
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    if (!usePreview.getState().editingSelectAll) range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    // Only on mount: later store updates must not reset the caret.
  }, []);

  const commit = () => {
    if (done.current) return;
    done.current = true;
    const el = ref.current;
    const text = (el?.innerText ?? '').replace(/ /g, ' ').replace(/\n+$/, '');
    if (text.trim() && text !== overlay.text) {
      useEditor.getState().updateOverlay(overlay.id, { text }, { coalesceKey: `overlay-text:${overlay.id}` });
    }
    stopEditingOverlay();
  };

  const px = box.px * k;
  // The wrapper is centred on the text and sized by the editor, so the hint follows it as it grows.
  const wrapStyle: CSSProperties = {
    left: box.cx * k,
    top: box.cy * k,
    maxWidth: canvas.w * 0.8 * k,
  };
  const style: CSSProperties = {
    fontWeight: spec.weight,
    fontSize: px,
    lineHeight: spec.line,
    letterSpacing: `${spec.tracking}em`,
    color: overlay.color,
    background: spec.box ? overlay.background : 'transparent',
    padding: `${spec.padY * px}px ${spec.padX * px}px`,
    borderRadius: box.radius * k,
    textShadow: overlay.style === 'title' ? '0 0.05em 0.3em rgba(0,0,0,0.3)' : undefined,
  };

  return (
    <div className="ed-text-editor-wrap" style={wrapStyle}>
      <div
        ref={ref}
        className="ed-text-editor"
        style={style}
        data-ed-interactive=""
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={t('editor.text.editLabel')}
        spellCheck={false}
        onBlur={commit}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          // Esc finishes too (as in Figma or Keynote): dropping what was typed would silently leave
          // the placeholder in the video.
          if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
            e.preventDefault();
            commit();
          }
        }}
        onPaste={(e) => {
          // Plain text only (browsers without plaintext-only contentEditable).
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          document.execCommand('insertText', false, text);
        }}
      />
      <span className={cx('ed-text-editor__hint', box.y * k < 40 && 'is-below')} aria-hidden="true">
        {t('editor.text.finishHint')}
      </span>
    </div>
  );
}
