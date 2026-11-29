import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '../../../kit';
import { useT } from '../../../../i18n';
import { ExportError } from '../../../../core/export/exporter';

export function ErrorView({ error, onRetry, onBack }: { error: unknown; onRetry: () => void; onBack: () => void }) {
  const t = useT();
  const code = error instanceof ExportError ? error.code : null;
  const friendly = code ? t(`export.error.${code}`) : t('export.error.unknown');
  const details = (() => {
    const e = error as { message?: string; cause?: unknown; stack?: string } | null;
    const parts = [e?.message, e?.cause ? `cause: ${String((e.cause as { message?: string }).message ?? e.cause)}` : null].filter(Boolean);
    return parts.join('\n') || String(error);
  })();
  return (
    <div className="exp-error" role="alert">
      <span className="exp-error__icon" aria-hidden="true">
        <AlertTriangle size={22} />
      </span>
      <p className="exp-error__msg">{friendly}</p>
      <details className="exp-error__details">
        <summary>{t('export.error.details')}</summary>
        <pre>{code ? `[${code}] ` : ''}{details}</pre>
      </details>
      <div className="exp-footer__actions">
        <Button variant="secondary" onClick={onBack}>
          {t('export.error.back')}
        </Button>
        <Button variant="primary" icon={<RotateCcw size={16} />} onClick={onRetry} data-autofocus autoFocus>
          {t('export.error.retry')}
        </Button>
      </div>
    </div>
  );
}
