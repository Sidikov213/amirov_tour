/**
 * Dropzone: highlights while files are dragged over it and reports dropped files (filtered by
 * `accept`). `global` listens on the whole window and shows a full-screen overlay instead.
 * `clickable` also opens the file picker on click / Enter / Space.
 */
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Upload } from 'lucide-react';
import { useT } from '../../i18n';
import { Portal } from './Portal';
import { useLatest } from './hooks';
import { toast } from './Toast';
import { cx, fileMatchesAccept } from './utils';

export interface DropzoneState {
  dragging: boolean;
  /** Opens the native file picker. */
  open: () => void;
}

export interface DropzoneProps {
  onFiles: (files: File[]) => void;
  /** Called with files that did not match `accept`. Default: a warning toast. */
  onReject?: (files: File[]) => void;
  /** Same syntax as <input accept>: "video/*,image/*,.webm". */
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  clickable?: boolean;
  /** Listen for drags anywhere in the window (editor / home). */
  global?: boolean;
  /** Text in the drag overlay (default: "Drop files to import"). */
  overlayLabel?: ReactNode;
  children?: ReactNode | ((state: DropzoneState) => ReactNode);
  'aria-label'?: string;
  className?: string;
}

function hasFiles(e: { dataTransfer: DataTransfer | null }): boolean {
  const types = e.dataTransfer?.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i++) if (types[i] === 'Files') return true;
  return false;
}

export function Dropzone({
  onFiles,
  onReject,
  accept,
  multiple = true,
  disabled,
  clickable,
  global,
  overlayLabel,
  children,
  'aria-label': ariaLabel,
  className,
}: DropzoneProps) {
  const t = useT();
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const handlers = useLatest({ onFiles, onReject, accept, multiple, disabled, t });

  const deliver = (list: FileList | null | undefined) => {
    const h = handlers.current;
    if (!list || !list.length || h.disabled) return;
    let files = Array.from(list);
    if (!h.multiple) files = files.slice(0, 1);
    const ok = files.filter((f) => fileMatchesAccept(f, h.accept));
    const bad = files.filter((f) => !fileMatchesAccept(f, h.accept));
    if (ok.length) h.onFiles(ok);
    if (bad.length) {
      if (h.onReject) h.onReject(bad);
      else toast.warning(h.t('common.unsupportedFile'), { description: bad.map((f) => f.name).join(', ') });
    }
  };
  const deliverRef = useLatest(deliver);

  // Window-level listeners for `global` mode. Enter/leave are counted because they also fire when the
  // pointer crosses child elements; relatedTarget === null means the drag left the window.
  useEffect(() => {
    if (!global || disabled) return;
    const onEnter = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setDragging(true);
    };
    const onOver = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0 || e.relatedTarget === null) {
        depth.current = 0;
        setDragging(false);
      }
    };
    const onDrop = (e: globalThis.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setDragging(false);
      deliverRef.current(e.dataTransfer?.files);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
      depth.current = 0;
      setDragging(false);
    };
  }, [global, disabled, deliverRef]);

  // A local zone takes precedence over a page-level `global` one: stop propagation so the window
  // listeners neither show the full-screen overlay nor import the same files a second time.
  const local = !global && !disabled;
  const onDragEnter = (e: DragEvent) => {
    if (!local || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    depth.current++;
    setDragging(true);
  };
  const onDragOver = (e: DragEvent) => {
    if (!local || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e: DragEvent) => {
    if (!local || !hasFiles(e)) return;
    e.stopPropagation();
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    if (!local || !hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    depth.current = 0;
    setDragging(false);
    deliver(e.dataTransfer.files);
  };

  const open = () => {
    if (!disabled) inputRef.current?.click();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!clickable || e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      open();
    }
  };

  const content = typeof children === 'function' ? children({ dragging, open }) : children;

  return (
    <div
      className={cx('g-dropzone', clickable && 'is-clickable', dragging && !global && 'is-dragging', disabled && 'is-disabled', className)}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable && !disabled ? 0 : undefined}
      aria-label={ariaLabel}
      aria-disabled={disabled || undefined}
      onClick={clickable ? (e) => {
        if (e.target === inputRef.current) return;
        open();
      } : undefined}
      onKeyDown={onKeyDown}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      data-dragging={dragging || undefined}
    >
      {content}
      <input
        ref={inputRef}
        type="file"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          deliver(e.target.files);
          e.target.value = '';
        }}
      />
      {global && dragging && (
        <Portal>
          <div className="g-drop-overlay" aria-hidden="true">
            <div className="g-drop-overlay__card">
              <span className="g-drop-overlay__icon">
                <Upload size={22} />
              </span>
              <span>{overlayLabel ?? t('common.dropFiles')}</span>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
