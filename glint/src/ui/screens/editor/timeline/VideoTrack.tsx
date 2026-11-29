/**
 * Video track: one block per clip at its output position. Filmstrip + waveform are painted on a
 * windowed canvas under lightweight DOM blocks (outline, badges, trim handles, focus).
 *
 * Trimming is live (trimClip with a coalesced undo step). While a trim SHRINKS a clip, everything
 * after the edge is visually held in place and the removed frames show as a hatched ghost; on
 * release the gap closes with a short animation (the store already holds the rippled result).
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import { VolumeX } from 'lucide-react';
import { clamp } from '../../../../core/ids';
import { clampSpeed, clipOutputDuration, clipOutputStarts, formatTime } from '../../../../core/timeline';
import type { Clip } from '../../../../core/types';
import { player } from '../../../../app/player';
import { useEditor } from '../../../../state/editorStore';
import { useT } from '../../../../i18n';
import { cx } from '../../../kit';
import { readColors, useWindowedCanvas, type CanvasWindow } from './canvasLayer';
import { drawVideoTrack } from './draw';
import { formatDuration, formatSpeed } from './format';
import { showPlayheadAt, snapTargets, snapTimes, startDrag, startScrub } from './interaction';
import { subscribeFilmstrip, subscribeWaveform, type Filmstrip, type Waveform } from './mediaCache';
import { VIDEO_H, useView, type TimelineView } from './view';

const EMPTY: Clip[] = [];
const WAVE_H = 15;

export interface TrimInfo {
  fromClip: number;
}

type Part = 'body' | 'start' | 'end';

let tweenToken = 0;

/** Animate the held gap closed, then clear the hold. */
function releaseHold(view: TimelineView, done: () => void): void {
  const h = view.hold;
  const token = ++tweenToken;
  if (!h || h.sec <= 1e-4) {
    view.setHold(null);
    done();
    return;
  }
  const from = h.sec;
  const t0 = performance.now();
  const D = 200;
  const step = (now: number) => {
    if (token !== tweenToken) return;
    const k = Math.min(1, (now - t0) / D);
    const e = 1 - Math.pow(1 - k, 3);
    if (k < 1) {
      view.setHold({ ...h, sec: from * (1 - e) });
      requestAnimationFrame(step);
    } else {
      view.setHold(null);
      done();
    }
  };
  requestAnimationFrame(step);
}

interface ClipBlockProps {
  clip: Clip;
  index: number;
  start: number;
  selected: boolean;
  held: boolean;
  dimAudio: boolean;
  onPointerDown(id: string, part: Part, e: RPointerEvent<HTMLDivElement>): void;
  onKeyDown(id: string, e: KeyboardEvent<HTMLDivElement>): void;
}

const ClipBlock = memo(function ClipBlock({ clip, index, start, selected, held, dimAudio, onPointerDown, onKeyDown }: ClipBlockProps) {
  const t = useT();
  const dur = clipOutputDuration(clip);
  const speed = clampSpeed(clip.speed);
  const parts = [t('timeline.clipLabel', { n: index + 1, start: formatTime(start), end: formatTime(start + dur) })];
  if (speed !== 1) parts.push(t('timeline.clipSpeed', { speed: formatSpeed(speed) }));
  if (clip.muted) parts.push(t('timeline.clipMuted'));
  return (
    <div
      className={cx('tl-block', 'tl-clip', selected && 'is-selected', held && 'is-held', dimAudio && 'is-quiet')}
      style={{ '--t0': start, '--t1': start + dur } as CSSProperties}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={parts.join(', ')}
      aria-description={t('timeline.clipKeys')}
      onPointerDown={(e) => {
        const part = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part as Part | undefined;
        onPointerDown(clip.id, part ?? 'body', e);
      }}
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => onKeyDown(clip.id, e)}
    >
      <span className="tl-handle tl-handle--start" data-part="start" title={t('timeline.trimStart')} />
      {(speed !== 1 || clip.muted) && (
        <span className="tl-clip-badges">
          {speed !== 1 && <span className="tl-badge tabular">{formatSpeed(speed)}</span>}
          {clip.muted && (
            <span className="tl-badge tl-badge--icon">
              <VolumeX aria-hidden="true" />
            </span>
          )}
        </span>
      )}
      <span className="tl-handle tl-handle--end" data-part="end" title={t('timeline.trimEnd')} />
    </div>
  );
});

export const VideoTrack = memo(function VideoTrack({
  trim,
  onTrim,
}: {
  trim: TrimInfo | null;
  onTrim: (info: TrimInfo | null) => void;
}) {
  const t = useT();
  const view = useView();
  const clips = useEditor((s) => s.project?.clips ?? EMPTY);
  const screen = useEditor((s) => s.project?.screen ?? null);
  const crop = useEditor((s) => s.project?.settings.crop ?? null);
  const audio = useEditor((s) => s.project?.settings.audio ?? null);
  const blob = useEditor((s) => s.media?.screen ?? null);
  const selectedId = useEditor((s) => (s.selection?.kind === 'clip' ? s.selection.id : null));
  const starts = useMemo(() => clipOutputStarts(clips), [clips]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const filmRef = useRef<Filmstrip | null>(null);
  const waveRef = useRef<Waveform | null>(null);
  const showWave = !!screen?.hasAudio;
  const filmH = showWave ? VIDEO_H - WAVE_H : VIDEO_H;

  const audioDimmed = useCallback(
    (c: Clip) => !!c.muted || !!audio?.muted || (!!audio?.muteSpedUp && clampSpeed(c.speed) !== 1),
    [audio],
  );

  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, win: CanvasWindow) => {
      if (!screen) return;
      drawVideoTrack(ctx, win, {
        clips,
        starts,
        pps: view.pps,
        height: VIDEO_H,
        filmH,
        film: filmRef.current,
        wave: waveRef.current,
        showWave: showWave && waveRef.current?.status !== 'none',
        srcW: screen.width,
        srcH: screen.height,
        crop,
        audioDimmed,
        hold: view.hold,
        colors: readColors(rootRef.current),
      });
    },
    [view, clips, starts, screen, crop, filmH, showWave, audioDimmed],
  );
  const { invalidate, renderNow } = useWindowedCanvas(view, canvasRef, VIDEO_H, draw);
  useLayoutEffect(() => {
    renderNow();
  }, [draw, renderNow]);

  const screenId = screen?.id;
  const screenDur = screen?.duration ?? 0;
  useEffect(() => {
    if (!screenId || !blob) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const f = subscribeFilmstrip(screenId, blob, screenDur, filmH * Math.max(1.5, dpr), invalidate);
    filmRef.current = f.strip;
    let unWave = () => {};
    if (showWave) {
      const w = subscribeWaveform(screenId, blob, screenDur, invalidate);
      waveRef.current = w.wave;
      unWave = w.unsubscribe;
    } else waveRef.current = null;
    invalidate();
    return () => {
      f.unsubscribe();
      unWave();
    };
  }, [screenId, blob, screenDur, filmH, showWave, invalidate]);

  const onBlockPointerDown = useCallback(
    (id: string, part: Part, e: RPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const s = useEditor.getState();
      const p = s.project;
      if (!p) return;
      const idx = p.clips.findIndex((c) => c.id === id);
      if (idx < 0) return;
      s.select({ kind: 'clip', id });
      if (part === 'body') {
        // Click seeks there; dragging along the clip skims (scrubs).
        startScrub(view, e.nativeEvent);
        return;
      }
      const clip = p.clips[idx];
      const speed = clampSpeed(clip.speed);
      const outStart = clipOutputStarts(p.clips)[idx];
      const outDur = clipOutputDuration(clip);
      const origStart = clip.sourceStart;
      const origEnd = clip.sourceEnd;
      const startT = view.timeAtClientX(e.clientX);
      const targets = snapTargets(p, { clipEdge: { id, edge: part } });
      const fromClip = part === 'start' ? idx : idx + 1;
      const key = `tl-trim:${id}:${part}`;
      const wasPlaying = s.playing;
      if (wasPlaying) player.pause();
      ++tweenToken;
      view.setHold({ fromClip, fromTime: part === 'start' ? outStart : outStart + outDur, sec: 0, ghost: null });
      onTrim({ fromClip });
      // The playhead previews the edge being trimmed; it follows the pointer, not the (async) engine.
      view.scrubbing = true;
      let previewT = useEditor.getState().playhead;
      const preview = (tt: number) => {
        previewT = tt;
        showPlayheadAt(tt);
        player.seek(tt);
      };
      const finishPreview = () => {
        view.scrubbing = false;
        showPlayheadAt(previewT);
        if (wasPlaying) player.play();
      };

      startDrag(
        view,
        e.nativeEvent,
        {
          move(clientX, mods) {
            const st = useEditor.getState();
            const dt = view.timeAtClientX(clientX) - startT;
            const snapOn = view.snapEnabled && !mods.alt;
            let edge = (part === 'start' ? outStart : outStart + outDur) + dt;
            let snapped: number | null = null;
            // Snap only while shrinking: then the edge sits exactly under the pointer.
            const shrinking = part === 'start' ? dt > 0 : dt < 0;
            if (snapOn && shrinking) {
              const sn = snapTimes([edge], targets, view.pps);
              if (sn) {
                edge = sn.at;
                snapped = sn.at;
              }
            }
            st.trimClip(id, part, origStart + (edge - outStart) * speed, { coalesceKey: key });
            const c2 = useEditor.getState().project?.clips.find((c) => c.id === id);
            if (!c2) return;
            const newDur = clipOutputDuration(c2);
            if (part === 'start') {
              const removed = Math.max(0, (c2.sourceStart - origStart) / speed);
              view.setHold({
                fromClip,
                fromTime: outStart,
                sec: removed,
                ghost: removed > 0 ? { at: outStart, srcStart: origStart, srcEnd: c2.sourceStart, speed } : null,
              });
              view.showSnap(snapped);
              view.showReadout(outStart + removed, formatDuration(newDur));
              preview(outStart);
            } else {
              const newEnd = outStart + newDur;
              const removed = Math.max(0, (origEnd - c2.sourceEnd) / speed);
              view.setHold({
                fromClip,
                fromTime: newEnd,
                sec: removed,
                ghost: removed > 0 ? { at: newEnd, srcStart: c2.sourceEnd, srcEnd: origEnd, speed } : null,
              });
              view.showSnap(snapped);
              view.showReadout(newEnd, formatDuration(newDur), 'before');
              preview(Math.max(outStart, newEnd - 1 / 30));
            }
          },
          end() {
            view.showSnap(null);
            view.showReadout(null);
            releaseHold(view, () => onTrim(null));
            finishPreview();
          },
        },
        {
          cursor: 'ew-resize',
          onClick: () => {
            view.setHold(null);
            onTrim(null);
            finishPreview();
          },
        },
      );
    },
    [view, onTrim],
  );

  const onBlockKeyDown = useCallback((id: string, e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    const s = useEditor.getState();
    const p = s.project;
    if (!p) return;
    const idx = p.clips.findIndex((c) => c.id === id);
    if (idx < 0) return;
    s.select({ kind: 'clip', id });
    const st = clipOutputStarts(p.clips)[idx];
    const ph = s.playhead;
    const end = st + clipOutputDuration(p.clips[idx]);
    if (ph < st || ph >= end) player.seek(clamp(st, 0, s.duration));
  }, []);

  return (
    <div ref={rootRef} className="tl-track tl-track--video" role="group" aria-label={t('timeline.track.video')}>
      <canvas ref={canvasRef} className="tl-canvas" aria-hidden="true" />
      {clips.map((c, i) => (
        <ClipBlock
          key={c.id}
          clip={c}
          index={i}
          start={starts[i]}
          selected={c.id === selectedId}
          held={!!trim && i >= trim.fromClip}
          dimAudio={showWave && audioDimmed(c)}
          onPointerDown={onBlockPointerDown}
          onKeyDown={onBlockKeyDown}
        />
      ))}
      {starts.slice(1).map((st, i) => (
        <span
          key={clips[i + 1].id}
          className={cx('tl-cut', !!trim && i + 1 >= trim.fromClip && 'is-held')}
          style={{ '--t0': st } as CSSProperties}
          title={t('timeline.cut')}
          aria-hidden="true"
        />
      ))}
    </div>
  );
});
