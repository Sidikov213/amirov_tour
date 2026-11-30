import { useId } from 'react';
import { Button } from '../../../kit';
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

/** Stage name and percent on one line, a thin solid bar under it. */
function ProgressBar({ pct, stage, label, valueText }: { pct: number; stage: string; label: string; valueText: string }) {
  return (
    <>
      <div className="exp-progress__head">
        <p className="exp-stage" aria-live="polite">
          {stage}
        </p>
        <span className="exp-pct" aria-hidden="true">
          {pct}%
        </span>
      </div>
      <div className="exp-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={valueText}>
        <span className="exp-bar__fill" style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
    </>
  );
}

/** Export requested while auto-zoom is still analysing: shows the analysis, starts the export when it is done. */
export function AutoZoomWaitView({ onSkip, onCancel }: { onSkip: () => void; onCancel: () => void }) {
  const t = useT();
  const progress = useEditor((s) => s.autoZoom.progress);
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  const stage = t('export.wait.stage');
  return (
    <div className="exp-progress">
      <ProgressBar pct={pct} stage={stage} label={t('export.wait.label')} valueText={`${stage}, ${pct}%`} />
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
  const pct = Math.round(Math.min(1, Math.max(0, progress.progress)) * 100);
  const stage = t(`export.stage.${progress.stage}`);
  const hasFrames = progress.frame != null && progress.totalFrames != null && progress.totalFrames > 0;
  const rendering = progress.stage === 'rendering';
  const eta = progress.eta != null && progress.eta > 0 && rendering ? formatEta(progress.eta, t('export.unit.s'), t('export.unit.m')) : null;

  return (
    <div className="exp-progress">
      <ProgressBar pct={pct} stage={stage} label={t('export.progress.label')} valueText={`${stage}, ${pct}%`} />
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
