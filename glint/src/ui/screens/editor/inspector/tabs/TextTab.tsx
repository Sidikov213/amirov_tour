import { Plus } from 'lucide-react';
import { Button, Section, cx } from '../../../../kit';
import { useT } from '../../../../../i18n';
import { useEditor } from '../../../../../state/editorStore';
import { player } from '../../../../../app/player';
import { formatTime } from '../../../../../core/timeline';
import type { OverlayStyle, TextOverlay } from '../../../../../core/types';
import { Hint, useSec } from '../shared';
import { INK_DARK, INK_LIGHT, fitInk } from '../selection/textInk';
import { addTextAt } from '../../timeline/actions';

type Preset = { id: OverlayStyle; patch: Partial<TextOverlay> };

/** One quick-start tile per text style, named like the selection's Style control (Label, Caption…). */
const PRESETS: Preset[] = [
  { id: 'pill', patch: { style: 'pill', size: 0.045, color: INK_LIGHT, background: '#111111', position: { x: 0.5, y: 0.82 } } },
  { id: 'caption', patch: { style: 'caption', size: 0.04, color: INK_LIGHT, background: 'rgba(0, 0, 0, 0.6)', position: { x: 0.5, y: 0.9 } } },
  { id: 'title', patch: { style: 'title', size: 0.09, color: INK_LIGHT, background: 'rgba(0, 0, 0, 0)', position: { x: 0.5, y: 0.5 } } },
  // No box: fitInk picks light or dark ink for the frame underneath.
  { id: 'plain', patch: { style: 'plain', size: 0.05, color: INK_DARK, background: 'rgba(0, 0, 0, 0)', position: { x: 0.5, y: 0.14 } } },
];

export function TextTab() {
  const t = useT();
  const sec = useSec();
  const overlays = useEditor((s) => s.project?.overlays);
  const sel = useEditor((s) => s.selection);
  if (!overlays) return null;

  const add = (patch?: Partial<TextOverlay>) => {
    // Same as T and the toolbar: pause, show the text past its fade-in and start typing into it.
    const before = useEditor.getState().selection;
    addTextAt(useEditor.getState().playhead);
    const st = useEditor.getState();
    const created = st.selection;
    if (created?.kind !== 'overlay' || created === before) return;
    if (patch) st.updateOverlay(created.id, patch, { history: false });
    // White suits the dark boxes; a box-less title over a light screen gets dark ink instead.
    fitInk(created.id);
  };

  return (
    <>
      <Section title={t('inspector.text.add')} collapsible={false}>
        <Button variant="secondary" size="sm" fullWidth icon={<Plus size={14} />} onClick={() => add()}>
          {t('inspector.text.addButton')}
        </Button>
        <div className="insp-presets" aria-label={t('inspector.text.presets')} role="group">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className={cx('insp-preset', `insp-preset--${p.id}`)} onClick={() => add(p.patch)}>
              <span className="insp-preset__demo" aria-hidden="true">
                <span>Aa</span>
              </span>
              <span className="insp-preset__label">{t(`inspector.text.style.${p.id}`)}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section title={t('inspector.text.list')}>
        {!overlays.length ? (
          <Hint>{t('inspector.text.empty')}</Hint>
        ) : (
          <ul className="insp-list">
            {[...overlays]
              .sort((a, b) => a.start - b.start)
              .map((o) => {
                const selected = sel?.kind === 'overlay' && sel.id === o.id;
                return (
                  <li key={o.id}>
                    <button
                      type="button"
                      className={cx('insp-listitem', selected && 'is-selected')}
                      aria-current={selected || undefined}
                      onClick={() => {
                        useEditor.getState().select({ kind: 'overlay', id: o.id });
                        player.seek(o.start);
                      }}
                    >
                      <span className="insp-listitem__time tabular">{formatTime(o.start)}</span>
                      <span className="insp-listitem__main truncate">{o.text.trim() || t('inspector.text.untitled')}</span>
                      <span className="insp-listitem__sub tabular">{sec(o.end - o.start)}</span>
                    </button>
                  </li>
                );
              })}
          </ul>
        )}
      </Section>
    </>
  );
}
