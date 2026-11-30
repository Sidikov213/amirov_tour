import { useId } from 'react';
import { Button, Progress } from '../../../kit';
import { useT } from '../../../../i18n';
import { useEditor } from '../../../../state/editorStore';
import type { ExportProgress } from '../../../../core/types';
import { formatEta } from './prefs';

interface Props {
  progress: ExportProgress;
  confirmCancel: boolean;
  onAskCancel: () => void;
  onKeep: () => void;
  onCancel: () => void;
}

/** Stage name, then the kit's thin solid bar with the mono percent beside it. */
function ProgressBar({ value, stage, label }: { value: number; stage: string; label: string }) {
  const pct = Math.round(value * 100);
  return (
    <>
      <p className="exp-stage" aria-live="polite">
        {stage}
      </p>
      <Progress className="exp-bar" value={value} size="md" showValue label={label} valueText={`${stage}, ${pct}%`} />
    </>
  );
}

/** Export requested while auto-zoom is still analysing: shows the analysis, starts the export when it is done. */
export function AutoZoomWaitView({ onSkip, onCancel }: { onSkip: () => void; onCancel: () => void }) {
  const t = useT();
  const progress = useEditor((s) => s.autoZoom.progress);
  return (
    <div className="exp-progress">
      <ProgressBar value={Math.min(1, Math.max(0, progress))} stage={t('export.wait.stage')} label={t('export.wait.label')} />
      <p className="exp-keepopen">{t('export.wait.desc')}</p>
      <div className="exp-footer__actions exp-progress__actions">
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button variant="secondary" onClick={onSkip} data-autofocus>
          {t('export.wait.skip')}
        </Button>
      </div>
    </div>
  );
}

export function ProgressView({ progress, confirmCancel, onAskCancel, onKeep, onCancel }: Props) {
  const t = useT();
  const gid = useId();
  const value = Math.min(1, Math.max(0, progress.progress));
  const stage = t(`export.stage.${progress.stage}`);
  const hasFrames = progress.frame != null && progress.totalFrames != null && progress.totalFrames > 0;
  const rendering = progress.stage === 'rendering';
  const eta = progress.eta != null && progress.eta > 0 && rendering ? formatEta(progress.eta, t('export.unit.s'), t('export.unit.m')) : null;

  return (
    <div className="exp-progress">
      <ProgressBar value={value} stage={stage} label={t('export.progress.label')} />
      <p className="exp-stats">
        {hasFrames ? <span>{t('export.frames', { frame: progress.frame!, total: progress.totalFrames! })}</span> : null}
        {progress.fps != null && progress.fps > 0 && rendering ? <span>{t('export.speed', { n: Math.round(progress.fps) })}</span> : null}
        <span>{eta ? t('export.eta', { time: eta }) : rendering ? t('export.etaCalc') : ''}</span>
      </p>

      <p className="exp-keepopen">{t('export.keepOpen')}</p>

      {confirmCancel ? (
        <div className="exp-confirm" role="alertdialog" aria-labelledby={`${gid}-ct`} aria-describedby={`${gid}-cd`}>
          <div>
            <p id={`${gid}-ct`} className="exp-confirm__title">{t('export.cancelConfirm.title')}</p>
            <p id={`${gid}-cd`} className="exp-confirm__desc">{t('export.cancelConfirm.desc')}</p>
          </div>
          <div className="exp-footer__actions">
            <Button variant="secondary" onClick={onKeep} data-autofocus autoFocus>
              {t('export.cancelConfirm.keep')}
            </Button>
            <Button variant="danger" onClick={onCancel}>
              {t('export.cancelConfirm.yes')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="exp-progress__actions">
          <Button variant="ghost" onClick={onAskCancel}>
            {t('export.cancel')}
          </Button>
        </div>
      )}
    </div>
  );
}
