import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampNum,
  cx,
  fileMatchesAccept,
  formatNumber,
  fractionOf,
  parseNumberInput,
  shortcutKeys,
  snapToStep,
  stepPrecision,
} from '../../src/ui/kit/utils';
import { computePlacement } from '../../src/ui/kit/position';
import {
  colorFormatOf,
  describeColor,
  displayColor,
  formatColor,
  parseColor,
  sameColor,
  toHex6,
} from '../../src/ui/kit/color';
import {
  dismissToast,
  getToasts,
  MAX_TOASTS,
  resetToasts,
  showToast,
  subscribeToasts,
  TOAST_EXIT_MS,
} from '../../src/ui/kit/toastStore';
import { openLayerCount, pushLayer } from '../../src/ui/kit/layers';
import common from '../../src/i18n/ns/common';
import { formatBytes, getLocale, setLocale, tOr } from '../../src/i18n';
import { nextRadioIndex, rovingTabIndex } from '../../src/ui/kit/roving';

describe('kit utils', () => {
  it('cx joins truthy classes', () => {
    expect(cx('a', false, undefined, null, 0, 'b', '')).toBe('a b');
    expect(cx()).toBe('');
  });

  it('clampNum handles NaN and inverted ranges', () => {
    expect(clampNum(5, 0, 3)).toBe(3);
    expect(clampNum(-1, 0, 3)).toBe(0);
    expect(clampNum(NaN, 1, 3)).toBe(1);
    expect(clampNum(2, 5, 1)).toBe(5);
    expect(clampNum(7, -Infinity, Infinity)).toBe(7);
  });

  it('stepPrecision reads decimals from steps', () => {
    expect(stepPrecision(1)).toBe(0);
    expect(stepPrecision(0.1)).toBe(1);
    expect(stepPrecision(0.25)).toBe(2);
    expect(stepPrecision(1e-7)).toBe(7);
    expect(stepPrecision(0)).toBe(0);
    expect(stepPrecision(NaN)).toBe(0);
  });

  it('snapToStep snaps, clamps and removes float noise', () => {
    expect(snapToStep(0.30000000000000004, 0, 1, 0.1)).toBe(0.3);
    expect(snapToStep(1.26, 1, 4, 0.1)).toBe(1.3);
    expect(snapToStep(9, 0, 10, 4)).toBe(8);
    expect(snapToStep(10, 0, 10, 4)).toBe(8); // grid 0,4,8 → 12 would overshoot, clamped back on grid
    expect(snapToStep(-5, 0, 10, 1)).toBe(0);
    expect(snapToStep(NaN, 2, 10, 1)).toBe(2);
    expect(snapToStep(3.3, 0, 10, 0)).toBe(3.3);
  });

  it('fractionOf guards empty ranges', () => {
    expect(fractionOf(5, 0, 10)).toBe(0.5);
    expect(fractionOf(5, 5, 5)).toBe(0);
    expect(fractionOf(20, 0, 10)).toBe(1);
    expect(fractionOf(NaN, 0, 10)).toBe(0);
  });

  it('parseNumberInput is lenient with units and commas', () => {
    expect(parseNumberInput('12px')).toBe(12);
    expect(parseNumberInput(' 1,5 ')).toBe(1.5);
    expect(parseNumberInput('-3.25s')).toBe(-3.25);
    expect(parseNumberInput('50 %')).toBe(50);
    expect(parseNumberInput('.5')).toBe(0.5);
    expect(parseNumberInput('2×')).toBe(2);
    expect(parseNumberInput('')).toBeNull();
    expect(parseNumberInput('-')).toBeNull();
    expect(parseNumberInput('abc')).toBeNull();
    expect(parseNumberInput('1.2.3')).toBeNull();
  });

  it('formatNumber trims trailing zeros', () => {
    expect(formatNumber(1.5, 2)).toBe('1.5');
    expect(formatNumber(2, 2)).toBe('2');
    expect(formatNumber(-0.0001, 2)).toBe('0');
    expect(formatNumber(1234.567, 0)).toBe('1235');
    expect(formatNumber(NaN, 2)).toBe('0');
  });

  it('shortcutKeys renders per platform', () => {
    expect(shortcutKeys('Mod+Shift+Z', true)).toEqual(['⌘', '⇧', 'Z']);
    expect(shortcutKeys('Mod+Shift+Z', false)).toEqual(['Ctrl', 'Shift', 'Z']);
    expect(shortcutKeys('Alt+ArrowLeft', false)).toEqual(['Alt', '←']);
    expect(shortcutKeys('Space', true)).toEqual(['Space']);
    expect(shortcutKeys('Mod++', false)).toEqual(['Ctrl', '+']);
    expect(shortcutKeys('+', false)).toEqual(['+']);
    expect(shortcutKeys('', false)).toEqual([]);
  });

  it('fileMatchesAccept follows <input accept> semantics', () => {
    const webm = { name: 'Clip.WEBM', type: 'video/webm' };
    const png = { name: 'shot.png', type: 'image/png' };
    const unknown = { name: 'rec.mkv', type: '' };
    expect(fileMatchesAccept(webm, 'video/*,image/*')).toBe(true);
    expect(fileMatchesAccept(png, 'video/*')).toBe(false);
    expect(fileMatchesAccept(webm, '.webm')).toBe(true);
    expect(fileMatchesAccept(unknown, 'video/*,.mkv')).toBe(true);
    expect(fileMatchesAccept(png, 'image/png')).toBe(true);
    expect(fileMatchesAccept(png, undefined)).toBe(true);
    expect(fileMatchesAccept(png, '  ')).toBe(true);
  });
});

describe('computePlacement', () => {
  const vp = { width: 1000, height: 800 };
  const box = { width: 200, height: 100 };

  it('places below and centered by default', () => {
    const p = computePlacement({ left: 400, top: 100, width: 100, height: 30 }, box, vp, { offset: 6 });
    expect(p.side).toBe('bottom');
    expect(p.x).toBe(350);
    expect(p.y).toBe(136);
  });

  it('flips to the opposite side when there is no room', () => {
    const p = computePlacement({ left: 400, top: 750, width: 100, height: 30 }, box, vp, { side: 'bottom', offset: 6 });
    expect(p.side).toBe('top');
    expect(p.y).toBe(750 - 6 - 100);
  });

  it('keeps the preferred side when neither side fits better', () => {
    const p = computePlacement({ left: 400, top: 20, width: 100, height: 30 }, box, vp, { side: 'top', offset: 6 });
    expect(p.side).toBe('bottom');
  });

  it('shifts along the cross axis to stay inside the viewport', () => {
    const p = computePlacement({ left: 950, top: 100, width: 40, height: 30 }, box, vp, { align: 'center', padding: 8 });
    expect(p.x).toBe(1000 - 8 - 200);
    const q = computePlacement({ left: 0, top: 100, width: 40, height: 30 }, box, vp, { align: 'end', padding: 8 });
    expect(q.x).toBe(8);
  });

  it('supports start/end alignment and horizontal sides', () => {
    const a = { left: 300, top: 300, width: 100, height: 40 };
    expect(computePlacement(a, box, vp, { align: 'start' }).x).toBe(300);
    expect(computePlacement(a, box, vp, { align: 'end' }).x).toBe(200);
    const r = computePlacement(a, box, vp, { side: 'right', offset: 8, align: 'center' });
    expect(r.side).toBe('right');
    expect(r.x).toBe(408);
    expect(r.y).toBe(270);
    const l = computePlacement({ left: 50, top: 300, width: 40, height: 40 }, box, vp, { side: 'left' });
    expect(l.side).toBe('right');
  });

  it('reports a max height for scrollable content', () => {
    const p = computePlacement({ left: 10, top: 600, width: 50, height: 20 }, { width: 100, height: 900 }, vp, {
      side: 'bottom',
      offset: 4,
      padding: 8,
    });
    expect(p.side).toBe('top');
    expect(p.maxHeight).toBe(600 - 4 - 8);
    expect(p.y).toBeGreaterThanOrEqual(8);
  });
});

describe('color helpers', () => {
  it('parses hex in all lengths', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('#FF7A59')).toEqual({ r: 255, g: 122, b: 89, a: 1 });
    expect(parseColor('#ff7a5980')?.a).toBeCloseTo(128 / 255, 5);
    expect(parseColor('#0008')?.a).toBeCloseTo(136 / 255, 5);
    expect(parseColor('b45cff')).toEqual({ r: 180, g: 92, b: 255, a: 1 });
    expect(parseColor('#ggg')).toBeNull();
    expect(parseColor('#12345')).toBeNull();
    expect(parseColor('')).toBeNull();
    expect(parseColor('red')).toBeNull();
  });

  it('parses rgb()/rgba() in comma and space syntax', () => {
    expect(parseColor('rgba(10, 10, 15, 0.6)')).toEqual({ r: 10, g: 10, b: 15, a: 0.6 });
    expect(parseColor('rgb(255 122 89 / 50%)')).toEqual({ r: 255, g: 122, b: 89, a: 0.5 });
    expect(parseColor('rgb(300, -5, 10)')).toEqual({ r: 255, g: 0, b: 10, a: 1 });
    expect(parseColor('rgb(1, 2)')).toBeNull();
    expect(parseColor('rgba(a, b, c, d)')).toBeNull();
    expect(parseColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it('formats in the requested format', () => {
    const c = { r: 255, g: 122, b: 89, a: 1 };
    expect(formatColor(c)).toBe('#ff7a59');
    expect(formatColor({ ...c, a: 0.5 })).toBe('#ff7a5980');
    expect(formatColor({ ...c, a: 0.5 }, 'rgba')).toBe('rgba(255, 122, 89, 0.5)');
    expect(formatColor(c, 'rgba')).toBe('rgb(255, 122, 89)');
    expect(toHex6({ ...c, a: 0.2 })).toBe('#ff7a59');
  });

  it('keeps the input format and compares by value', () => {
    expect(colorFormatOf('rgba(0,0,0,.5)')).toBe('rgba');
    expect(colorFormatOf('#000')).toBe('hex');
    expect(displayColor('#ff7a59')).toBe('#FF7A59');
    expect(displayColor('rgba(10,10,15,0.6)')).toBe('#0A0A0F · 60%');
    expect(displayColor('#ff7a5980')).toBe('#FF7A59 · 50%');
    expect(displayColor('nope')).toBe('nope');
    expect(sameColor('#fff', 'rgb(255, 255, 255)')).toBe(true);
    expect(sameColor('#ffffff80', 'rgba(255,255,255,0.5)')).toBe(true);
    expect(sameColor('#fff', '#ffe')).toBe(false);
  });

  it('names colors coarsely for swatch labels', () => {
    const name = (s: string) => describeColor(parseColor(s)!);
    expect(name('#ffffff')).toEqual({ name: 'white', tone: null, opacity: 100 });
    expect(name('#f4f1ea').name).toBe('white');
    expect(name('#0b0b12').name).toBe('black');
    expect(name('#1a1a1d').name).toBe('black');
    expect(name('#808080')).toEqual({ name: 'gray', tone: null, opacity: 100 });
    expect(name('#cccccc').tone).toBe('light');
    expect(name('#ff0000').name).toBe('red');
    expect(name('#e5484d').name).toBe('red');
    expect(name('#ff7a59').name).toBe('orange');
    expect(name('#ffe2d6')).toEqual({ name: 'orange', tone: 'light', opacity: 100 });
    expect(name('#ffd36e').name).toBe('yellow');
    expect(name('#3dd68c').name).toBe('green');
    expect(name('#00bcd4').name).toBe('cyan');
    expect(name('#3b82f6').name).toBe('blue');
    expect(name('#000080')).toEqual({ name: 'blue', tone: 'dark', opacity: 100 });
    expect(name('#b45cff').name).toBe('purple');
    expect(name('#ff4fa3').name).toBe('pink');
    expect(name('rgba(255,255,255,0.18)')).toEqual({ name: 'white', tone: null, opacity: 18 });
    expect(name('rgba(0, 0, 0, 0)')).toEqual({ name: 'transparent', tone: null, opacity: 0 });
  });
});

describe('toast store', () => {
  afterEach(() => {
    resetToasts();
    vi.useRealTimers();
  });

  it('adds, updates in place and dismisses with an exit delay', () => {
    vi.useFakeTimers();
    const seen: number[] = [];
    const unsub = subscribeToasts(() => seen.push(getToasts().length));
    const id = showToast('Exporting…', { duration: 0 });
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0]).toMatchObject({ kind: 'info', duration: 0, version: 0, leaving: false });

    const same = showToast('Exported', { id, kind: 'success' });
    expect(same).toBe(id);
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0]).toMatchObject({ message: 'Exported', kind: 'success', version: 1, duration: 4000 });

    dismissToast(id);
    expect(getToasts()[0].leaving).toBe(true);
    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(getToasts()).toHaveLength(0);
    expect(seen.length).toBeGreaterThanOrEqual(4);
    unsub();
  });

  it('uses longer defaults for errors and actions', () => {
    showToast('a', { kind: 'error' });
    showToast('b', { action: { label: 'Undo', onClick: () => {} } });
    showToast('c');
    expect(getToasts().map((t) => t.duration)).toEqual([6000, 6000, 4000]);
  });

  it('retires the oldest toasts beyond the visible maximum', () => {
    vi.useFakeTimers();
    for (let i = 0; i < MAX_TOASTS + 2; i++) showToast(`t${i}`);
    const live = getToasts().filter((t) => !t.leaving);
    expect(live).toHaveLength(MAX_TOASTS);
    expect(live[0].message).toBe('t2');
    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(getToasts()).toHaveLength(MAX_TOASTS);
  });

  it('re-showing a leaving toast revives it', () => {
    vi.useFakeTimers();
    const id = showToast('x', { id: 'export' });
    dismissToast(id);
    showToast('y', { id: 'export' });
    vi.advanceTimersByTime(TOAST_EXIT_MS * 2);
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0]).toMatchObject({ message: 'y', leaving: false });
  });

  it('dismissToast() without id clears all', () => {
    vi.useFakeTimers();
    showToast('a');
    showToast('b');
    dismissToast();
    vi.advanceTimersByTime(TOAST_EXIT_MS);
    expect(getToasts()).toHaveLength(0);
  });
});

describe('layer stack', () => {
  it('push/pop is order independent', () => {
    const base = openLayerCount();
    const popA = pushLayer({ getElements: () => [] });
    const popB = pushLayer({ getElements: () => [] });
    expect(openLayerCount()).toBe(base + 2);
    popA();
    popA(); // idempotent
    expect(openLayerCount()).toBe(base + 1);
    popB();
    expect(openLayerCount()).toBe(base);
  });
});

describe('i18n common namespace', () => {
  it('has prefixed keys and complete Russian translations', () => {
    const en = Object.keys(common.en);
    expect(en.length).toBeGreaterThan(20);
    expect(en.every((k) => k.startsWith('common.'))).toBe(true);
    expect(Object.keys(common.ru).sort()).toEqual([...en].sort());
    expect(Object.values(common.ru).every((v) => v.trim().length > 0)).toBe(true);
  });
});

describe('formatBytes', () => {
  const initial = getLocale();
  afterEach(() => setLocale(initial));

  it('uses binary steps, at most three integer digits and the locale’s units', () => {
    setLocale('en');
    expect(formatBytes(0)).toBe('0\u00a0B');
    expect(formatBytes(512)).toBe('512\u00a0B');
    expect(formatBytes(1000)).toBe('1\u00a0KB');
    expect(formatBytes(195_584)).toBe('191\u00a0KB');
    expect(formatBytes(4_404_019)).toBe('4.2\u00a0MB');
    expect(formatBytes(1023.6 * 1024)).toBe('1\u00a0MB');
    expect(formatBytes(10 * 1024 ** 3)).toBe('10\u00a0GB');
    expect(formatBytes(Number.NaN)).toBe('0\u00a0B');
    setLocale('ru');
    expect(formatBytes(195_584)).toBe('191\u00a0КБ');
    expect(formatBytes(4_404_019)).toBe('4,2\u00a0МБ');
  });
});

describe('tOr', () => {
  it('translates known keys and falls back for unknown ones', () => {
    setLocale('en');
    expect(tOr('common.language', 'x')).toBe('Language');
    expect(tOr('inspector.bg.preset.nope', 'Custom name')).toBe('Custom name');
    setLocale('ru');
    expect(tOr('common.language', 'x')).toBe('Язык');
    setLocale('en');
  });
});

describe('roving radio groups', () => {
  /** Fake options laid out at (x, y) centres, 20px boxes. */
  const at = (x: number, y: number) => ({ getBoundingClientRect: () => ({ left: x - 10, top: y - 10, width: 20, height: 20 }) }) as unknown as HTMLElement;

  it('tabs to the checked option, or the first when none is', () => {
    expect(rovingTabIndex(true, 3, true)).toBe(0);
    expect(rovingTabIndex(false, 0, true)).toBe(-1);
    expect(rovingTabIndex(false, 0, false)).toBe(0);
    expect(rovingTabIndex(false, 1, false)).toBe(-1);
  });

  it('steps and wraps through a single row with every arrow', () => {
    const row = [at(0, 0), at(30, 0), at(60, 0)];
    expect(nextRadioIndex(row, 0, 'ArrowRight')).toBe(1);
    expect(nextRadioIndex(row, 2, 'ArrowRight')).toBe(0);
    expect(nextRadioIndex(row, 0, 'ArrowLeft')).toBe(2);
    expect(nextRadioIndex(row, 1, 'ArrowDown')).toBe(2);
    expect(nextRadioIndex(row, 1, 'ArrowUp')).toBe(0);
    expect(nextRadioIndex(row, 1, 'Home')).toBe(0);
    expect(nextRadioIndex(row, 0, 'End')).toBe(2);
    expect(nextRadioIndex(row, 0, 'Enter')).toBe(-1);
  });

  it('moves between rows of a grid with Up/Down and stays at the edge', () => {
    // 3×3 position grid
    const grid = [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => at(c * 30, r * 30)));
    expect(nextRadioIndex(grid, 4, 'ArrowDown')).toBe(7);
    expect(nextRadioIndex(grid, 4, 'ArrowUp')).toBe(1);
    expect(nextRadioIndex(grid, 0, 'ArrowUp')).toBe(0);
    expect(nextRadioIndex(grid, 8, 'ArrowDown')).toBe(8);
    expect(nextRadioIndex(grid, 2, 'ArrowRight')).toBe(3);
    // A wrapped swatch grid whose last row is shorter: Down from the end column picks the nearest one.
    const swatches = [at(0, 0), at(30, 0), at(60, 0), at(90, 0), at(0, 30), at(30, 30)];
    expect(nextRadioIndex(swatches, 3, 'ArrowDown')).toBe(5);
    expect(nextRadioIndex(swatches, 4, 'ArrowUp')).toBe(0);
  });
});
