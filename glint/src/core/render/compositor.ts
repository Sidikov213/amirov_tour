/**
 * OWNER: agent "compositor" (Phase 1).
 * Canvas2D compositor shared by the live preview, image export and video export.
 * Must be deterministic and work with both CanvasRenderingContext2D and OffscreenCanvasRenderingContext2D
 * (export runs on OffscreenCanvas, possibly in a worker — never touch `document` here).
 */
import type { CameraState, Layout, Point, ProjectSettings, Rect, RenderSources, RenderState, Size } from '../types';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Output canvas size for the given settings.
 * - aspect 'auto' → aspect of the CROPPED source (+ room for padding & chrome so the card keeps the source aspect).
 * - otherwise the fixed ratio.
 * `shortSide` is the target length of the shorter side in px (e.g. 1080). Both dimensions are rounded to EVEN integers.
 */
export function getOutputSize(settings: ProjectSettings, screenSize: Size, shortSide: number): Size {
  void settings; void screenSize; void shortSide; throw new Error('TODO');
}

/** Card/content placement. The card is the largest rect of the content's aspect (+chrome bar) that fits inside output minus padding. */
export function computeLayout(settings: ProjectSettings, screenSize: Size, output: Size): Layout {
  void settings; void screenSize; void output; throw new Error('TODO');
}

/**
 * The on-screen transform of the card for a camera: the camera zooms into the content by scaling the
 * whole card around the focus so that viewportRect(camera) fills the card's content area.
 * Returns the content rectangle in output pixels after the camera transform (may extend beyond the canvas).
 */
export function cameraContentRect(layout: Layout, camera: CameraState): Rect { void layout; void camera; throw new Error('TODO'); }

/** Webcam bubble rect in output pixels (or null if webcam disabled/absent). */
export function webcamRect(settings: ProjectSettings, layout: Layout, camera: CameraState, hasWebcam: boolean): Rect | null {
  void settings; void layout; void camera; void hasWebcam; throw new Error('TODO');
}

/** Convert an output-pixel point to content space (0..1) under the given camera. null if outside the content. */
export function outputToContent(layout: Layout, camera: CameraState, p: Point): Point | null { void layout; void camera; void p; throw new Error('TODO'); }

export interface CompositorOptions {
  /** 'preview' may use cheaper shadows/blur; 'export' must be full quality. */
  quality?: 'preview' | 'export';
}

export class Compositor {
  constructor(opts?: CompositorOptions) { void opts; }
  /**
   * Draw one frame: background → shadow → card (chrome bar + rounded clipped content with camera transform)
   * → border → webcam bubble → text overlays → watermark.
   * Caches expensive layers (background, shadow sprite) keyed by settings + size.
   */
  render(ctx: Ctx2D, settings: ProjectSettings, sources: RenderSources, state: RenderState, layout: Layout): void {
    void ctx; void settings; void sources; void state; void layout; throw new Error('TODO');
  }
  /** Drop caches. */
  dispose(): void {}
}
