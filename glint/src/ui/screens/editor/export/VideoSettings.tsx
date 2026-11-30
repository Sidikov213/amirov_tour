import { useEffect, useMemo, useState } from 'react';
import { Camera, Film, Globe, Image as ImageIcon, Download, Sparkles, TriangleAlert } from 'lucide-react';
import { Button, Segmented, Switch, cx } from '../../../kit';
import { formatBytes, useT } from '../../../../i18n';
import { useEditor } from '../../../../state/editorStore';
import { estimateExportBytes, exportSize, getExportCapabilities, maxExportResolution, type ExportCapabilities } from '../../../../core/export/exporter';
import type { ExportFormat, ExportOptions, ExportResolution, Project } from '../../../../core/types';
import { FPS_OPTIONS, GIF_FPS, GIF_WIDTHS, QUALITIES, RESOLUTIONS, audioCodecLabel, videoCodecLabel } from './prefs';

const FORMATS: Array<{ id: ExportFormat; icon: typeof Film }> = [
  { id: 'mp4', icon: Film },
  { id: 'webm', icon: Globe },
  { id: 'gif', icon: ImageIcon },
];

interface Props {
  project: Project;
  options: ExportOptions;
  onChange: (o: ExportOptions) => void;
  onExport: () => void;
  onSaveFrame: () => void;
  frameBusy: boolean;
}

export function VideoSettings({ project, options, onChange, onExport, onSaveFrame, frameBusy }: Props) {
  const t = useT();
  const watermark = useEditor((s) => s.project?.settings.watermark ?? false);
  const updateSettings = useEditor((s) => s.updateSettings);
  const analysing = useEditor((s) => s.autoZoom.status === 'running');
  const analysisPct = useEditor((s) => Math.round(Math.min(1, Math.max(0, s.autoZoom.progress)) * 100));

  const maxRes = maxExportResolution(project);
  const maxIdx = RESOLUTIONS.indexOf(maxRes);
  // Never leave a disabled resolution selected.
  const resolution: ExportResolution = RESOLUTIONS.indexOf(options.resolution) > maxIdx ? maxRes : options.resolution;
  const opts = useMemo<ExportOptions>(() => ({ ...options, resolution }), [options, resolution]);

  const size = exportSize(project, opts);
  const probeFps = opts.format === 'gif' ? 15 : opts.fps;

  const [caps, setCaps] = useState<ExportCapabilities | null>(null);
  useEffect(() => {
    let alive = true;
    setCaps(null);
    getExportCapabilities(size, probeFps)
      .then((c) => alive && setCaps(c))
      .catch(() => alive && setCaps({ mp4: null, webm: null, gif: true }));
    return () => {
      alive = false;
    };
  }, [size.w, size.h, probeFps]); // eslint-disable-line react-hooks/exhaustive-deps

  const supported = (f: ExportFormat): boolean => (!caps ? true : f === 'gif' ? caps.gif : !!caps[f]);

  // If the chosen format can't be encoded here, move to the first one that can.
  useEffect(() => {
    if (caps && !supported(opts.format)) {
      const alt = FORMATS.find((f) => supported(f.id));
      if (alt) onChange({ ...options, format: alt.id });
    }
  }, [caps]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (patch: Partial<ExportOptions>) => onChange({ ...options, resolution, ...patch });

  const estimate = useMemo(() => estimateExportBytes(project, opts), [project, opts, caps]); // eslint-disable-line react-hooks/exhaustive-deps

  const audible = project.screen.hasAudio && !project.settings.audio.muted && project.settings.audio.volume > 0;
  const codecs = opts.format === 'gif' ? null : (caps?.[opts.format] ?? null);
  const codecLine = opts.format === 'gif' ? t('export.codec.gif') : !codecs ? null : audible && codecs.audio ? `${videoCodecLabel(codecs.video)} + ${audioCodecLabel(codecs.audio)}` : `${videoCodecLabel(codecs.video)} · ${t('export.codec.video')}`;

  // The browser picks the codecs. Say so when the result won't play everywhere (an MP4 without
  // H.264 / AAC, e.g. Opus sound from Chromium on Linux) or would silently lose its sound.
  let compat: string | null = null;
  if (codecs && audible && !codecs.audio) compat = t('export.compat.noAudio');
  else if (codecs && opts.format === 'mp4' && codecs.video !== 'avc') compat = t('export.compat.mp4Video', { codec: videoCodecLabel(codecs.video) });
  else if (codecs && opts.format === 'mp4' && audible && codecs.audio !== 'aac') compat = t('export.compat.mp4Audio', { codec: audioCodecLabel(codecs.audio ?? '') });

  const isGif = opts.format === 'gif';
  const gifSize = isGif ? size : null;

  return (
    <div className="exp-settings">
      <div className="exp-formats" role="radiogroup" aria-label={t('export.format')}>
        {FORMATS.map(({ id, icon: Icon }) => {
          const ok = supported(id);
          const selected = opts.format === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!ok}
              className={cx('exp-format', selected && 'is-selected')}
              onClick={() => set({ format: id })}
            >
              <span className="exp-format__icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <span className="exp-format__name">{t(`export.format.${id}`)}</span>
              <span className="exp-format__desc">{ok ? t(`export.format.${id}.desc`) : t('export.format.unsupported')}</span>
            </button>
          );
        })}
      </div>

      <div className="exp-grid">
        {!isGif ? (
          <>
            <div className="exp-field exp-field--wide">
              <div className="exp-label">
                <span id="exp-res-l">{t('export.resolution')}</span>
                <span className="exp-hint tabular">{t('export.resolution.hint', { w: size.w, h: size.h })}</span>
              </div>
              <Segmented
                aria-label={t('export.resolution')}
                fullWidth
                value={resolution}
                onChange={(v) => set({ resolution: v })}
                options={RESOLUTIONS.map((r, i) => ({
                  value: r,
                  label: r === '2160p' ? '4K' : r,
                  disabled: i > maxIdx,
                  title: i > maxIdx ? t('export.resolution.capped') : undefined,
                }))}
              />
            </div>
            <div className="exp-field">
              <div className="exp-label">
                <span>{t('export.fps')}</span>
              </div>
              <Segmented
                aria-label={t('export.fps')}
                fullWidth
                value={opts.fps}
                onChange={(v) => set({ fps: v })}
                options={FPS_OPTIONS.map((f) => ({ value: f, label: t('export.fpsValue', { n: f }) }))}
              />
            </div>
            <div className="exp-field">
              <div className="exp-label">
                <span>{t('export.quality')}</span>
              </div>
              <Segmented
                aria-label={t('export.quality')}
                fullWidth
                value={opts.quality}
                onChange={(v) => set({ quality: v })}
                options={QUALITIES.map((q) => ({ value: q, label: t(`export.quality.${q}`) }))}
              />
            </div>
          </>
        ) : (
          <>
            <div className="exp-field">
              <div className="exp-label">
                <span>{t('export.gifWidth')}</span>
                {gifSize && <span className="exp-hint tabular">{t('export.resolution.hint', { w: gifSize.w, h: gifSize.h })}</span>}
              </div>
              <Segmented
                aria-label={t('export.gifWidth')}
                fullWidth
                value={opts.gifWidth ?? 640}
                onChange={(v) => set({ gifWidth: v })}
                options={GIF_WIDTHS.map((w) => ({ value: w, label: String(w) }))}
              />
            </div>
            <div className="exp-field">
              <div className="exp-label">
                <span>{t('export.gifFps')}</span>
              </div>
              <Segmented
                aria-label={t('export.gifFps')}
                fullWidth
                value={opts.gifFps ?? 15}
                onChange={(v) => set({ gifFps: v })}
                options={GIF_FPS.map((f) => ({ value: f, label: t('export.fpsValue', { n: f }) }))}
              />
            </div>
            <p className="exp-note exp-field--wide">{t('export.gifNote')}</p>
          </>
        )}
      </div>

      {compat && (
        <p className="exp-callout exp-callout--warn" role="note">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{compat}</span>
        </p>
      )}

      {analysing && (
        <p className="exp-callout" role="note">
          <Sparkles size={16} aria-hidden="true" />
          <span>{t('export.wait.note', { pct: analysisPct })}</span>
        </p>
      )}

      <div className="exp-watermark">
        <Switch
          checked={watermark}
          onChange={(v) => updateSettings({ watermark: v })}
          label={t('export.watermark')}
          description={t('export.watermark.desc')}
        />
      </div>

      <div className="exp-footer">
        <dl className="exp-summary" aria-live="polite">
          <div>
            <dt>{t('export.estimate')}</dt>
            <dd className="tabular">{estimate > 0 ? t('export.estimate.value', { size: formatBytes(estimate) }) : '—'}</dd>
          </div>
          <div>
            <dt>{t('export.codecs')}</dt>
            <dd>{codecLine ?? <span className="skeleton exp-skel" aria-label={t('export.checking')} />}</dd>
          </div>
        </dl>
        <div className="exp-footer__actions">
          <Button variant="ghost" icon={<Camera size={16} />} loading={frameBusy} onClick={onSaveFrame}>
            {t('export.action.frame')}
          </Button>
          <Button variant="primary" size="lg" icon={<Download size={16} />} disabled={!supported(opts.format)} onClick={onExport} data-autofocus>
            {t('export.action.exportFormat', { format: t(`export.format.${opts.format}`) })}
          </Button>
        </div>
      </div>
    </div>
  );
}
