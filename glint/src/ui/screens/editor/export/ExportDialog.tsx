/** OWNER: agent "export-ui" (Phase 2). */
export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <div onClick={onClose}>Export</div>;
}
