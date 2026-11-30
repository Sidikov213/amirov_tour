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

const R = 66;
const C = 2 * Math.PI * R;

function ProgressRing({ pct, label, valueText }: { pct: number; label: string; valueText: string }) {
  const gid = useId();
  return (
    <div className="exp-ring" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={valueText}>
      <svg viewBox="0 0 160 160" aria-hidden="true">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--glint-gold)" />
            <stop offset="55%" stopColor="var(--glint-coral)" />
            <stop offset="100%" stopColor="var(--glint-violet)" />
          </linearGradient>
        </defs>
        <circle className="exp-ring__track" cx="80" cy="80" r={R} />
        <circle
          className="exp-ring__bar"
          cx="80"
          cy="80"
          r={R}
          stroke={`url(#${gid})`}
          strokeDasharray={C}
          strokeDashoffset={C * (1 - pct / 100)}
          transform="rotate(-90 80 80)"
        />
      </svg>
      <div className="exp-ring__label">
        <span className="exp-ring__pct tabular">
          {pct}
          <small>%</small>
        </span>
      </div>
    </div>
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
      <ProgressRing pct={pct} label={t('export.wait.label')} valueText={`${stage}, ${pct}%`} />
      <div className="exp-progress__info" aria-live="polite">
        <p className="exp-stage">{stage}</p>
        <p className="exp-stats">{t('export.wait.desc')}</p>
      </div>
      <div className="exp-footer__actions">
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
  const eta = progress.eta != null && progress.eta > 0 && progress.stage === 'rendering' ? formatEta(progress.eta, t('export.unit.s'), t('export.unit.m')) : null;

  return (
    <div className="exp-progress">
      <ProgressRing pct={pct} label={t('export.progress.label')} valueText={`${stage}, ${pct}%`} />

      <div className="exp-progress__info" aria-live="polite">
        <p className="exp-stage">{stage}</p>
        <p className="exp-stats tabular">
          {hasFrames ? <span>{t('export.frames', { frame: progress.frame!, total: progress.totalFrames! })}</span> : null}
          {progress.fps != null && progress.fps > 0 && progress.stage === 'rendering' ? <span>{t('export.speed', { n: Math.round(progress.fps) })}</span> : null}
          <span>{eta ? t('export.eta', { time: eta }) : progress.stage === 'rendering' ? t('export.etaCalc') : ''}</span>
        </p>
      </div>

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
        <Button variant="ghost" onClick={onAskCancel}>
          {t('export.cancel')}
        </Button>
      )}
    </div>
  );
}
