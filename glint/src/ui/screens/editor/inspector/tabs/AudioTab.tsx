import { MicOff } from 'lucide-react';
import { Section, Switch } from '../../../../kit';
import { useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import { Dimmed, ScaledSlider, patchSettings } from '../shared';

export function AudioTab() {
  const t = useT();
  const audio = useEditor((s) => s.project?.settings.audio);
  const hasAudio = useEditor((s) => s.project?.screen.hasAudio ?? false);
  if (!audio) return null;
  return (
    <Section title={t('inspector.audio.title')} collapsible={false}>
      {!hasAudio && (
        <div className="insp-note">
          <MicOff size={16} aria-hidden="true" />
          <div>
            <strong>{t('inspector.audio.noAudio')}</strong>
            <span>{t('inspector.audio.noAudioHint')}</span>
          </div>
        </div>
      )}
      <Dimmed off={!hasAudio}>
        <div className="insp-stack">
          <ScaledSlider label={t('inspector.audio.volume')} value={audio.volume} min={0} max={2} scale={100} step={1} unit="%" defaultValue={1} disabled={audio.muted} onValue={(volume) => patchSettings({ audio: { volume } }, 'audio:volume')} />
          <Switch checked={audio.muted} onChange={(muted) => patchSettings({ audio: { muted } })} label={t('inspector.audio.muteAll')} />
          <Switch checked={audio.muteSpedUp} onChange={(muteSpedUp) => patchSettings({ audio: { muteSpedUp } })} label={t('inspector.audio.muteSpedUp')} description={t('inspector.audio.muteSpedUpHint')} />
        </div>
      </Dimmed>
    </Section>
  );
}
