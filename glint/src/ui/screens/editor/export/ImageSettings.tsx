import { useMemo, useState } from 'react';
import { ClipboardCopy, Download, Info } from 'lucide-react';
import { Button, Segmented, Slider, toast } from '../../../kit';
import { useT } from '../../../../i18n';
import { exportImage, isAbortError, ExportError, suggestFileName } from '../../../../core/export/exporter';
import { imageExportSize } from '../../../../core/export/sizing';
import type { ImageExportFormat, ImageExportOptions, Project, ProjectMedia } from '../../../../core/types';
import { triggerDownload } from './prefs';

interface Props {
  project: Project;
  media: ProjectMedia;
  options: ImageExportOptions;
  onChange: (o: ImageExportOptions) => void;
  onDone: () => void;
}

const FORMATS: ImageExportFormat[] = ['png', 'jpeg', 'webp'];
const LABEL: Record<ImageExportFormat, string> = { png: 'PNG', jpeg: 'JPEG', webp: 'WebP' };

export function ImageSettings({ project, media, options, onChange, onDone }: Props) {
  const t = useT();
  const [busy, setBusy] = useState<null | 'copy' | 'download'>(null);

  const size = useMemo(
    () => imageExportSize(project.settings, { w: project.screen.width, h: project.screen.height }, options.scale),
    [project.settings, project.screen.width, project.screen.height, options.scale],
  );
  const lossy = options.format !== 'png';
  const transparent = project.settings.background.type === 'transparent';
  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;

  const fail = (e: unknown) => {
    if (isAbortError(e)) return;
    console.error('[export] image', e);
    toast.error(t('export.image.failed'), { description: e instanceof ExportError ? t(`export.error.${e.code}`) : undefined });
  };

  const download = async () => {
    setBusy('download');
    try {
      const r = await exportImage(project, media, options);
      triggerDownload(r.blob, r.fileName || suggestFileName(project, options.format === 'jpeg' ? 'jpg' : options.format));
      toast.success(t('export.done.downloaded'));
      onDone();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    setBusy('copy');
    try {
      // The clipboard reliably accepts PNG only, so always copy PNG at the chosen scale.
      const r = await exportImage(project, media, { format: 'png', scale: options.scale });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': r.blob })]);
      toast.success(t('export.image.copied'));
    } catch (e) {
      if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) {
        toast.error(t('export.done.copyFailed'));
      } else fail(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="exp-settings">
      <div className="exp-grid">
        <div className="exp-field">
          <div className="exp-label">
            <span>{t('export.image.format')}</span>
          </div>
          <Segmented
            aria-label={t('export.image.format')}
            fullWidth
            value={options.format}
            onChange={(format) => onChange({ ...options, format })}
            options={FORMATS.map((f) => ({ value: f, label: LABEL[f] }))}
          />
        </div>
        <div className="exp-field">
          <div className="exp-label">
            <span>{t('export.image.scale')}</span>
            <span className="exp-hint tabular">{t('export.resolution.hint', { w: size.w, h: size.h })}</span>
          </div>
          <Segmented
            aria-label={t('export.image.scale')}
            fullWidth
            value={options.scale}
            onChange={(scale) => onChange({ ...options, scale })}
            options={([1, 2, 3] as const).map((n) => ({ value: n, label: t('export.image.scaleValue', { n }) }))}
          />
        </div>
        {lossy && (
          <div className="exp-field exp-field--wide">
            <Slider
              label={t('export.image.quality')}
              min={40}
              max={100}
              step={1}
              value={Math.round((options.quality ?? 0.92) * 100)}
              defaultValue={92}
              format={(v) => `${Math.round(v)}%`}
              onChange={(v) => onChange({ ...options, quality: v / 100 })}
            />
          </div>
        )}
      </div>

      {transparent && (
        <p className="exp-callout" role="note">
          <Info size={16} aria-hidden="true" />
          <span>{t('export.image.transparent')}</span>
        </p>
      )}

      <div className="exp-footer exp-footer--end">
        <div className="exp-footer__actions">
          <Button variant={canCopy ? "secondary" : "primary"} size="lg" icon={<Download size={16} />} loading={busy === "download"} disabled={busy !== null} onClick={download}>
            {t('export.image.download')}
          </Button>
          {canCopy ? (
            <Button variant="primary" size="lg" icon={<ClipboardCopy size={16} />} loading={busy === 'copy'} disabled={busy !== null} onClick={copy} data-autofocus>
              {t('export.image.copy')}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
