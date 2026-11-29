import { useEffect, useRef, useState } from 'react';
import type { RecorderState, ScreenRecorder } from '../../../recorder/recorder';

/** Mirrors the recorder state machine into React state. */
export function useRecorderState(rec: ScreenRecorder): RecorderState {
  const [state, setState] = useState<RecorderState>(rec.state);
  useEffect(() => {
    setState(rec.state);
    return rec.on('state', setState);
  }, [rec]);
  return state;
}

/** Elapsed seconds (re-renders ~4x/s; use only in small components). */
export function useElapsed(rec: ScreenRecorder): number {
  const [t, setT] = useState(0);
  useEffect(() => rec.on('tick', setT), [rec]);
  return t;
}

/** Drives a level-meter element's CSS var without React re-renders. */
export function useLevelRef(rec: ScreenRecorder) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      rec.on('level', (v) => {
        ref.current?.style.setProperty('--lvl', String(v));
      }),
    [rec],
  );
  return ref;
}

/** Live microphone level for the setup screen (own stream; independent from the recorder). */
export function useMicMeter(enabled: boolean, deviceId: string | undefined, onFail: (name: string) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let raf = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId ? { deviceId: { ideal: deviceId } } : true,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        ctx = new Ctx();
        void ctx.resume().catch(() => undefined);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Float32Array(analyser.fftSize);
        let smooth = 0;
        const loop = () => {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          const db = rms > 1e-5 ? 20 * Math.log10(rms) : -100;
          const raw = Math.min(1, Math.max(0, (db + 60) / 54));
          smooth = raw > smooth ? raw : smooth * 0.85 + raw * 0.15;
          ref.current?.style.setProperty('--lvl', String(smooth));
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch (e) {
        if (!cancelled) failRef.current(e instanceof DOMException ? e.name : 'Error');
      }
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
      ref.current?.style.setProperty('--lvl', '0');
    };
  }, [enabled, deviceId]);
  return ref;
}

/** Attach a MediaStream to a <video> element. */
export function useSrcObject(stream: MediaStream | null | undefined) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.srcObject = stream ?? null;
    if (stream) void v.play().catch(() => undefined);
    return () => {
      v.srcObject = null;
    };
  }, [stream]);
  return ref;
}
