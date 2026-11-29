/**
 * Crop mode: while useEditorUI.cropMode is on the engine renders the full, uncropped frame (see
 * geometry.engineProject) and this editor draws a crop rectangle over the screen content: drag to move,
 * 8 handles to resize, rule-of-thirds grid, dimmed outside, aspect presets in a floating toolbar.
 */
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { create } from 'zustand';
import { Check, RotateCcw, X } from 'lucide-react';
import type { Rect, Size } from '../../../../../core/types';
import { useEditor } from '../../../../../state/editorStore';
import { useEditorUI } from '../../../../../app/uiStore';
import { useT } from '../../../../../i18n';
import { Button, Segmented, cx } from '../../../../kit';
import {
  CROP_ASPECTS,
  CROP_HANDLES,
  FULL_CROP,
  detectAspect,
  engineProject,
  fitAspect,
  isFullCrop,
  layoutFor,
  moveCrop,
  normAspect,
  resizeCrop,
  screenSizeOf,
  type CropAspect,
  type CropHandle,
} from '../geometry';
import { usePreview } from '../previewStore';
import './crop.css';

interface CropDraft {
  rect: Rect;
  aspect: CropAspect;
}

const useCropDraft = create<CropDraft>(() => ({ rect: FULL_CROP, aspect: 'free' }));

function sourceSize(): Size {
  const p = useEditor.getState().project;
  return p ? screenSizeOf(p) : { w: 1920, h: 1080 };
}

/** Start a crop session from the project's current crop. */
function initDraft(): void {
  const crop = useEditor.getState().project?.settings.crop ?? null;
  const rect = crop ? { ...crop } : { ...FULL_CROP };
  useCropDraft.setState({ rect, aspect: crop ? detectAspect(rect, sourceSize()) : 'free' });
}

export function applyCrop(): void {
  const { rect } = useCropDraft.getState();
  const crop = isFullCrop(rect) ? null : { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  const cur = useEditor.getState().project?.settings.crop ?? null;
  const same =
    (cur === null && crop === null) ||
    (!!cur && !!crop && Math.abs(cur.x - crop.x) + Math.abs(cur.y - crop.y) + Math.abs(cur.w - crop.w) + Math.abs(cur.h - crop.h) < 1e-6);
  if (!same) useEditor.getState().updateSettings({ crop });
  useEditorUI.getState().setCropMode(false);
}

export function cancelCrop(): void {
  useEditorUI.getState().setCropMode(false);
}

function setAspect(aspect: CropAspect): void {
  const r = normAspect(aspect, sourceSize());
  const { rect } = useCropDraft.getState();
  useCropDraft.setState({ aspect, rect: r === null ? rect : fitAspect(rect, r) });
}

function resetDraft(): void {
  const { aspect } = useCropDraft.getState();
  const r = normAspect(aspect, sourceSize());
  useCropDraft.setState({ rect: r === null ? { ...FULL_CROP } : fitAspect(FULL_CROP, r) });
}

interface Drag {
  pointerId: number;
  sx: number;
  sy: number;
  start: Rect;
  handle: CropHandle | 'move';
}

export function CropEditor() {
  const t = useT();
  const rect = useCropDraft((s) => s.rect);
  const aspect = useCropDraft((s) => s.aspect);
  const canvas = usePreview((s) => s.canvas);
  const css = usePreview((s) => s.css);
  const project = useEditor((s) => s.project);
  const drag = useRef<Drag | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    initDraft();
    // Focus the crop box so arrow keys / Enter work right away.
    boxRef.current?.focus({ preventScroll: true });
  }, []);

  if (!project || canvas.w === 0) return null;
  const k = css.w / canvas.w;
  const engine = usePreview.getState().engine;
  const derived = engineProject(project, true, null);
  const engineLayout = engine?.getLayout();
  const layout =
    engineLayout && engineLayout.output.w === canvas.w && engineLayout.output.h === canvas.h && !derived.settings.crop
      ? engineLayout
      : layoutFor(derived, canvas);
  const content = { x: layout.content.x * k, y: layout.content.y * k, w: layout.content.w * k, h: layout.content.h * k };
  const src = screenSizeOf(project);
  const min: Size = { w: Math.max(32 / src.w, 0.03), h: Math.max(32 / src.h, 0.03) };
  const ratio = normAspect(aspect, src);

  const begin = (e: PointerEvent<HTMLElement>, handle: CropHandle | 'move') => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    boxRef.current?.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, start: { ...useCropDraft.getState().rect }, handle };
  };

  const onMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId || content.w <= 0 || content.h <= 0) return;
    const dx = (e.clientX - d.sx) / content.w;
    const dy = (e.clientY - d.sy) / content.h;
    const next = d.handle === 'move' ? moveCrop(d.start, dx, dy) : resizeCrop(d.start, d.handle, dx, dy, ratio, min);
    useCropDraft.setState({ rect: next });
  };

  const end = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const v = dir[e.key];
    if (!v || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.shiftKey ? 0.05 : 0.005;
    const cur = useCropDraft.getState().rect;
    if (e.altKey) {
      // Alt+arrows resize from the bottom-right corner.
      useCropDraft.setState({ rect: resizeCrop(cur, 'se', v[0] * step, v[1] * step, ratio, min) });
    } else {
      useCropDraft.setState({ rect: moveCrop(cur, v[0] * step, v[1] * step) });
    }
  };

  const boxStyle: CSSProperties = {
    left: rect.x * content.w,
    top: rect.y * content.h,
    width: rect.w * content.w,
    height: rect.h * content.h,
  };
  const pxW = Math.round(rect.w * src.w);
  const pxH = Math.round(rect.h * src.h);

  return (
    <div
      className="ed-crop"
      style={{ left: content.x, top: content.y, width: content.w, height: content.h }}
      data-ed-interactive=""
    >
      <div className="ed-crop__dim" aria-hidden="true">
        <span className="ed-crop__hole" style={boxStyle} />
      </div>
      <div
        ref={boxRef}
        className="ed-crop__box"
        style={boxStyle}
        role="group"
        tabIndex={0}
        aria-label={t('editor.crop.area', { w: pxW, h: pxH })}
        aria-describedby="ed-crop-help"
        onPointerDown={(e) => begin(e, 'move')}
        onPointerMove={onMove}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={onKeyDown}
      >
        <span className="ed-crop__grid ed-crop__grid--v1" aria-hidden="true" />
        <span className="ed-crop__grid ed-crop__grid--v2" aria-hidden="true" />
        <span className="ed-crop__grid ed-crop__grid--h1" aria-hidden="true" />
        <span className="ed-crop__grid ed-crop__grid--h2" aria-hidden="true" />
        {CROP_HANDLES.map((h) => (
          <span
            key={h}
            className={cx('ed-crop__handle', `ed-crop__handle--${h}`, h.length === 2 ? 'is-corner' : 'is-edge')}
            aria-hidden="true"
            onPointerDown={(e) => begin(e, h)}
            onPointerMove={onMove}
            onPointerUp={end}
            onPointerCancel={end}
          />
        ))}
        <span className="ed-crop__size tabular" aria-hidden="true">
          {t('editor.crop.size', { w: pxW, h: pxH })}
        </span>
      </div>
    </div>
  );
}

/** Floating toolbar shown at the top of the stage in crop mode. */
export function CropToolbar() {
  const t = useT();
  const aspect = useCropDraft((s) => s.aspect);
  const rect = useCropDraft((s) => s.rect);
  const full = isFullCrop(rect);
  const options = CROP_ASPECTS.map((a) => ({ value: a, label: a === 'free' ? t('editor.crop.free') : a }));
  return (
    <div className="ed-crop-bar" role="toolbar" aria-label={t('editor.crop.title')} data-ed-interactive="">
      <span className="ed-crop-bar__title">{t('editor.crop.title')}</span>
      <Segmented<CropAspect>
        size="sm"
        options={options}
        value={aspect}
        onChange={setAspect}
        aria-label={t('editor.crop.aspect')}
      />
      <span className="ed-crop-bar__sep" aria-hidden="true" />
      <Button size="sm" variant="ghost" icon={<RotateCcw />} onClick={resetDraft} disabled={full && aspect === 'free'}>
        {t('editor.crop.reset')}
      </Button>
      <Button size="sm" variant="ghost" icon={<X />} onClick={cancelCrop}>
        {t('editor.crop.cancel')}
      </Button>
      <Button size="sm" variant="primary" icon={<Check />} onClick={applyCrop}>
        {t('editor.crop.apply')}
      </Button>
      <p id="ed-crop-help" className="visually-hidden">
        {t('editor.crop.help')}
      </p>
    </div>
  );
}
