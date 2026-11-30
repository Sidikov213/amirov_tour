/** Recording HUD (in-page) + the floating Picture-in-Picture control bar. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, Pause, PictureInPicture2, Play, Square, Trash2, TriangleAlert } from 'lucide-react';
import { Button, Modal } from '../../kit';
import { t, useT } from '../../../i18n';
import type { RecorderState, ScreenRecorder } from '../../../recorder/recorder';
import { formatTimer, warningKey } from './options';
import { useElapsed, useLevelRef, useSrcObject } from './hooks';

export interface HudActions {
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onDiscard: () => void;
}

function Timer({ rec, className }: { rec: ScreenRecorder; className?: string }) {
  const t = useT();
  const elapsed = useElapsed(rec);
  return (
    <span className={`rec-timer tabular ${className ?? ''}`} role="timer" aria-label={t('recorder.hudTime')}>
      {formatTimer(elapsed)}
    </span>
  );
}

function RecDot({ paused }: { paused: boolean }) {
  return <span className={`rec-dot${paused ? ' is-paused' : ''}`} aria-hidden="true" />;
}

interface HudProps extends HudActions {
  rec: ScreenRecorder;
  state: RecorderState;
  showMic: boolean;
  pipSupported: boolean;
  pipOpen: boolean;
  onTogglePip: () => void;
}

export function RecordingHud({ rec, state, showMic, pipSupported, pipOpen, onTogglePip, ...actions }: HudProps) {
  const t = useT();
  const paused = state === 'paused';
  const [confirm, setConfirm] = useState(false);
  const screenRef = useSrcObject(rec.screenStream);
  const camRef = useSrcObject(rec.webcamStream);
  const levelRef = useLevelRef(rec);
  const warnings = rec.warnings;

  return (
    <main className="rec-hud">
      <div className="rec-hud__card">
        <div className="rec-hud__screen" aria-label={t('recorder.hudLiveLabel')}>
          <video ref={screenRef} muted playsInline autoPlay className="rec-hud__video" />
          {rec.webcamStream && (
            <div className="rec-hud__bubble">
              <video ref={camRef} muted playsInline autoPlay aria-label={t('recorder.webcamBubble')} />
            </div>
          )}
          {/* While paused the dimmed overlay carries the status; the corner pill would only sit blurred under it. */}
          {paused ? (
            <div className="rec-hud__paused">{t('recorder.hudPaused')}</div>
          ) : (
            <span className="rec-hud__live">
              <RecDot paused={false} />
              {t('recorder.hudRecording')}
            </span>
          )}
        </div>

        <div className="rec-hud__bar">
          <div className="rec-hud__time">
            <RecDot paused={paused} />
            <Timer rec={rec} />
          </div>
          {showMic && (
            <div className="rec-hud__mic" aria-hidden="true">
              <Mic size={14} />
              <div className="rec-meter rec-meter--sm">
                <div className="rec-meter__fill" ref={levelRef} />
              </div>
            </div>
          )}
          <div className="rec-hud__actions">
            <Button variant="ghost" icon={<Trash2 size={16} />} onClick={() => setConfirm(true)} className="rec-hud__discard">
              {t('recorder.discard')}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              icon={paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
              onClick={paused ? actions.onResume : actions.onPause}
            >
              {paused ? t('recorder.resume') : t('recorder.pause')}
            </Button>
            <Button variant="primary" size="lg" className="rec-stopbtn" icon={<Square size={14} fill="currentColor" />} onClick={actions.onStop}>
              {t('recorder.stop')}
            </Button>
          </div>
        </div>
      </div>

      <p className="rec-hud__tip">{t('recorder.hudTip')}</p>

      {pipSupported && (
        <div className="rec-hud__pip">
          <Button variant="ghost" size="sm" icon={<PictureInPicture2 size={14} />} onClick={onTogglePip}>
            {pipOpen ? t('recorder.popOutClose') : t('recorder.popOut')}
          </Button>
          {!pipOpen && <span className="text-3">{t('recorder.popOutHint')}</span>}
        </div>
      )}

      {warnings.length > 0 && (
        <ul className="rec-hud__warnings">
          {warnings.map((w, i) => {
            const { key, params } = warningKey(w);
            return (
              <li key={i} className="rec-note">
                <TriangleAlert size={14} aria-hidden="true" />
                <span>{t(key, params)}</span>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        size="sm"
        title={t('recorder.discardTitle')}
        description={t('recorder.discardBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)} data-autofocus>
              {t('recorder.discardKeep')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirm(false);
                actions.onDiscard();
              }}
            >
              {t('recorder.discardConfirm')}
            </Button>
          </>
        }
      />
    </main>
  );
}

// ---------------------------------------------------------------------------
// Picture-in-Picture floating controls
// ---------------------------------------------------------------------------

type DocPip = {
  requestWindow(o?: { width?: number; height?: number; disallowReturnToOpener?: boolean }): Promise<Window>;
  window: Window | null;
};

export function pipApi(): DocPip | null {
  const p = (window as unknown as { documentPictureInPicture?: DocPip }).documentPictureInPicture;
  return p && typeof p.requestWindow === 'function' ? p : null;
}

function copyStyles(from: Document, to: Document): void {
  to.documentElement.lang = from.documentElement.lang;
  const theme = from.documentElement.getAttribute('data-theme');
  if (theme) to.documentElement.setAttribute('data-theme', theme);
  for (const node of Array.from(from.head.querySelectorAll('style, link[rel="stylesheet"]'))) {
    const clone = node.cloneNode(true) as HTMLElement;
    if (clone instanceof HTMLLinkElement) clone.href = (node as HTMLLinkElement).href; // absolute URL
    to.head.appendChild(clone);
  }
}

/** Opens (and tracks) the document-PiP window. `open()` must be called from a user gesture. */
export function usePip(onClosed: () => void) {
  const [win, setWin] = useState<Window | null>(null);
  const winRef = useRef<Window | null>(null);
  const closedRef = useRef(onClosed);
  closedRef.current = onClosed;
  const supported = pipApi() !== null;

  const open = useCallback(async (): Promise<void> => {
    const api = pipApi();
    if (!api || winRef.current) return;
    try {
      const w = await api.requestWindow({ width: 320, height: 92 });
      winRef.current = w;
      copyStyles(document, w.document);
      w.document.title = t('recorder.pipTitle');
      w.document.body.className = 'rec-pip-body';
      w.addEventListener('pagehide', () => {
        if (winRef.current === w) winRef.current = null;
        setWin((cur) => (cur === w ? null : cur));
        closedRef.current();
      });
      setWin(w);
    } catch {
      /* needs a user gesture / blocked: the in-page "Pop out" button remains available */
    }
  }, []);

  const close = useCallback(() => {
    const w = winRef.current;
    winRef.current = null;
    setWin(null);
    try {
      w?.close();
    } catch {
      /* already closed */
    }
  }, []);
  return { supported, win, open, close };
}

export function PipPortal({ win, rec, state, actions }: { win: Window; rec: ScreenRecorder; state: RecorderState; actions: HudActions }) {
  return createPortal(<PipControls rec={rec} state={state} actions={actions} />, win.document.body);
}

function PipControls({ rec, state, actions }: { rec: ScreenRecorder; state: RecorderState; actions: HudActions }) {
  const t = useT();
  const [n, setN] = useState(0);
  useEffect(() => rec.on('countdown', setN), [rec]);
  if (state === 'recording' || state === 'paused') {
    const paused = state === 'paused';
    return (
      <div className="rec-pip">
        <div className="rec-pip__time">
          <RecDot paused={paused} />
          <Timer rec={rec} />
        </div>
        <div className="rec-pip__actions">
          <Button
            variant="secondary"
            icon={paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
            onClick={paused ? actions.onResume : actions.onPause}
            aria-label={paused ? t('recorder.resume') : t('recorder.pause')}
          />
          <Button variant="primary" className="rec-stopbtn" icon={<Square size={13} fill="currentColor" />} onClick={actions.onStop}>
            {t('recorder.stop')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="rec-pip rec-pip--idle">
      {state === 'countdown' && n > 0 ? <span className="rec-pip__count">{n}</span> : null}
      <span className="rec-pip__msg">{state === 'countdown' ? t('recorder.countdownTitle') : state === 'stopping' || state === 'done' ? t('recorder.processingFinishing') : t('recorder.pipPrompt')}</span>
    </div>
  );
}
