/** Setup card: the result's default look drawn by the real compositor (left) + recording options (right). */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Camera, CameraOff, Mic, MonitorSpeaker, TriangleAlert } from 'lucide-react';
import { Kbd, Segmented, Select, Switch } from '../../kit';
import { tOr, useT } from '../../../i18n';
import { Compositor, computeLayout } from '../../../core/render/compositor';
import { IDENTITY_CAMERA } from '../../../core/camera';
import { DEFAULT_BACKGROUND_PRESET_ID, defaultSettings } from '../../../core/defaults';
import { listDevices, type DeviceList, type RecorderOptions, type ScreenRecorder } from '../../../recorder/recorder';
import { useMicMeter, useSrcObject } from './hooks';

interface SetupProps {
  rec: ScreenRecorder;
  options: RecorderOptions;
  onChange: (patch: Partial<RecorderOptions>) => void;
  /** True while the browser picker is open / countdown runs. */
  busy: boolean;
  /** The countdown is running (the screen has been picked). */
  counting?: boolean;
  onStart: () => void;
}

type Note = { kind: 'mic' | 'cam'; key: string };

export function SetupView({ rec, options, onChange, busy, counting, onStart }: SetupProps) {
  const t = useT();
  const [devices, setDevices] = useState<DeviceList>({ mics: [], cams: [] });
  const [notes, setNotes] = useState<Note[]>([]);
  const [camStream, setCamStream] = useState<MediaStream | null>(null);
  const [camState, setCamState] = useState<'off' | 'starting' | 'live' | 'error'>('off');

  const refreshDevices = useCallback(() => {
    void listDevices(false).then(setDevices).catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshDevices();
    const md = navigator.mediaDevices;
    md?.addEventListener?.('devicechange', refreshDevices);
    return () => md?.removeEventListener?.('devicechange', refreshDevices);
  }, [refreshDevices]);

  const setNote = (kind: Note['kind'], key: string | null) =>
    setNotes((n) => [...n.filter((x) => x.kind !== kind), ...(key ? [{ kind, key }] : [])]);

  // --- microphone: live meter (its permission prompt doubles as the device-label unlock) ---
  const meterRef = useMicMeter(options.mic, options.micDeviceId, (name) => {
    onChange({ mic: false });
    setNote('mic', name === 'NotAllowedError' || name === 'SecurityError' ? 'recorder.micDenied' : 'recorder.micUnavailable');
  });
  useEffect(() => {
    if (options.mic) {
      setNote('mic', null);
      const id = setTimeout(refreshDevices, 600); // labels appear once permission is granted
      return () => clearTimeout(id);
    }
  }, [options.mic, refreshDevices]);

  // --- camera: preview stream, handed over to the recorder on acquire() ---
  useEffect(() => {
    if (!options.webcam) {
      setCamState('off');
      setCamStream(null);
      return;
    }
    let cancelled = false;
    setCamState('starting');
    setNote('cam', null);
    rec
      .startCameraPreview(options.webcamDeviceId)
      .then((s) => {
        if (cancelled) {
          if (rec.state === 'idle') s.getTracks().forEach((tr) => tr.stop());
          return;
        }
        setCamStream(s);
        setCamState('live');
        refreshDevices();
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setCamState('error');
        setCamStream(null);
        const name = e instanceof DOMException ? e.name : '';
        setNote('cam', name === 'NotAllowedError' || name === 'SecurityError' ? 'recorder.camDenied' : 'recorder.camUnavailable');
        onChange({ webcam: false });
      });
    return () => {
      cancelled = true;
      rec.stopCameraPreview();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.webcam, options.webcamDeviceId, rec]);

  const deviceOptions = useMemo(() => {
    const build = (list: MediaDeviceInfo[], unnamed: string) => [
      { value: '', label: t('recorder.deviceDefault') },
      ...list
        .filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d, i) => ({ value: d.deviceId, label: d.label || t(unnamed, { n: i + 1 }) })),
    ];
    return { mics: build(devices.mics, 'recorder.deviceUnnamedMic'), cams: build(devices.cams, 'recorder.deviceUnnamedCam') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices, t]);

  const micNote = notes.find((n) => n.kind === 'mic');
  const camNote = notes.find((n) => n.kind === 'cam');

  return (
    <main className="rec-setup">
      <header className="rec-setup__head">
        <h1 className="rec-setup__title">{t('recorder.title')}</h1>
        <p className="rec-setup__sub">{t('recorder.subtitle')}</p>
      </header>

      <div className="rec-setup__grid">
        <section className="rec-preview" aria-label={t('recorder.previewLabel')}>
          <div className="rec-monitor">
            <span className="rec-monitor__mark rec-monitor__mark--tl" aria-hidden="true" />
            <span className="rec-monitor__mark rec-monitor__mark--tr" aria-hidden="true" />
            <span className="rec-monitor__mark rec-monitor__mark--bl" aria-hidden="true" />
            <span className="rec-monitor__mark rec-monitor__mark--br" aria-hidden="true" />
            <PreviewStage camStream={camStream} camState={camState} webcam={options.webcam} />
          </div>
          <p className="rec-preview__meta">
            <span>
              {[
                t('recorder.fps', { n: options.frameRate }),
                t('recorder.meta.quality', { q: (options.quality === 'high' ? t('recorder.qualityHigh') : t('recorder.qualityStandard')).toLowerCase() }),
                options.mic ? t('recorder.meta.micOn') : t('recorder.meta.micOff'),
                options.webcam ? t('recorder.meta.camOn') : t('recorder.meta.camOff'),
                ...(options.systemAudio ? [t('recorder.systemAudio')] : []),
              ].join(' · ')}
            </span>
            <span>{options.countdown > 0 ? t('recorder.meta.countdown', { n: options.countdown }) : t('recorder.meta.noCountdown')}</span>
          </p>
          <p className="rec-preview__hint">
            {t('recorder.previewHint', { bg: tOr(`inspector.bg.preset.${DEFAULT_BACKGROUND_PRESET_ID}`, 'Studio') })}
          </p>
        </section>

        <section className="rec-options" aria-label={t('recorder.options')}>
          <OptionRow
            icon={<Mic size={18} />}
            on={options.mic}
            label={t('recorder.mic')}
            hint={t('recorder.micHint')}
            checked={options.mic}
            onChange={(mic) => onChange({ mic })}
            disabled={busy}
          >
            <Select
              aria-label={t('recorder.micDevice')}
              fullWidth
              options={deviceOptions.mics}
              value={options.micDeviceId ?? ''}
              onChange={(v) => onChange({ micDeviceId: v || undefined })}
              disabled={busy}
            />
            <div className="rec-meter" role="meter" aria-label={t('recorder.micLevel')} aria-valuemin={0} aria-valuemax={1}>
              <div className="rec-meter__fill" ref={meterRef} />
            </div>
          </OptionRow>
          {micNote && <Note text={t(micNote.key)} />}

          <OptionRow
            icon={options.webcam ? <Camera size={18} /> : <CameraOff size={18} />}
            on={options.webcam}
            label={t('recorder.camera')}
            hint={t('recorder.cameraHint')}
            checked={options.webcam}
            onChange={(webcam) => onChange({ webcam })}
            disabled={busy}
          >
            <Select
              aria-label={t('recorder.cameraDevice')}
              fullWidth
              options={deviceOptions.cams}
              value={options.webcamDeviceId ?? ''}
              onChange={(v) => onChange({ webcamDeviceId: v || undefined })}
              disabled={busy}
            />
          </OptionRow>
          {camNote && <Note text={t(camNote.key)} />}

          <OptionRow
            icon={<MonitorSpeaker size={18} />}
            on={options.systemAudio}
            label={t('recorder.systemAudio')}
            hint={t('recorder.systemAudioHint')}
            checked={options.systemAudio}
            onChange={(systemAudio) => onChange({ systemAudio })}
            disabled={busy}
          />

          <div className="rec-settings">
            <SettingRow label={t('recorder.countdown')}>
              <Segmented
                aria-label={t('recorder.countdown')}
                value={options.countdown}
                onChange={(countdown) => onChange({ countdown })}
                disabled={busy}
                options={[
                  { value: 0, label: t('recorder.countdownOff') },
                  { value: 3, label: '3' },
                  { value: 5, label: '5' },
                  { value: 10, label: '10' },
                ]}
              />
            </SettingRow>
            <SettingRow label={t('recorder.quality')} title={t('recorder.qualityHint')}>
              <Segmented
                aria-label={t('recorder.quality')}
                value={options.quality}
                onChange={(quality) => onChange({ quality })}
                disabled={busy}
                options={[
                  { value: 'standard', label: t('recorder.qualityStandard') },
                  { value: 'high', label: t('recorder.qualityHigh') },
                ]}
              />
            </SettingRow>
            <SettingRow label={t('recorder.frameRate')}>
              <Segmented
                aria-label={t('recorder.frameRate')}
                value={options.frameRate}
                onChange={(frameRate) => onChange({ frameRate })}
                disabled={busy}
                options={[
                  { value: 30, label: t('recorder.fps', { n: 30 }) },
                  { value: 60, label: t('recorder.fps', { n: 60 }) },
                ]}
              />
            </SettingRow>
          </div>

          <div className="rec-start">
            <button type="button" className="rec-rec rec-start__btn" onClick={onStart} disabled={busy} aria-busy={busy || undefined}>
              <span className="rec-rec__disc" aria-hidden="true" />
              <span className="rec-rec__text">
                <span className="rec-rec__label">{counting ? t('recorder.startingCountdown') : busy ? t('recorder.starting') : t('recorder.start')}</span>
                <span className="rec-rec__key" aria-hidden="true">
                  <Kbd shortcut="Enter" size="sm" />
                </span>
              </span>
            </button>
            {/* Privacy is stated once per screen: the mono line in the top bar. */}
            <p className="rec-start__hint">{t('recorder.startHint')}</p>
          </div>
        </section>
      </div>
    </main>
  );
}

function OptionRow(props: {
  icon: ReactNode;
  on: boolean;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`rec-opt${props.on ? ' is-on' : ''}`}>
      <div className="rec-opt__top">
        <span className="rec-opt__icon" aria-hidden="true">
          {props.icon}
        </span>
        <Switch
          className="rec-opt__switch"
          checked={props.checked}
          onChange={props.onChange}
          disabled={props.disabled}
          label={props.label}
          description={props.hint}
        />
      </div>
      {props.on && props.children && <div className="rec-opt__body">{props.children}</div>}
    </div>
  );
}

function SettingRow({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <div className="rec-setting" title={title}>
      <span className="rec-setting__label">{label}</span>
      {children}
    </div>
  );
}

function Note({ text }: { text: string }) {
  return (
    <p className="rec-note" role="status">
      <TriangleAlert size={14} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}

/** Size of the stand-in screen (16:10, like most laptop screens). */
const SCREEN = { w: 1920, h: 1200 };

/**
 * The default look of a new project, drawn by the real compositor: the default background, padding,
 * corner radius and shadow around an empty screen card (the screen itself is picked in the next step).
 * Returns the card's content rect in % of the stage, for the label on it.
 */
function useResultBackdrop(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
  const [card, setCard] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !ctx) return;
    const compositor = new Compositor({ quality: 'preview' });
    const screen = document.createElement('canvas');
    screen.width = SCREEN.w;
    screen.height = SCREEN.h;
    const sctx = screen.getContext('2d');
    if (sctx) {
      sctx.fillStyle = '#2A2A2D';
      sctx.fillRect(0, 0, SCREEN.w, SCREEN.h);
    }
    const settings = defaultSettings('video');
    // The live camera bubble is the <video> on top; the watermark would be illegible at this size.
    settings.webcam = { ...settings.webcam, enabled: false };
    settings.watermark = false;
    const draw = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(16, Math.round(r.width * dpr));
      const h = Math.max(10, Math.round(r.height * dpr));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const layout = computeLayout(settings, SCREEN, { w, h });
      compositor.render(ctx, settings, { screen, screenSize: SCREEN }, { camera: IDENTITY_CAMERA, overlays: [], time: 0 }, layout);
      const c = layout.content;
      setCard({ left: (c.x / w) * 100, top: (c.y / h) * 100, width: (c.w / w) * 100, height: (c.h / h) * 100 });
    };
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    draw();
    return () => {
      ro.disconnect();
      compositor.dispose();
    };
  }, [canvasRef]);
  return card;
}

/** The result's default look with the live webcam bubble where it will land. */
function PreviewStage({ camStream, camState, webcam }: { camStream: MediaStream | null; camState: string; webcam: boolean }) {
  const t = useT();
  const videoRef = useSrcObject(camStream);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const card = useResultBackdrop(canvasRef);
  return (
    <div className="rec-stage">
      <canvas ref={canvasRef} className="rec-stage__canvas" aria-hidden="true" />
      {card && (
        <span
          className="rec-stage__screen"
          style={{ left: `${card.left}%`, top: `${card.top}%`, width: `${card.width}%`, height: `${card.height}%` }}
        >
          {t('recorder.previewScreen')}
        </span>
      )}
      <div className={`rec-bubble${webcam ? ' is-on' : ''}`} data-state={camState}>
        {webcam && camStream ? (
          <video ref={videoRef} muted playsInline autoPlay className="rec-bubble__video" />
        ) : (
          <span className="rec-bubble__empty">
            {webcam ? <Camera size={22} /> : <CameraOff size={22} />}
            <small>
              {webcam
                ? camState === 'error'
                  ? t('recorder.previewCameraError')
                  : t('recorder.previewCameraStarting')
                : t('recorder.previewCameraOff')}
            </small>
          </span>
        )}
      </div>
    </div>
  );
}
