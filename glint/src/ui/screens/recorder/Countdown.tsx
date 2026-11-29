/** Full-screen countdown with huge glint-gradient numerals. */
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Button, Kbd, openLayerCount } from '../../kit';
import { useT } from '../../../i18n';
import type { ScreenRecorder } from '../../../recorder/recorder';

export function Countdown({ rec, initial, onCancel }: { rec: ScreenRecorder; initial: number; onCancel: () => void }) {
  const t = useT();
  const [n, setN] = useState(initial);
  useEffect(() => rec.on('countdown', (v) => v > 0 && setN(v)), [rec]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openLayerCount() === 0) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  const [hintBefore, hintAfter = ''] = t('recorder.countdownCancelHint', { key: '\u0000' }).split('\u0000');
  return (
    <div className="rec-countdown" role="dialog" aria-modal="true" aria-label={t('recorder.countdownTitle')}>
      <div className="rec-countdown__glow" aria-hidden="true" />
      <p className="rec-countdown__title eyebrow">{t('recorder.countdownTitle')}</p>
      <div className="rec-countdown__num" key={n} aria-hidden="true">
        <span className="gradient-text tabular">{n}</span>
      </div>
      <span className="visually-hidden" role="status" aria-live="assertive">
        {t('recorder.countdownAnnounce', { n })}
      </span>
      <div className="rec-countdown__foot">
        <p className="rec-countdown__hint">
          <span>{hintBefore}</span>
          <Kbd shortcut="Escape" />
          <span>{hintAfter}</span>
        </p>
        <Button variant="glass" size="md" icon={<X size={16} />} onClick={onCancel}>
          {t('recorder.countdownCancel')}
        </Button>
      </div>
    </div>
  );
}
