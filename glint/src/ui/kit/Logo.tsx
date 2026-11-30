/**
 * Glint logo: a viewfinder — four corner brackets framing a solid REC-red dot — plus the lowercase
 * wordmark "glint" (Onest 600). No gradient, no sparkle. Same mark as public/favicon.svg.
 * Brackets and wordmark take `currentColor` (the scope's text color); the dot is always --rec.
 */
import { cx } from './utils';

export interface LogoProps {
  /** Mark size in px (default 28). The wordmark scales with it. */
  size?: number;
  /** Show the "glint" wordmark next to the mark. */
  wordmark?: boolean;
  /** The REC dot blinks like a tally light (recording / loading states). Respects reduced motion. */
  animated?: boolean;
  /** Accessible name (default "Glint"). */
  title?: string;
  className?: string;
}

/** Corner brackets on a 32-unit grid, stroke 2 (DESIGN.md: "stroke 2 at 32 px"). */
const LOGO_BRACKETS = 'M3 10V3h7M22 3h7v7M29 22v7h-7M10 29H3v-7';

export function Logo({ size = 28, wordmark = false, animated = false, title = 'Glint', className }: LogoProps) {
  return (
    <span
      className={cx('g-logo', animated && 'g-logo--animated', className)}
      role="img"
      aria-label={title}
      style={{ ['--g-logo-size' as string]: `${size}px` }}
    >
      <svg className="g-logo__mark" width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d={LOGO_BRACKETS} stroke="currentColor" strokeWidth="2" strokeLinecap="square" />
        <circle className="g-logo__dot" cx="16" cy="16" r="4.5" />
      </svg>
      {wordmark && (
        <span className="g-logo__word" aria-hidden="true">
          glint
        </span>
      )}
    </span>
  );
}
