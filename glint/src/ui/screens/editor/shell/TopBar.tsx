/**
 * Editor top bar: back to library, logo, inline-editable project name, save status, undo/redo,
 * shortcuts help, inspector toggle (narrow screens) and the primary Export button.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, CircleAlert, Download, Keyboard, Moon, PanelRightClose, PanelRightOpen, Pencil, Redo2, Settings2, Sun, Undo2 } from 'lucide-react';
import { useEditor } from '../../../../state/editorStore';
import { formatTime } from '../../../../core/timeline';
import { screenSizeOf } from '../../../../core/export/sizing';
import { useEditorUI } from '../../../../app/uiStore';
import { navigate } from '../../../../app/router';
import { useT } from '../../../../i18n';
import { Button, IconButton, LanguageSwitch, Logo, Popover, Segmented, Tooltip, cx, useTheme, type Theme } from '../../../kit';
import './topbar.css';

export interface TopBarProps {
  /** Hide everything that needs a loaded project (loading / error states). */
  minimal?: boolean;
  inspectorOpen?: boolean;
  onToggleInspector?: () => void;
}

export function TopBar({ minimal, inspectorOpen, onToggleInspector }: TopBarProps) {
  const t = useT();
  return (
    <header className="ed-topbar">
      <div className="ed-topbar__left">
        <IconButton
          icon={<ArrowLeft />}
          label={t('editor.back')}
          tooltipSide="bottom"
          onClick={() => navigate({ name: 'home' })}
        />
        <a
          className="ed-topbar__logo"
          href="#/"
          onClick={(e) => {
            e.preventDefault();
            navigate({ name: 'home' });
          }}
          aria-label={t('editor.backToLibraryLogo')}
        >
          <Logo size={20} />
        </a>
        {!minimal && (
          <>
            <span className="ed-topbar__divider" aria-hidden="true" />
            <ProjectName />
            <SourceMeta />
            <SaveStatus />
          </>
        )}
      </div>
      {!minimal && (
        <div className="ed-topbar__right">
          <UndoRedo />
          <span className="ed-topbar__divider" aria-hidden="true" />
          <IconButton
            className="ed-topbar__shortcuts"
            icon={<Keyboard />}
            label={t('editor.shortcuts.open')}
            shortcut="?"
            tooltipSide="bottom"
            onClick={() => useEditorUI.getState().setShortcutsOpen(true)}
          />
          <DisplayPrefs />
          {onToggleInspector && (
            <IconButton
              className="ed-topbar__inspector-toggle"
              icon={inspectorOpen ? <PanelRightClose /> : <PanelRightOpen />}
              label={inspectorOpen ? t('editor.inspector.hide') : t('editor.inspector.show')}
              active={inspectorOpen}
              tooltipSide="bottom"
              onClick={onToggleInspector}
              aria-controls="ed-inspector"
              aria-expanded={inspectorOpen}
            />
          )}
          <ExportButton />
        </div>
      )}
    </header>
  );
}

/** Language and theme, reachable without leaving the editor. */
function DisplayPrefs() {
  const t = useT();
  const [theme, setTheme] = useTheme();
  return (
    <Popover
      side="bottom"
      align="end"
      aria-label={t('editor.prefs')}
      className="ed-prefs"
      trigger={<IconButton icon={<Settings2 />} label={t('editor.prefs')} tooltipSide="bottom" />}
    >
      <div className="ed-prefs__row">
        <span className="ed-prefs__label">{t('common.language')}</span>
        <LanguageSwitch />
      </div>
      <div className="ed-prefs__row">
        <span className="ed-prefs__label">{t('common.theme')}</span>
        <Segmented<Theme>
          size="sm"
          aria-label={t('common.theme')}
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'dark', icon: <Moon size={14} />, title: t('common.themeDark') },
            { value: 'light', icon: <Sun size={14} />, title: t('common.themeLight') },
          ]}
        />
      </div>
    </Popover>
  );
}

/** Source facts in mono: "1920 × 1080 · 0:12.4" (a screenshot shows its size only). */
function SourceMeta() {
  const t = useT();
  // Select primitives: screenSizeOf() builds a new object on every call.
  const w = useEditor((s) => (s.project ? screenSizeOf(s.project).w : 0));
  const h = useEditor((s) => (s.project ? screenSizeOf(s.project).h : 0));
  const kind = useEditor((s) => s.project?.kind);
  const duration = useEditor((s) => s.duration);
  if (w <= 0 || h <= 0) return null;
  const dims = `${w} × ${h}`;
  const text = kind === 'video' ? `${dims} · ${formatTime(duration, duration < 60)}` : dims;
  return (
    <span className="ed-topbar__meta" title={t('editor.sourceMeta')}>
      {text}
    </span>
  );
}

function ExportButton() {
  const t = useT();
  const kind = useEditor((s) => s.project?.kind);
  return (
    <Tooltip content={kind === 'image' ? t('editor.exportImageHint') : t('editor.exportHint')} shortcut="E" side="bottom" describeChild>
      <Button
        variant="primary"
        icon={<Download />}
        className="ed-topbar__export"
        onClick={() => useEditorUI.getState().setExportOpen(true)}
      >
        {t('editor.export')}
      </Button>
    </Tooltip>
  );
}

function UndoRedo() {
  const t = useT();
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  return (
    <div className="ed-topbar__group" role="group" aria-label={t('editor.history')}>
      <IconButton
        icon={<Undo2 />}
        label={t('editor.undo')}
        shortcut="Mod+Z"
        tooltipSide="bottom"
        disabled={!canUndo}
        onClick={() => useEditor.getState().undo()}
      />
      <IconButton
        icon={<Redo2 />}
        label={t('editor.redo')}
        shortcut="Mod+Shift+Z"
        tooltipSide="bottom"
        disabled={!canRedo}
        onClick={() => useEditor.getState().redo()}
      />
    </div>
  );
}

function ProjectName() {
  const t = useT();
  const name = useEditor((s) => s.project?.name ?? '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const skipCommit = useRef(false);

  useEffect(() => {
    if (!editing) setDraft(name);
  }, [name, editing]);

  useEffect(() => {
    if (editing) {
      // A cancelled edit unmounts the input without a blur, so its "skip" flag would leak into this one.
      skipCommit.current = false;
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    if (skipCommit.current) {
      skipCommit.current = false;
      return;
    }
    const clean = draft.trim();
    if (clean && clean !== name) useEditor.getState().rename(clean);
    setEditing(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      requestAnimationFrame(() => buttonRef.current?.focus());
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      skipCommit.current = true;
      setDraft(name);
      setEditing(false);
      requestAnimationFrame(() => buttonRef.current?.focus());
    }
  };

  if (editing) {
    return (
      <div className="ed-name ed-name--editing">
        <span className="ed-name__sizer" aria-hidden="true">
          {draft || ' '}
        </span>
        <input
          ref={inputRef}
          className="ed-name__input"
          value={draft}
          maxLength={120}
          aria-label={t('editor.name.label')}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={onKeyDown}
          spellCheck={false}
        />
      </div>
    );
  }
  return (
    <Tooltip content={t('editor.name.edit')} side="bottom">
      <button ref={buttonRef} type="button" className="ed-name" onClick={() => setEditing(true)} aria-label={t('editor.name.editLabel', { name })}>
        <span className="ed-name__text truncate">{name}</span>
        <Pencil className="ed-name__icon" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

function SaveStatus() {
  const t = useT();
  const status = useEditor((s) => s.saveStatus);
  const label = status === 'saving' ? t('editor.save.saving') : status === 'error' ? t('editor.save.error') : t('editor.save.saved');
  const hint = status === 'error' ? t('editor.save.errorHint') : t('editor.save.savedHint');
  return (
    <Tooltip content={hint} side="bottom">
      <span className={cx('ed-save', `ed-save--${status}`)} role="status" aria-live="polite" tabIndex={0}>
        {status !== 'error' && <span className="ed-save__dot" aria-hidden="true" />}
        {status === 'error' && <CircleAlert className="ed-save__icon" aria-hidden="true" />}
        <span className="ed-save__label">{label}</span>
      </span>
    </Tooltip>
  );
}

