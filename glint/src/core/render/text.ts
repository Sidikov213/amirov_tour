/**
 * Text helpers: font strings, single-line fitting with ellipsis, and word wrapping.
 * Onest (the product typeface, full Cyrillic) when the page/worker has it loaded, otherwise the
 * platform UI font. JetBrains Mono for the small data-style labels (watermark).
 */
import type { Ctx2D } from './canvas';

/** Family names the compositor asks the FontFaceSet for (declared by the page's stylesheet). */
export const UI_FAMILY = 'Onest';
export const MONO_FAMILY = 'JetBrains Mono';

export const FONT_STACK = `${UI_FAMILY}, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
export const MONO_STACK = `"${MONO_FAMILY}", ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace`;

const fontMemo = new Map<number, string>();

// ---------------------------------------------------------------------------
// Web font readiness
// ---------------------------------------------------------------------------

/** The FontFaceSet of this realm: document.fonts on the main thread, self.fonts in workers. */
function fontFaceSet(): FontFaceSet | null {
  try {
    const g = globalThis as { document?: { fonts?: FontFaceSet }; fonts?: FontFaceSet };
    return g.document?.fonts ?? g.fonts ?? null;
  } catch {
    return null;
  }
}

let epoch = 0;
let watching = false;

/**
 * Increments every time web fonts finish loading. Text sprites and measurements cached before
 * Onest arrived (rendered with the fallback font) compare against it and re-render.
 */
export function fontEpoch(): number {
  if (!watching) {
    watching = true;
    const set = fontFaceSet();
    try {
      set?.addEventListener?.('loadingdone', () => {
        epoch++;
      });
    } catch {
      /* no FontFaceSet events on this platform */
    }
  }
  return epoch;
}

/** Weights the compositor draws with (chrome titles, overlays). */
const RENDER_WEIGHTS = [500, 600, 700];
/** Weight of the mono watermark label. */
const MONO_WEIGHTS = [500];
/**
 * Sample text for FontFaceSet.load(): Google Fonts splits a family into unicode-range subsets and
 * load() only fetches the subsets this text touches — Latin + Cyrillic, so Russian overlays and
 * titles are ready for the first exported frame too.
 */
const UI_SAMPLE = 'Aa Яя Ёё';
const MONO_SAMPLE = 'Aa 0';

/**
 * Ask the FontFaceSet to load Onest (Latin + Cyrillic) in every weight the compositor uses, plus
 * the mono label face. Exporters should await this before rendering the first frame so the first
 * frames don't use the fallback font. Resolves (never rejects) when done, unavailable, or after
 * `timeoutMs`.
 */
export async function preloadRenderFonts(timeoutMs = 3000): Promise<void> {
  const set = fontFaceSet();
  if (!set || typeof set.load !== 'function') return;
  const load = (spec: string, sample: string): Promise<unknown> => {
    try {
      return set.load(spec, sample).catch(() => []);
    } catch {
      return Promise.resolve([]); // malformed spec on an exotic platform
    }
  };
  const loads = Promise.all([
    ...RENDER_WEIGHTS.map((w) => load(`${w} 16px ${UI_FAMILY}`, UI_SAMPLE)),
    ...MONO_WEIGHTS.map((w) => load(`${w} 16px "${MONO_FAMILY}"`, MONO_SAMPLE)),
  ]).then(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  await Promise.race([loads, timeout]);
  if (timer !== undefined) clearTimeout(timer);
}

function memoFont(weight: number, px: number, mono: boolean): string {
  const size = Math.max(1, Math.round((Number.isFinite(px) ? px : 12) * 100)) / 100;
  const key = (weight * 1e7 + Math.round(size * 100)) * (mono ? -1 : 1);
  let f = fontMemo.get(key);
  if (f === undefined) {
    f = `${weight} ${size}px ${mono ? MONO_STACK : FONT_STACK}`;
    if (fontMemo.size > 512) fontMemo.clear();
    fontMemo.set(key, f);
  }
  return f;
}

/** `600 24.5px Onest, …` — memoised by (weight, px rounded to 1/100) so the hot path doesn't allocate. */
export function fontString(weight: number, px: number): string {
  return memoFont(weight, px, false);
}

/** Same for the mono label face (`500 13px "JetBrains Mono", …`). */
export function monoFontString(weight: number, px: number): string {
  return memoFont(weight, px, true);
}

export interface FitResult {
  text: string;
  width: number;
}

interface FitSlot extends FitResult {
  epoch: number;
  font: string;
  source: string;
  maxW: number;
}

/** Round-robin memo: per-frame calls with the same inputs are pure comparisons. */
const SLOTS: FitSlot[] = Array.from({ length: 8 }, () => ({ epoch: -1, font: '', source: '', maxW: -1, text: '', width: 0 }));
let nextSlot = 0;

const ELLIPSIS = '…';

/**
 * `text` truncated with an ellipsis to fit `maxW` with the context's current font, plus its width.
 * The returned object is a shared memo slot: read it immediately, don't keep it.
 */
export function fitText(ctx: Ctx2D, text: string, maxW: number): FitResult {
  const font = ctx.font;
  const mw = Math.floor(maxW);
  const ep = fontEpoch();
  for (const s of SLOTS) {
    if (s.maxW === mw && s.source === text && s.font === font && s.epoch === ep) return s;
  }
  const slot = SLOTS[nextSlot];
  nextSlot = (nextSlot + 1) % SLOTS.length;
  slot.epoch = ep;
  slot.font = font;
  slot.source = text;
  slot.maxW = mw;
  let width = ctx.measureText(text).width;
  if (width <= mw) {
    slot.text = text;
    slot.width = width;
    return slot;
  }
  // Binary search the longest prefix that fits with the ellipsis.
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid).trimEnd() + ELLIPSIS).width <= mw) lo = mid;
    else hi = mid - 1;
  }
  slot.text = lo > 0 ? text.slice(0, lo).trimEnd() + ELLIPSIS : '';
  width = slot.text ? ctx.measureText(slot.text).width : 0;
  slot.width = width;
  return slot;
}

/** Break a word that is wider than maxW into character chunks (CJK, URLs, long tokens). */
function breakLongWord(ctx: Ctx2D, word: string, maxW: number): string[] {
  const parts: string[] = [];
  let cur = '';
  for (const ch of Array.from(word)) {
    if (cur && ctx.measureText(cur + ch).width > maxW) {
      parts.push(cur);
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

/**
 * Greedy word wrap with the context's current font. Honors explicit newlines; words longer than a
 * line are broken by character. Always returns at least one line.
 */
export function wrapText(ctx: Ctx2D, text: string, maxW: number, maxLines = 12): string[] {
  const lines: string[] = [];
  const paragraphs = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let cur = '';
    for (const word of words) {
      const candidate = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxW) {
        cur = candidate;
        continue;
      }
      if (cur) lines.push(cur);
      if (ctx.measureText(word).width <= maxW) {
        cur = word;
      } else {
        const chunks = breakLongWord(ctx, word, maxW);
        cur = chunks.pop() ?? '';
        lines.push(...chunks);
      }
    }
    lines.push(cur);
  }
  // Trim trailing empty lines, cap the count (last kept line gets an ellipsis).
  while (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1]}${ELLIPSIS}`;
  }
  return lines.length ? lines : [''];
}

/** Cap height of the current font (for optically centred text). Falls back to 0.71 em. */
export function capHeight(ctx: Ctx2D, px: number): number {
  try {
    const m = ctx.measureText('H');
    const a = m.actualBoundingBoxAscent;
    if (Number.isFinite(a) && a > 0) return a;
  } catch {
    /* ignore */
  }
  return 0.71 * px;
}
