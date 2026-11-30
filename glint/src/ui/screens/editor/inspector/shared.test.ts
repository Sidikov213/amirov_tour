import { afterEach, describe, expect, it } from 'vitest';
import { formatBytes, setLocale } from '../../../../i18n';
import type { Clip } from '../../../../core/types';
import { num, plural, times, zoomOutputRange } from './shared';

const clip = (id: string, sourceStart: number, sourceEnd: number, speed = 1): Clip => ({ id, sourceStart, sourceEnd, speed });

afterEach(() => setLocale('en'));

describe('zoomOutputRange', () => {
  it('reports a zoom in output time, so a 2x clip halves its length', () => {
    const clips = [clip('a', 0, 3), clip('b', 3, 10, 2)];
    const r = zoomOutputRange(clips, { start: 3, end: 6.09 });
    expect(r?.start).toBeCloseTo(3);
    expect((r?.end ?? 0) - (r?.start ?? 0)).toBeCloseTo(1.545);
  });

  it('starts at the first kept moment when the zoom begins inside a cut', () => {
    const clips = [clip('a', 0, 2), clip('b', 4, 10)];
    const r = zoomOutputRange(clips, { start: 3, end: 5 });
    expect(r?.start).toBeCloseTo(2);
    expect(r?.end).toBeCloseTo(3);
  });

  it('is null for a zoom that lies entirely in a cut-out part', () => {
    expect(zoomOutputRange([clip('a', 0, 2), clip('b', 4, 10)], { start: 2.2, end: 3.8 })).toBeNull();
  });
});

describe('locale numbers', () => {
  it('rounds to the requested precision with the locale separator', () => {
    expect(times(2.06)).toBe('2.1×');
    expect(num(4, 1, 1)).toBe('4.0');
    setLocale('ru');
    expect(times(2.06)).toBe('2,1×');
    expect(times(0.25, 2)).toBe('0,25×');
    expect(num(1.545, 1, 1)).toBe('1,5');
  });

  it('localizes export byte sizes', () => {
    expect(formatBytes(1.8 * 1024 * 1024)).toBe('1.8\u00a0MB');
    setLocale('ru');
    expect(formatBytes(1.8 * 1024 * 1024)).toBe('1,8\u00a0МБ');
  });
});

describe('plural', () => {
  it('picks the plural form for the locale', () => {
    expect(plural('inspector.camera.onTimeline', 1)).toBe('1 auto zoom on the timeline');
    expect(plural('inspector.camera.onTimeline', 3)).toBe('3 auto zooms on the timeline');
    setLocale('ru');
    // Russian strings carry no-break spaces after numbers and short prepositions (i18n typograph).
    expect(plural('inspector.camera.onTimeline', 1)).toBe('1\u00a0автозум на\u00a0таймлайне');
    expect(plural('inspector.camera.onTimeline', 3)).toBe('3\u00a0автозума на\u00a0таймлайне');
    expect(plural('inspector.camera.onTimeline', 5)).toBe('5\u00a0автозумов на\u00a0таймлайне');
  });
});
