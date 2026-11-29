/**
 * Editor keyboard shortcuts (one window-level listener) and the "Keyboard shortcuts" help modal.
 * Shortcuts never fire while typing (inputs, textareas, selects, contentEditable) or while a kit
 * layer (menu, popover, modal) is open, and keys a focused control handles itself (a slider's arrows,
 * a radio group's arrows) are left to it.
 */
import { useEffect } from 'react';
import { useEditor } from '../../../../state/editorStore';
import { useEditorUI } from '../../../../app/uiStore';
import { player } from '../../../../app/player';
import { t, useT } from '../../../../i18n';
import { Kbd, Modal, openLayerCount } from '../../../kit';
import { addTextAt, addZoomAt } from '../timeline/actions';
import { applyCrop, cancelCrop } from './overlays/CropEditor';
import { toggleFullscreen } from './PlaybackBar';
import { stopEditingOverlay, usePreview } from './previewStore';
import './shortcuts.css';

const FRAME = 1 / 30;
const ZOOM_STEP = 1.25;

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit', 'color', 'file', 'image'].includes(type);
  }
  return false;
}

const NAV_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
const VALUE_ROLES = ['slider', 'spinbutton'];
const NAV_ROLES = [...VALUE_ROLES, 'radio', 'tab', 'option', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'treeitem', 'gridcell'];
const NAV_CONTAINERS = '[role="radiogroup"],[role="tablist"],[role="listbox"],[role="menu"],[role="menubar"],[role="tree"],[role="grid"]';

/** Value controls (sliders, spinners): their keys adjust the value, never the timeline or selection. */
function isValueControl(el: HTMLElement): boolean {
  if (el.tagName === 'INPUT') return (el as HTMLInputElement).type === 'range';
  const role = el.getAttribute('role');
  return !!role && VALUE_ROLES.includes(role);
}

/**
 * Does the focused element handle `key` itself? Native range/radio inputs move their value with the
 * arrow keys without calling preventDefault(), so the global handler must step aside or keyboard
 * users could never adjust a slider. Composite widgets (radio groups, tabs, menus) own arrows too,
 * and Delete/Backspace on a value control must not delete the selected clip or zoom.
 */
function ownsKey(el: EventTarget | null, key: string): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (key === 'Delete' || key === 'Backspace') return isValueControl(el);
  if (!NAV_KEYS.has(key)) return false;
  if (isValueControl(el)) return true;
  if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'radio') return true;
  const role = el.getAttribute('role');
  return (!!role && NAV_ROLES.includes(role)) || !!el.closest(NAV_CONTAINERS);
}

/** Elements whose own Space/Enter activation must win over "play/pause". */
function ownsSpace(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const role = el.getAttribute('role');
  if (role && ['switch', 'checkbox', 'radio', 'slider', 'option', 'menuitem', 'menuitemcheckbox', 'tab', 'spinbutton'].includes(role)) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'A';
}

export function useEditorShortcuts(): void {
  useEffect(() => {
    let swallowSpaceUp = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (openLayerCount() > 0) return;
      const ui = useEditorUI.getState();
      if (ui.exportOpen || ui.shortcutsOpen) return;
      if (isTypingTarget(e.target) || ownsKey(e.target, e.key)) return;
      const ed = useEditor.getState();
      const project = ed.project;
      if (!project || ed.status !== 'ready') return;
      const video = project.kind === 'video';
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key;
      // Letter shortcuts follow the typed Latin letter (AZERTY, Dvorak…); on non-Latin layouts
      // (e.g. Russian ЙЦУКЕН) fall back to the physical key so S/Z/T/C/E/F still work.
      let lower = key.length === 1 ? key.toLowerCase() : key;
      if (key.length === 1 && !/[a-z]/i.test(key) && /^Key[A-Z]$/.test(e.code) && /\p{L}/u.test(key)) {
        lower = e.code.slice(3).toLowerCase();
      }
      const crop = ui.cropMode;

      const handled = (): void => {
        e.preventDefault();
        e.stopPropagation();
      };

      // ---- history ------------------------------------------------------------------
      if (mod && !e.altKey && lower === 'z') {
        handled();
        if (e.shiftKey) ed.redo();
        else ed.undo();
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && lower === 'y') {
        handled();
        ed.redo();
        return;
      }
      if (mod || e.altKey) return; // leave browser/OS shortcuts alone

      // ---- crop mode ------------------------------------------------------------------
      if (crop) {
        if (key === 'Escape') {
          handled();
          cancelCrop();
          return;
        }
        if (key === 'Enter' || lower === 'c') {
          handled();
          applyCrop();
          return;
        }
      }

      // ---- playback -------------------------------------------------------------------
      if (key === ' ' || key === 'Spacebar') {
        if (ownsSpace(e.target)) return;
        handled();
        swallowSpaceUp = true;
        if (video) player.toggle();
        return;
      }
      if (video && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        handled();
        if (ed.playing) player.pause();
        const step = e.shiftKey ? 1 : FRAME;
        player.nudge(key === 'ArrowLeft' ? -step : step);
        return;
      }
      if (video && key === 'Home') {
        handled();
        player.seek(0);
        return;
      }
      if (video && key === 'End') {
        handled();
        player.seek(ed.duration);
        return;
      }

      // ---- general --------------------------------------------------------------------
      if (key === '?' || (lower === '/' && e.shiftKey)) {
        handled();
        ui.setShortcutsOpen(true);
        return;
      }
      if (key === 'Escape') {
        if (usePreview.getState().editingOverlay) {
          handled();
          stopEditingOverlay();
          return;
        }
        if (ed.selection) {
          handled();
          ed.select(null);
        }
        return;
      }
      if (lower === 'f' && !e.shiftKey) {
        handled();
        toggleFullscreen();
        return;
      }
      if (crop) return; // editing shortcuts are paused while cropping

      if (lower === 'e' && !e.shiftKey) {
        handled();
        if (ed.playing) player.pause();
        ui.setExportOpen(true);
        return;
      }
      if (lower === 'c' && !e.shiftKey) {
        handled();
        if (ed.playing) player.pause();
        stopEditingOverlay();
        ui.setCropMode(true);
        return;
      }
      if ((key === 'Delete' || key === 'Backspace') && ed.selection) {
        handled();
        ed.deleteSelection();
        return;
      }
      if (!video) return;
      if (lower === 's' && !e.shiftKey) {
        handled();
        ed.splitAtPlayhead();
        return;
      }
      if (lower === 'z' && !e.shiftKey) {
        handled();
        addZoomAt(ed.playhead);
        return;
      }
      if (lower === 't' && !e.shiftKey) {
        handled();
        addTextAt(ed.playhead);
        return;
      }
      if (key === '+' || key === '=') {
        handled();
        ed.setPxPerSecond(ed.pxPerSecond * ZOOM_STEP);
        return;
      }
      if (key === '-' || key === '_') {
        handled();
        ed.setPxPerSecond(ed.pxPerSecond / ZOOM_STEP);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      // Prevent the focused button from also "clicking" on Space release.
      if ((e.key === ' ' || e.key === 'Spacebar') && swallowSpaceUp) {
        swallowSpaceUp = false;
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, []);
}

// ---------------------------------------------------------------------------
// Help modal
// ---------------------------------------------------------------------------

interface ShortcutRow {
  keys: string[];
  label: string;
}

/**
 * Groups in reading order. The modal flows them into two balanced CSS columns (a group never splits),
 * so General sits under Playback (5 + 4 rows) next to Editing (7 rows).
 */
function rows(kind: 'video' | 'image'): { title: string; items: ShortcutRow[] }[] {
  const video = kind === 'video';
  const groups: { title: string; items: ShortcutRow[] }[] = [];
  if (video) {
    groups.push({
      title: t('editor.shortcuts.groupPlayback'),
      items: [
        { keys: ['Space'], label: t('editor.shortcuts.playPause') },
        { keys: ['Left', 'Right'], label: t('editor.shortcuts.frame') },
        { keys: ['Shift+Left', 'Shift+Right'], label: t('editor.shortcuts.second') },
        { keys: ['Home', 'End'], label: t('editor.shortcuts.startEnd') },
        { keys: ['F'], label: t('editor.shortcuts.fullscreen') },
      ],
    });
  }
  const general: ShortcutRow[] = [];
  if (video) general.push({ keys: ['+', '-'], label: t('editor.shortcuts.timelineZoom') });
  if (!video) general.push({ keys: ['F'], label: t('editor.shortcuts.fullscreen') });
  general.push(
    { keys: ['E'], label: t('editor.shortcuts.export') },
    { keys: ['Esc'], label: t('editor.shortcuts.escape') },
    { keys: ['?'], label: t('editor.shortcuts.help') },
  );
  groups.push({ title: t('editor.shortcuts.groupGeneral'), items: general });
  const edit: ShortcutRow[] = [];
  if (video) {
    edit.push(
      { keys: ['S'], label: t('editor.shortcuts.split') },
      { keys: ['Z'], label: t('editor.shortcuts.zoom') },
      { keys: ['T'], label: t('editor.shortcuts.text') },
    );
  }
  edit.push(
    { keys: ['C'], label: t('editor.shortcuts.crop') },
    { keys: ['Delete'], label: t('editor.shortcuts.delete') },
    { keys: ['Mod+Z'], label: t('editor.shortcuts.undo') },
    { keys: ['Mod+Shift+Z'], label: t('editor.shortcuts.redo') },
  );
  groups.push({ title: t('editor.shortcuts.groupEditing'), items: edit });
  return groups;
}

export function ShortcutsModal() {
  const tr = useT();
  const open = useEditorUI((s) => s.shortcutsOpen);
  const kind = useEditor((s) => s.project?.kind ?? 'video');
  const close = () => useEditorUI.getState().setShortcutsOpen(false);
  return (
    <Modal open={open} onClose={close} title={tr('editor.shortcuts.title')} description={tr('editor.shortcuts.description')} size="lg">
      <div className="ed-keys">
        {rows(kind).map((g) => (
          <section key={g.title} className="ed-keys__group" aria-label={g.title}>
            <h3 className="ed-keys__title eyebrow">{g.title}</h3>
            <dl className="ed-keys__list">
              {g.items.map((r) => (
                <div key={r.label} className="ed-keys__row">
                  <dt className="ed-keys__label">{r.label}</dt>
                  <dd className="ed-keys__keys">
                    {r.keys.map((k, i) => (
                      <span key={k} className="ed-keys__combo">
                        {i > 0 && (
                          <span className="ed-keys__or" aria-hidden="true">
                            /
                          </span>
                        )}
                        <Kbd shortcut={k} size="sm" />
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
