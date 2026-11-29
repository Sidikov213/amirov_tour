/** Glint logo: four-point sparkle in the glint gradient inside a rounded dark square (= public/favicon.svg). */
import { useId } from 'react';
import { cx } from './utils';

export interface LogoProps {
  /** Mark size in px (default 28). The wordmark scales with it. */
  size?: number;
  /** Show the "Glint" wordmark next to the mark. */
  wordmark?: boolean;
  /** Gentle twinkle (splash / loading states). Respects reduced motion. */
  animated?: boolean;
  /** Accessible name (default "Glint"). */
  title?: string;
  className?: string;
}

export function Logo({ size = 28, wordmark = false, animated = false, title = 'Glint', className }: LogoProps) {
  const id = useId();
  const grad = `${id}-grad`;
  const glow = `${id}-glow`;
  return (
    <span
      className={cx('g-logo', animated && 'g-logo--animated', className)}
      role="img"
      aria-label={title}
      style={{ ['--g-logo-size' as string]: `${size}px` }}
    >
      <svg className="g-logo__mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffd36e" />
            <stop offset=".5" stopColor="#ff7a59" />
            <stop offset="1" stopColor="#b45cff" />
          </linearGradient>
          <radialGradient id={glow} cx=".5" cy=".42" r=".55">
            <stop offset="0" stopColor="#ff7a59" stopOpacity=".28" />
            <stop offset="1" stopColor="#ff7a59" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill="#0b0b10" />
        <rect width="64" height="64" rx="16" fill={`url(#${glow})`} />
        <rect x=".5" y=".5" width="63" height="63" rx="15.5" fill="none" stroke="#fff" strokeOpacity=".09" />
        <g className="g-logo__spark">
          <path
            d="M32 10c1.6 10.6 6.4 15.4 17 17-10.6 1.6-15.4 6.4-17 17-1.6-10.6-6.4-15.4-17-17 10.6-1.6 15.4-6.4 17-17z"
            fill={`url(#${grad})`}
          />
        </g>
        <circle className="g-logo__dot" cx="47" cy="47" r="4" fill="#ffd36e" />
      </svg>
      {wordmark && (
        <span className="g-logo__word" aria-hidden="true">
          Glint
        </span>
      )}
    </span>
  );
}
