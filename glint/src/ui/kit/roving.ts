/**
 * Roving keyboard navigation for hand-built ARIA radio groups (swatch grids, corner pickers, position grids),
 * matching Segmented: arrows move focus AND selection, Home/End jump to the first/last option, and only the
 * checked option (or the first one when none is checked) is in the tab order.
 *
 * Usage: `<div role="radiogroup" onKeyDown={radioGroupKeyDown}>` + `tabIndex={rovingTabIndex(checked, i, anyChecked)}`
 * on each `role="radio"` button. Selection happens through the option's own onClick.
 */
import type { KeyboardEvent } from 'react';

/** tabIndex for option `index`: the checked one is tabbable; with nothing checked, the first one is. */
export function rovingTabIndex(checked: boolean, index: number, anyChecked: boolean): 0 | -1 {
  return checked || (!anyChecked && index === 0) ? 0 : -1;
}

const center = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
};

/**
 * Index of the option to move to from `from` for `key`, or -1 when the key is not a navigation key.
 * Left/Right (and Up/Down in a single-row group) step through DOM order and wrap; in a multi-row layout Up/Down
 * pick the nearest option in the row above/below (staying put at the edge).
 */
export function nextRadioIndex(items: readonly HTMLElement[], from: number, key: string): number {
  const n = items.length;
  if (!n) return -1;
  const cur = from < 0 ? 0 : from;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  if (key === 'ArrowRight') return (cur + 1) % n;
  if (key === 'ArrowLeft') return (cur - 1 + n) % n;
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return -1;
  const dir = key === 'ArrowDown' ? 1 : -1;
  const pts = items.map(center);
  const here = pts[cur];
  const rowGap = Math.max(1, here.h / 2);
  const multiRow = pts.some((p) => Math.abs(p.y - here.y) > rowGap);
  if (!multiRow) return (cur + dir + n) % n;
  let best = -1;
  let bestDy = Infinity;
  let bestDx = Infinity;
  pts.forEach((p, i) => {
    const dy = (p.y - here.y) * dir;
    if (dy <= rowGap) return;
    const dx = Math.abs(p.x - here.x);
    // Nearest row first, then the closest column in it.
    if (dy < bestDy - rowGap || (Math.abs(dy - bestDy) <= rowGap && dx < bestDx)) {
      best = i;
      bestDy = dy;
      bestDx = dx;
    }
  });
  return best < 0 ? cur : best;
}

/** onKeyDown for a `role="radiogroup"` container whose options are `role="radio"` buttons. */
export function radioGroupKeyDown(e: KeyboardEvent<HTMLElement>): void {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')).filter(
    (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true',
  );
  if (!items.length) return;
  const active = document.activeElement as HTMLElement | null;
  let from = active ? items.indexOf(active) : -1;
  if (from < 0) from = items.findIndex((el) => el.getAttribute('aria-checked') === 'true');
  const next = nextRadioIndex(items, from, e.key);
  if (next < 0) return;
  e.preventDefault();
  const target = items[next];
  target.focus();
  if (target.getAttribute('aria-checked') !== 'true') target.click();
}
