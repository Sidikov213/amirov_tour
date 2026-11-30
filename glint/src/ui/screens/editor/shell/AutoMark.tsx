/**
 * The auto-zoom mark used across the editor (timeline, inspector, export): a viewfinder with a centre
 * cross — never a sparkle — optionally followed by the word "Auto". Styles: .ed-auto in editor.css.
 */
export function AutoGlyph({ size = 12, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="square"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1 4V1h3M8 1h3v3M11 8v3H8M4 11H1V8" />
      <path d="M6 4.25v3.5M4.25 6h3.5" />
    </svg>
  );
}

/** "⌖ Auto" tag for zooms that auto-zoom created. */
export function AutoBadge({ label, className }: { label: string; className?: string }) {
  return (
    <span className={className ? `ed-auto ${className}` : 'ed-auto'}>
      <AutoGlyph size={10} />
      {label}
    </span>
  );
}
