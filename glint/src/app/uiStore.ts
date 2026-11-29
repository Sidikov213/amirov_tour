/**
 * UI-only editor state (not persisted, not part of undo history).
 */
import { create } from 'zustand';

export type InspectorTab = 'background' | 'frame' | 'camera' | 'webcam' | 'text' | 'audio' | 'selection';

export interface EditorUIState {
  inspectorTab: InspectorTab;
  exportOpen: boolean;
  /** Crop editing overlay visible in the preview. */
  cropMode: boolean;
  shortcutsOpen: boolean;
  setInspectorTab(tab: InspectorTab): void;
  setExportOpen(open: boolean): void;
  setCropMode(on: boolean): void;
  setShortcutsOpen(open: boolean): void;
}

export const useEditorUI = create<EditorUIState>((set) => ({
  inspectorTab: 'background',
  exportOpen: false,
  cropMode: false,
  shortcutsOpen: false,
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  setExportOpen: (exportOpen) => set({ exportOpen }),
  setCropMode: (cropMode) => set({ cropMode }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
}));
