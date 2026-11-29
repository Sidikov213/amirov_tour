import { describe, it, expect } from 'vitest';
import { computeVideoBitrate } from '../../src/recorder/recorder';

describe('computeVideoBitrate', () => {
  it('is ~12 Mbps for high 1080p30', () => {
    expect(computeVideoBitrate(1920, 1080, 30, 'high')).toBe(12_000_000);
  });
  it('standard is half', () => {
    expect(computeVideoBitrate(1920, 1080, 30, 'standard')).toBe(6_000_000);
  });
  it('clamps to 4..40 Mbps', () => {
    expect(computeVideoBitrate(320, 240, 30, 'standard')).toBe(4_000_000);
    expect(computeVideoBitrate(7680, 4320, 60, 'high')).toBe(40_000_000);
  });
  it('handles zero sizes', () => {
    expect(computeVideoBitrate(0, 0, 0, 'high')).toBeGreaterThanOrEqual(4_000_000);
  });
});
