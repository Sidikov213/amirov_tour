import { useEffect, useMemo, useState } from 'react';
import { Check, ClipboardCopy, Download, RotateCcw, Share2 } from 'lucide-react';
import { Button, toast } from '../../../kit';
import { useT } from '../../../../i18n';
import type { ExportOptions, ExportResult, Size } from '../../../../core/types';
import { formatTime } from '../../../../core/timeline';
import { formatBytes, triggerDownload } from './prefs';

interface Props {
  result: ExportResult;
  url: string;
  options: ExportOptions;
  duration: number;
  /** Output size in pixels (reserves the preview's shape before the file loads). */
  size: Size;
  onAgain: () => void;
  onClose: () => void;
}

const SPARKS = Array.from({ length: 14 }, (_, i) => {
  const a = (i / 14) * Math.PI * 2 + (i % 2) * 0.2;
  const d = 54 + (i % 3) * 16;
  return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: 0.6 + (i % 4) * 0.22, delay: (i % 5) * 28 };
});

export function DoneView({ result, url, options, duration, size, onAgain, onClose }: Props) {
  const t = useT();
  const isGif = options.format === 'gif';
  const [mediaReady, setMediaReady] = useState(false);

  const file = useMemo(() => new File([result.blob], result.fileName, { type: result.mimeType }), [result]);
  const canShare = useMemo(() => {
    try {
      return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [file] });
    } catch {
      return false;
    }
  }, [file]);
  // Only GIF can sometimes go to the clipboard as an image; MP4/WebM can't.
  const canCopy = useMemo(() => {
    if (!isGif || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
    try {
      return (ClipboardItem as unknown as { supports?: (t: string) => boolean }).supports?.('image/gif') === true;
    } catch {
      return false;
    }
  }, [isGif]);

  useEffect(() => {
    setMediaReady(false);
  }, [url]);

  const download = () => {
    triggerDownload(url, result.fileName);
    toast.success(t('export.done.downloaded'));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/gif': result.blob })]);
      toast.success(t('export.done.copied'));
    } catch {
      toast.error(t('export.done.copyFailed'));
    }
  };
  const share = async () => {
    try {
      await navigator.share({ files: [file], title: result.fileName, text: '#MadeWithGlint' });
    } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') toast.error(t('export.done.copyFailed'));
    }
  };

  return (
    <div className="exp-done">
      <div className="exp-preview">
        <div className="exp-preview__frame" style={{ ['--ar' as string]: size.w > 0 && size.h > 0 ? size.w / size.h : 16 / 9 }}>
          {isGif ? (
            <img src={url} alt={t('export.done.preview')} onLoad={() => setMediaReady(true)} />
          ) : (
            <video src={url} controls autoPlay muted loop playsInline aria-label={t('export.done.preview')} onLoadedData={() => setMediaReady(true)} />
          )}
          {!mediaReady && <div className="skeleton exp-preview__skel" />}
        </div>
        <div className="exp-burst" aria-hidden="true">
          <span className="exp-burst__badge">
            <Check size={18} strokeWidth={3} />
          </span>
          {SPARKS.map((s, i) => (
            <span
              key={i}
              className="exp-spark"
              style={{ ['--x' as string]: `${s.x}px`, ['--y' as string]: `${s.y}px`, ['--s' as string]: s.s, animationDelay: `${s.delay}ms` }}
            />
          ))}
        </div>
      </div>

      <div className="exp-meta">
        <p className="exp-meta__name truncate" title={result.fileName}>
          {result.fileName}
        </p>
        <dl className="exp-meta__list">
          <div>
            <dt>{t('export.done.size')}</dt>
            <dd className="tabular">{formatBytes(result.blob.size)}</dd>
          </div>
          <div>
            <dt>{t('export.done.duration')}</dt>
            {/* Same clock as the editor's playback bar (0:03.7), tenths dropped from a minute on. */}
            <dd className="tabular">{formatTime(duration, duration < 60)}</dd>
          </div>
          <div>
            <dt>{t('export.done.format')}</dt>
            <dd>{result.codecs}</dd>
          </div>
        </dl>
      </div>

      <div className="exp-done__actions">
        <Button variant="primary" size="lg" icon={<Download size={16} />} onClick={download} data-autofocus>
          {t('export.done.download')}
        </Button>
        {canCopy && (
          <Button variant="secondary" size="lg" icon={<ClipboardCopy size={16} />} onClick={copy}>
            {t('export.done.copy')}
          </Button>
        )}
        {canShare && (
          <Button variant="secondary" size="lg" icon={<Share2 size={16} />} onClick={share}>
            {t('export.done.share')}
          </Button>
        )}
        <span className="grow" />
        <Button variant="ghost" icon={<RotateCcw size={16} />} onClick={onAgain}>
          {t('export.done.again')}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {t('export.done.close')}
        </Button>
      </div>

      <p className="exp-share">{t('export.done.sharePrompt')}</p>
    </div>
  );
}
