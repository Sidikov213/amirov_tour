import { describe, expect, it } from 'vitest';
import { projectNameFromFileName } from '../../src/core/fileName';

describe('projectNameFromFileName', () => {
  it('uses the file name without its extension', () => {
    expect(projectNameFromFileName('screen.mp4')).toBe('screen');
    expect(projectNameFromFileName('  Product   demo v2.final.webm ')).toBe('Product demo v2.final');
    expect(projectNameFromFileName('Screenshot 2026-11-29 at 16.39.12.png')).toBe('Screenshot 2026-11-29 at 16.39.12');
  });

  it('ignores generic or empty names', () => {
    for (const n of ['image.png', 'blob', 'Image (2).png', 'untitled.webm', '.mp4', '', undefined, null]) {
      expect(projectNameFromFileName(n)).toBeNull();
    }
  });

  it('caps long names without splitting characters', () => {
    const name = projectNameFromFileName('😀'.repeat(100) + '.mp4')!;
    expect(Array.from(name)).toHaveLength(80);
    expect(name.endsWith('…')).toBe(true);
    expect(name.includes('�')).toBe(false);
  });
});
