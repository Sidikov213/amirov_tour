import { describe, expect, it } from 'vitest';
import { timecode, zoomText } from './timecode';

describe('hero monitor readouts', () => {
  it('formats loop time as HH:MM:SS:FF at the engine frame rate', () => {
    expect(timecode(0, 30)).toBe('00:00:00:00');
    expect(timecode(7.49, 30)).toBe('00:00:07:14');
    expect(timecode(12.999, 30)).toBe('00:00:12:29');
    expect(timecode(3725.5, 24)).toBe('01:02:05:12');
  });
  it('never shows a frame number outside the rate or a negative time', () => {
    expect(timecode(-3, 30)).toBe('00:00:00:00');
    expect(timecode(Number.NaN, 30)).toBe('00:00:00:00');
    expect(timecode(1.99999, 24)).toBe('00:00:01:23');
  });
  it('rounds zoom to one decimal', () => {
    expect(zoomText(1)).toBe('1.0×');
    expect(zoomText(1.849)).toBe('1.8×');
    expect(zoomText(1.96)).toBe('2.0×');
    expect(zoomText(Number.NaN)).toBe('1.0×');
  });
});
