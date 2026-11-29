/**
 * Global stack of dismissable layers (modals, menus, popovers).
 *
 * One document-level listener handles Escape and outside presses for ALL layers and only ever
 * dismisses the TOPMOST one. Per-layer listeners would race: closing a menu inside a modal re-renders
 * synchronously between listeners, so the modal could see itself on top and close in the same click.
 */

export interface LayerConfig {
  /** Elements that count as "inside" (the floating panel and its anchor/trigger). */
  getElements: () => ReadonlyArray<Element | null | undefined>;
  onEscape?: () => void;
  onOutsidePress?: (e: PointerEvent) => void;
}

interface Layer extends LayerConfig {
  id: number;
}

const stack: Layer[] = [];
let nextId = 1;
let installed = false;

function topLayer(): Layer | undefined {
  return stack[stack.length - 1];
}

function isInside(layer: Layer, target: EventTarget | null): boolean {
  if (!(target instanceof Node)) return false;
  for (const el of layer.getElements()) {
    if (el && el.contains(target)) return true;
  }
  return false;
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.isComposing) return;
  const top = topLayer();
  if (!top?.onEscape) return;
  // The layer consumes Escape so editor-level shortcuts (deselect, stop playback) don't also fire.
  e.preventDefault();
  e.stopPropagation();
  top.onEscape();
}

function onPointerDown(e: PointerEvent): void {
  const top = topLayer();
  if (!top?.onOutsidePress) return;
  if (isInside(top, e.target)) return;
  top.onOutsidePress(e);
}

function install(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('pointerdown', onPointerDown, true);
}

/** Pushes a layer; returns a function that removes it. */
export function pushLayer(config: LayerConfig): () => void {
  install();
  const layer: Layer = { ...config, id: nextId++ };
  stack.push(layer);
  return () => {
    const i = stack.findIndex((l) => l.id === layer.id);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Number of open layers (e.g. the editor can skip its own Escape handling when > 0). */
export function openLayerCount(): number {
  return stack.length;
}
