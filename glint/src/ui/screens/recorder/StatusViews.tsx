/** Full-card status screens: processing, errors, permission denied, unsupported browser. */
import { useRef } from 'react';
import { ArrowLeft, Download, FileVideo, MonitorX, RotateCcw, ShieldAlert, SearchX } from 'lucide-react';
import { Button, Progress } from '../../kit';
import { useT } from '../../../i18n';

export function ProcessingView({ progress, message }: { progress: number | null; message?: string }) {
  const t = useT();
  const pct = progress == null ? null : Math.round(progress * 100);
  return (
    <main className="rec-status">
      <div className="rec-status__card rec-status__card--center">
        <div className="rec-orb" aria-hidden="true" />
        <h1 className="rec-status__title">{message ?? t('recorder.processingTitle')}</h1>
        <p className="rec-status__body">{t('recorder.processingBody')}</p>
        <div className="rec-status__progress" role="status" aria-live="polite">
          <Progress value={progress} size="md" label={t('recorder.processingTitle')} />
          <span className="rec-status__pct tabular">
            {pct == null ? '' : t('recorder.processingProgress', { pct })}
          </span>
        </div>
      </div>
    </main>
  );
}

interface ErrorViewProps {
  message: string;
  onRetry: () => void;
  onSaveRaw?: () => void;
}

export function ErrorView({ message, onRetry, onSaveRaw }: ErrorViewProps) {
  const t = useT();
  return (
    <main className="rec-status">
      <div className="rec-status__card" role="alert">
        <div className="rec-status__icon rec-status__icon--danger">
          <MonitorX size={26} />
        </div>
        <h1 className="rec-status__title">{t('recorder.errorTitle')}</h1>
        <p className="rec-status__body">{message}</p>
        <div className="rec-status__actions">
          <Button variant="primary" icon={<RotateCcw size={16} />} onClick={onRetry}>
            {t('recorder.errorTryAgain')}
          </Button>
          {onSaveRaw && (
            <Button variant="secondary" icon={<Download size={16} />} onClick={onSaveRaw}>
              {t('recorder.errorSaveRaw')}
            </Button>
          )}
        </div>
      </div>
    </main>
  );
}

export function DeniedView({ kind, onRetry, onBack }: { kind: 'denied' | 'notfound'; onRetry: () => void; onBack: () => void }) {
  const t = useT();
  return (
    <main className="rec-status">
      <div className="rec-status__card" role="alert">
        <div className="rec-status__icon rec-status__icon--warn">
          {kind === 'denied' ? <ShieldAlert size={26} /> : <SearchX size={26} />}
        </div>
        <h1 className="rec-status__title">{kind === 'denied' ? t('recorder.deniedTitle') : t('recorder.notFoundTitle')}</h1>
        <p className="rec-status__body">{kind === 'denied' ? t('recorder.deniedBody') : t('recorder.notFoundBody')}</p>
        {kind === 'denied' && (
          <ol className="rec-steps">
            <li>{t('recorder.deniedStep1')}</li>
            <li>{t('recorder.deniedStep2')}</li>
            <li>{t('recorder.deniedStep3')}</li>
          </ol>
        )}
        <div className="rec-status__actions">
          <Button variant="primary" icon={<RotateCcw size={16} />} onClick={onRetry}>
            {t('recorder.deniedRetry')}
          </Button>
          <Button variant="ghost" icon={<ArrowLeft size={16} />} onClick={onBack}>
            {t('recorder.errorBackSetup')}
          </Button>
        </div>
      </div>
    </main>
  );
}

export function UnsupportedView({ onImport }: { onImport: (file: File) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <main className="rec-status">
      <div className="rec-status__card">
        <div className="rec-status__icon rec-status__icon--warn">
          <MonitorX size={26} />
        </div>
        <h1 className="rec-status__title">{t('recorder.unsupportedTitle')}</h1>
        <p className="rec-status__body">{t('recorder.unsupportedBody')}</p>
        <div className="rec-status__actions">
          <Button variant="primary" icon={<FileVideo size={16} />} onClick={() => input.current?.click()}>
            {t('recorder.importVideo')}
          </Button>
          <span className="text-3">{t('recorder.importTip')}</span>
        </div>
        <input
          ref={input}
          type="file"
          accept="video/*,.mp4,.webm,.mov,.mkv"
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onImport(f);
          }}
        />
      </div>
    </main>
  );
}
