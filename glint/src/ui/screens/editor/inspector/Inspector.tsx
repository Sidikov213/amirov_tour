/**
 * Inspector — the right-hand panel where users make their video beautiful.
 * Tabs: Background · Frame · Camera · Webcam · Text · Audio, plus a contextual card for the selected
 * zoom / clip / text overlay on top. Everything reads/writes through useEditor().
 */
import { useEffect, useRef } from 'react';
import { Camera, Frame, Palette, Type, Volume2, ZoomIn } from 'lucide-react';
import { Tabs, TabPanel, cx } from '../../../kit';
import { useT } from '../../../../i18n';
import { useEditor } from '../../../../state/editorStore';
import { useEditorUI, type InspectorTab } from '../../../../app/uiStore';
import { BackgroundTab } from './tabs/BackgroundTab';
import { FrameTab } from './tabs/FrameTab';
import { CameraTab } from './tabs/CameraTab';
import { WebcamTab } from './tabs/WebcamTab';
import { TextTab } from './tabs/TextTab';
import { AudioTab } from './tabs/AudioTab';
import { SelectionPanel } from './selection/SelectionPanel';
import './inspector.css';

type RealTab = Exclude<InspectorTab, 'selection'>;

const ID_PREFIX = 'insp';

export function Inspector() {
  const t = useT();
  const kind = useEditor((s) => s.project?.kind);
  const hasWebcam = useEditor((s) => !!s.project?.webcam);
  const selKind = useEditor((s) => s.selection?.kind);
  const selId = useEditor((s) => s.selection?.id);
  const stored = useEditorUI((s) => s.inspectorTab);
  const scrollRef = useRef<HTMLDivElement>(null);

  const available: RealTab[] = kind === 'image' ? ['background', 'frame'] : ['background', 'frame', 'camera', ...(hasWebcam ? (['webcam'] as const) : []), 'text', 'audio'];
  // 'selection' is a legacy value: map it to the tab that matches what is selected.
  const wanted: RealTab = stored === 'selection' ? (selKind === 'zoom' ? 'camera' : selKind === 'overlay' ? 'text' : 'background') : stored;
  const tab: RealTab = available.includes(wanted) ? wanted : 'background';
  // A few tabs (image projects) fit with their names; six only fit as icons plus the active name.
  const labelled = available.length <= 3;

  // Bring a freshly selected item's card into view.
  useEffect(() => {
    if (selId) scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [selId]);

  if (!kind) {
    return (
      <aside className="insp" aria-label={t('inspector.title')}>
        <div className="insp-loading" aria-hidden="true">
          <div className="skeleton" style={{ height: 36 }} />
          <div className="skeleton" style={{ height: 120 }} />
          <div className="skeleton" style={{ height: 80 }} />
        </div>
      </aside>
    );
  }

  const meta: Record<RealTab, { label: string; icon: React.ReactNode }> = {
    background: { label: t('inspector.tab.background'), icon: <Palette size={15} /> },
    frame: { label: t('inspector.tab.frame'), icon: <Frame size={15} /> },
    camera: { label: t('inspector.tab.camera'), icon: <ZoomIn size={15} /> },
    webcam: { label: t('inspector.tab.webcam'), icon: <Camera size={15} /> },
    text: { label: t('inspector.tab.text'), icon: <Type size={15} /> },
    audio: { label: t('inspector.tab.audio'), icon: <Volume2 size={15} /> },
  };

  return (
    <aside className="insp" aria-label={t('inspector.title')}>
      <div className={cx('insp-tabs', labelled && 'insp-tabs--labelled')}>
        <Tabs<RealTab>
          variant="pill"
          size="sm"
          fullWidth
          idPrefix={ID_PREFIX}
          aria-label={t('inspector.title')}
          value={tab}
          onChange={(v) => useEditorUI.getState().setInspectorTab(v)}
          items={available.map((v) => ({
            value: v,
            icon: meta[v].icon,
            // Icon-only tabs keep their name for screen readers.
            label: <span className={cx(!labelled && v !== tab && 'visually-hidden')}>{meta[v].label}</span>,
          }))}
        />
      </div>
      <div className="insp-scroll" ref={scrollRef}>
        {kind === 'video' && <SelectionPanel />}
        <TabPanel idPrefix={ID_PREFIX} value={tab} active className="insp-panel">
          {tab === 'background' && <BackgroundTab />}
          {tab === 'frame' && <FrameTab />}
          {tab === 'camera' && <CameraTab />}
          {tab === 'webcam' && <WebcamTab />}
          {tab === 'text' && <TextTab />}
          {tab === 'audio' && <AudioTab />}
        </TabPanel>
        <div className="insp-footer-space" />
      </div>
    </aside>
  );
}

