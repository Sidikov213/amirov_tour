/** Timeline editing actions that need more than a single store call. */
import { clamp } from '../../../../core/ids';
import { clipIndexAtOutput, createOverlayAt, createZoomAt, outputToSourceTime } from '../../../../core/timeline';
import type { Clip } from '../../../../core/types';
import { useEditor } from '../../../../state/editorStore';
import { t } from '../../../../i18n';
import { toast } from '../../../kit';

/** Add a zoom at output time `tOut` (fitted into free space) and select it. False when there is no room. */
export function addZoomAt(tOut: number): boolean {
  const s = useEditor.getState();
  const p = s.project;
  if (!p || p.kind !== 'video') return false;
  const tSrc = outputToSourceTime(p.clips, clamp(tOut, 0, s.duration));
  const zoom = Number.isFinite(tSrc) ? createZoomAt(p.zooms, tSrc, p.screen.duration, { focus: { x: 0.5, y: 0.5 } }) : null;
  if (!zoom) {
    toast.info(t('timeline.addZoomFull'), { id: 'tl-zoom-full' });
    return false;
  }
  s.mutate((cur) => ({ ...cur, zooms: [...cur.zooms, zoom] }));
  s.select({ kind: 'zoom', id: zoom.id });
  return true;
}

/** Add a text overlay at output time `tOut` (translated default text) and select it. */
export function addTextAt(tOut: number): void {
  const s = useEditor.getState();
  if (!s.project) return;
  const overlay = createOverlayAt(clamp(tOut, 0, s.duration), s.duration, t('timeline.defaultText'));
  s.mutate((p) => ({ ...p, overlays: [...p.overlays, overlay] }));
  s.select({ kind: 'overlay', id: overlay.id });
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
