/**
 * OWNER: agent "analysis" (Phase 1).
 * Module Web Worker running motion sampling off the main thread (see sampler.ts for the protocol types).
 *
 *   → { type: 'plan', blob, sampleFps, keyframeProbeMinSpan }   ← { type: 'plan', plan }
 *   → { type: 'run', blob, job }                          ← { type: 'progress', done }* then { type: 'result', result }
 *   ← { type: 'error', error }  — error.code 'environment' means "this worker can't do it, use the main thread".
 *
 * One request at a time; the driver aborts by terminating the worker.
 */
import { MediaFileError } from '../media/errors';
import { planSampling, runSampling, serializeError, type WorkerRequest, type WorkerResponse } from './sampler';

/** The bits of DedicatedWorkerGlobalScope we use (the project compiles against the DOM lib only). */
interface WorkerScope {
  postMessage(message: WorkerResponse): void;
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
}

const scope = self as unknown as WorkerScope;
/** Minimum interval between progress messages (ms). */
const PROGRESS_INTERVAL = 80;

function assertEnvironment(): void {
  if (typeof OffscreenCanvas === 'undefined') throw new MediaFileError('environment', 'OffscreenCanvas is not available in workers.');
  if (typeof VideoDecoder === 'undefined') throw new MediaFileError('environment', 'WebCodecs is not available in workers.');
}

async function handle(req: WorkerRequest): Promise<void> {
  try {
    assertEnvironment();
    if (req.type === 'plan') {
      scope.postMessage({ type: 'plan', plan: await planSampling(req.blob, req.sampleFps, req.keyframeProbeMinSpan) });
      return;
    }
    let last = 0;
    const result = await runSampling(req.blob, req.job, {
      onSample: (done) => {
        const now = performance.now();
        if (now - last >= PROGRESS_INTERVAL) {
          last = now;
          scope.postMessage({ type: 'progress', done });
        }
      },
    });
    scope.postMessage({ type: 'result', result });
  } catch (e) {
    scope.postMessage({ type: 'error', error: serializeError(e) });
  }
}

scope.onmessage = (e) => {
  void handle(e.data);
};
