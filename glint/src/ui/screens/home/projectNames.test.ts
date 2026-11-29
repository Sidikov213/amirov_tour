import { describe, expect, it } from 'vitest';
import { copyName, stripCopySuffix } from './projectNames';

const en = (base: string, n: number) => (n === 1 ? `${base} (copy)` : `${base} (copy ${n})`);

describe('stripCopySuffix', () => {
  it('returns the original name of a copy in any UI language', () => {
    expect(stripCopySuffix('Demo (copy)')).toBe('Demo');
    expect(stripCopySuffix('Demo (copy 12)')).toBe('Demo');
    expect(stripCopySuffix('Демо (копия)')).toBe('Демо');
    expect(stripCopySuffix('Демо (копия 3)')).toBe('Демо');
    expect(stripCopySuffix('Demo (copy) (copy)')).toBe('Demo');
  });

  it('leaves other names alone', () => {
    expect(stripCopySuffix('Demo')).toBe('Demo');
    expect(stripCopySuffix('Recording · Nov 29, 22:30')).toBe('Recording · Nov 29, 22:30');
    expect(stripCopySuffix('(copy)')).toBe('(copy)');
    expect(stripCopySuffix('Demo (copy')).toBe('Demo (copy');
  });
});

describe('copyName', () => {
  it('numbers copies instead of stacking suffixes', () => {
    expect(copyName('Demo', new Set(['Demo']), en)).toBe('Demo (copy)');
    expect(copyName('Demo', new Set(['Demo', 'Demo (copy)']), en)).toBe('Demo (copy 2)');
    expect(copyName('Demo (copy)', new Set(['Demo', 'Demo (copy)']), en)).toBe('Demo (copy 2)');
    expect(copyName('Demo (copy 2)', new Set(['Demo', 'Demo (copy)', 'Demo (copy 2)']), en)).toBe('Demo (copy 3)');
  });

  it('reuses a free number', () => {
    expect(copyName('Demo (copy 3)', new Set(['Demo (copy 3)']), en)).toBe('Demo (copy)');
  });
});
