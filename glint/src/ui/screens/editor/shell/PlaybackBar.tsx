/**
 * Transport row between the preview and the timeline: play/pause, jump to start/end, timecode,
 * auto-zoom status, loop, preview volume and fullscreen. Small components so the 60 fps playhead only
 * re-renders the timecode (and only when its text changes).
 */
import { Maximize2, Minimize2, Pause, Play, Repeat, SkipBack, SkipForward, Sparkles, Volume1, Volume2, VolumeX } from 'lucide-react';
import { formatTime } from '../../../../core/timeline';
import { useEditor } from '../../../../state/editorStore';
import { player } from '../../../../app/player';
import { useT } from '../../../../i18n';
import { IconButton, Slider } from '../../../kit';
import { setPreviewVolume, toggleLoop, togglePreviewMute, usePreview } from './previewStore';
import './playback.css';

export function toggleFullscreen(): void {
  const stage = document.getElementById('ed-stage');
  if (!stage) return;
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void stage.requestFullscreen?.().catch(() => undefined);
}

export function PlaybackBar() {
  const t = useT();
  const ready = usePreview((s) => s.ready);
  return (
    <div className="ed-playbar" role="toolbar" aria-label={t('editor.playback.label')}>
      <div className="ed-playbar__left">
        <Timecode />
        <AutoZoomChip />
      </div>
      <div className="ed-playbar__center">
        <IconButton
          icon={<SkipBack />}
          label={t('editor.playback.toStart')}
          shortcut="Home"
          size="sm"
          disabled={!ready}
          onClick={() => player.seek(0)}
        />
        <PlayButton disabled={!ready} />
        <IconButton
          icon={<SkipForward />}
          label={t('editor.playback.toEnd')}
          shortcut="End"
          size="sm"
          disabled={!ready}
          onClick={() => player.seek(useEditor.getState().duration)}
        />
      </div>
      <div className="ed-playbar__right">
        <LoopButton />
        <VolumeControl />
        <FullscreenButton />
      </div>
    </div>
  );
}

function PlayButton({ disabled }: { disabled: boolean }) {
  const t = useT();
  const playing = useEditor((s) => s.playing);
  return (
    <IconButton
      className="ed-play"
      variant="secondary"
      size="lg"
      icon={playing ? <Pause fill="currentColor" strokeWidth={0} /> : <Play fill="currentColor" strokeWidth={0} />}
      label={playing ? t('editor.playback.pause') : t('editor.playback.play')}
      shortcut="Space"
      disabled={disabled}
      onClick={() => player.toggle()}
    />
  );
}

function Timecode() {
  const t = useT();
  const current = useEditor((s) => formatTime(s.playhead));
  const total = useEditor((s) => formatTime(s.duration));
  return (
    <div className="ed-timecode timecode" aria-label={t('editor.playback.time', { current, total })} role="timer">
      <span className="ed-timecode__current">{current}</span>
      <span className="ed-timecode__sep" aria-hidden="true">
        /
      </span>
      <span className="ed-timecode__total">{total}</span>
    </div>
  );
}

function AutoZoomChip() {
  const t = useT();
  const status = useEditor((s) => s.autoZoom.status);
  const percent = useEditor((s) => Math.round(s.autoZoom.progress * 100));
  if (status !== 'running') return null;
  return (
    <div className="ed-az-chip" role="status" aria-live="polite">
      <Sparkles className="ed-az-chip__icon" aria-hidden="true" />
      <span className="ed-az-chip__label">{t('editor.autoZoom.running')}</span>
      <span className="ed-az-chip__pct tabular" aria-hidden="true">
        {percent}%
      </span>
      <span className="ed-az-chip__bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.max(0.02, percent / 100)})` }} />
      </span>
    </div>
  );
}

function LoopButton() {
  const t = useT();
  const loop = usePreview((s) => s.loop);
  return <IconButton icon={<Repeat />} label={t('editor.playback.loop')} size="sm" active={loop} onClick={toggleLoop} />;
}

function VolumeControl() {
  const t = useT();
  const volume = usePreview((s) => s.volume);
  const muted = usePreview((s) => s.muted);
  const projectMuted = useEditor((s) => !!s.project?.settings.audio.muted);
  const hasAudio = useEditor((s) => !!s.project?.screen.hasAudio);
  const effective = muted ? 0 : volume;
  const Icon = effective === 0 ? VolumeX : effective < 0.5 ? Volume1 : Volume2;
  const unavailable = !hasAudio || projectMuted;
  return (
    <div className="ed-volume" data-unavailable={unavailable || undefined}>
      <IconButton
        icon={<Icon />}
        label={
          !hasAudio
            ? t('editor.playback.noAudio')
            : projectMuted
              ? t('editor.playback.projectMuted')
              : effective === 0
                ? t('editor.playback.unmute')
                : t('editor.playback.mute')
        }
        size="sm"
        onClick={togglePreviewMute}
      />
      <Slider
        className="ed-volume__slider"
        showValue={false}
        min={0}
        max={1}
        step={0.01}
        value={effective}
        onChange={setPreviewVolume}
        aria-label={t('editor.playback.volume')}
        disabled={unavailable}
      />
    </div>
  );
}

function FullscreenButton() {
  const t = useT();
  const fullscreen = usePreview((s) => s.fullscreen);
  return (
    <IconButton
      icon={fullscreen ? <Minimize2 /> : <Maximize2 />}
      label={fullscreen ? t('editor.playback.exitFullscreen') : t('editor.playback.fullscreen')}
      shortcut="F"
      size="sm"
      onClick={toggleFullscreen}
    />
  );
}
