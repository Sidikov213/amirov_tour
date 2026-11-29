/** Shared behaviour of anchored, dismissable layers (Popover, Menu). */
import type { RefObject } from 'react';
import { useFloating, useLayer, usePresence, type FloatingOptions } from './hooks';

export type CloseReason = 'escape' | 'outside' | 'select' | 'trigger' | 'tab';

export interface DismissableFloatingArgs {
  open: boolean;
  onClose: (reason: CloseReason) => void;
  getAnchor: () => Element | null;
  floatRef: RefObject<HTMLElement | null>;
  placement: FloatingOptions;
  closeOnOutside?: boolean;
}

/** Presence + positioning + Escape/outside dismissal for an anchored layer. */
export function useDismissableFloating({
  open,
  onClose,
  getAnchor,
  floatRef,
  placement,
  closeOnOutside = true,
}: DismissableFloatingArgs): { mounted: boolean; closing: boolean } {
  const presence = usePresence(open, 140);
  useFloating(presence.mounted, getAnchor, floatRef, placement);
  useLayer(open, {
    getElements: () => [floatRef.current, getAnchor()],
    onEscape: () => onClose('escape'),
    onOutsidePress: closeOnOutside ? () => onClose('outside') : undefined,
  });
  return presence;
}
