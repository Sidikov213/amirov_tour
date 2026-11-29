/**
 * Editing actions shared by the timeline, the toolbar and the keyboard shortcuts, so that a tool and
 * its advertised shortcut always do the same thing.
 */
import { clamp } from '../../../../core/ids';
import { OVERLAY_FADE, TIME_EPSILON, clipIndexAtOutput, createOverlayAt, createZoomAt, outputToSourceTime } from '../../../../core/timeline';
import type { Clip } from '../../../../core/types';
import { useEditor } from '../../../../state/editorStore';
import { player } from '../../../../app/player';
import { t } from '../../../../i18n';
import { toast } from '../../../kit';
import { startEditingOverlay } from '../shell/previewStore';

/**
 * Add a zoom at output time `tOut` (fitted into free space) and select it. When a zoom already covers
 * that moment (typical right after auto-zoom) it is selected instead so it can be edited. False when
 * nothing was added.
 */
export function addZoomAt(tOut: number): boolean {
  const s = useEditor.getState();
  const p = s.project;
  if (!p || p.kind !== 'video') return false;
  const tSrc = outputToSourceTime(p.clips, clamp(tOut, 0, s.duration));
  if (!Number.isFinite(tSrc)) return false;
  const zoom = createZoomAt(p.zooms, tSrc, p.screen.duration, { focus: { x: 0.5, y: 0.5 } }, p.clips);
  if (!zoom) {
    const covering = p.zooms.find((z) => tSrc + TIME_EPSILON >= z.start && tSrc + TIME_EPSILON < z.end);
    if (covering) {
      s.select({ kind: 'zoom', id: covering.id });
      toast.info(t('timeline.addZoomExisting'), { id: 'tl-zoom-full' });
    } else {
      toast.info(t('timeline.addZoomFull'), { id: 'tl-zoom-full' });
    }
    return false;
  }
  s.mutate((cur) => ({ ...cur, zooms: [...cur.zooms, zoom] }));
  s.select({ kind: 'zoom', id: zoom.id });
  return true;
}

/**
 * Add a text callout at output time `tOut`, select it and start typing into it (the placeholder is
 * selected, so typing replaces it). Used by the T shortcut, the toolbar button and the text lane.
 */
export function addTextAt(tOut: number): void {
  const s = useEditor.getState();
  if (!s.project || s.project.kind !== 'video') return;
  if (s.playing) player.pause();
  const at = clamp(tOut, 0, s.duration);
  const overlay = createOverlayAt(at, s.duration, t('editor.defaultText'));
  s.mutate((p) => ({ ...p, overlays: [...p.overlays, overlay] }));
  s.select({ kind: 'overlay', id: overlay.id });
  // Show the moment the text belongs to, past its fade-in, so it is fully visible once typing is done.
  const visible = overlay.start + OVERLAY_FADE < overlay.end ? Math.max(at, overlay.start + OVERLAY_FADE) : at;
  if (Math.abs(visible - useEditor.getState().playhead) > TIME_EPSILON) player.seek(visible);
  startEditingOverlay(overlay.id, true);
}

/** The clip the clip-level tools act on: the selected clip, else the one under the playhead. */
export function targetClip(clips: Clip[], selectedClipId: string | null, playhead: number): Clip | null {
  if (selectedClipId) {
    const c = clips.find((x) => x.id === selectedClipId);
    if (c) return c;
  }
  const i = clipIndexAtOutput(clips, playhead);
  return i >= 0 ? clips[i] : null;
}
