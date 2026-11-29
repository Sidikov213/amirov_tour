/**
 * OWNER: agent "analysis" (Phase 1).
 * Drives motion analysis over a real video file using mediabunny (CanvasSink at low resolution),
 * ideally inside a Web Worker (autozoom.worker.ts) so the UI stays responsive.
 */
import type { ActivitySample, AutoZoomOptions, Rect, Seconds, ZoomSegment } from '../types';

export interface AnalyzeOptions {
  /** Samples per second (default 6). */
  sampleFps?: number;
  /** Analysis width in px (default 160). */
  width?: number;
  /** Normalized crop applied before analysis (results are in content space). */
  crop?: Rect | null;
  signal?: AbortSignal;
  onProgress?: (p: number) => void;
}

export async function analyzeActivity(video: Blob, opts?: AnalyzeOptions): Promise<ActivitySample[]> { void video; void opts; throw new Error('TODO'); }

/** analyzeActivity + detectZooms. */
export async function autoZoom(video: Blob, duration: Seconds, opts?: AnalyzeOptions & AutoZoomOptions): Promise<ZoomSegment[]> {
  void video; void duration; void opts; throw new Error('TODO');
}
