/** Persisted export choices ('glint.export.options') + small formatting helpers. */
import { getLocale, t } from '../../../../i18n';
import type { ExportOptions, ImageExportOptions } from '../../../../core/types';

const KEY = 'glint.export.options';

export const DEFAULT_VIDEO: ExportOptions = { format: 'mp4', resolution: '1080p', fps: 30, quality: 'high', gifWidth: 640, gifFps: 15 };
export const DEFAULT_IMAGE: ImageExportOptions = { format: 'png', scale: 2, quality: 0.92 };

export const RESOLUTIONS = ['720p', '1080p', '1440p', '2160p'] as const;
export const FPS_OPTIONS = [24, 30, 60] as const;
export const QUALITIES = ['low', 'medium', 'high', 'very-high'] as const;
export const GIF_WIDTHS = [480, 640, 800, 1080] as const;
export const GIF_FPS = [10, 15, 20] as const;

const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

export function loadPrefs(): { video: ExportOptions; image: ImageExportOptions } {
  let raw: { video?: Partial<ExportOptions>; image?: Partial<ImageExportOptions> } = {};
  try {
    const s = localStorage.getItem(KEY);
    if (s) raw = JSON.parse(s) ?? {};
  } catch {
    /* unavailable / corrupt */
  }
  const v = raw.video ?? {};
  const i = raw.image ?? {};
  return {
    video: {
      format: pick(v.format, ['mp4', 'webm', 'gif'] as const, DEFAULT_VIDEO.format),
      resolution: pick(v.resolution, RESOLUTIONS, DEFAULT_VIDEO.resolution),
      fps: pick(v.fps, FPS_OPTIONS, DEFAULT_VIDEO.fps),
      quality: pick(v.quality, QUALITIES, DEFAULT_VIDEO.quality),
      gifWidth: pick(v.gifWidth, GIF_WIDTHS, 640),
      gifFps: pick(v.gifFps, GIF_FPS, 15),
    },
    image: {
      format: pick(i.format, ['png', 'jpeg', 'webp'] as const, DEFAULT_IMAGE.format),
      scale: pick(i.scale, [1, 2, 3] as const, DEFAULT_IMAGE.scale),
      quality: typeof i.quality === 'number' && i.quality >= 0.4 && i.quality <= 1 ? i.quality : DEFAULT_IMAGE.quality,
    },
  };
}

export function savePrefs(video: ExportOptions, image: ImageExportOptions): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ video, image }));
  } catch {
    /* ignore */
  }
}

/** 1.8 MB → "1.8 MB" / "1,8 МБ" (callers re-render on a locale change through useT()). */
export function formatBytes(n: number): string {
  if (!(n > 0)) return '—';
  const [kb, mb, gb] = t('export.unit.bytes').split('|');
  const fmt = (v: number, digits: number) => new Intl.NumberFormat(getLocale() === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: digits, useGrouping: false }).format(v);
  const KB = 1024;
  if (n < KB * 1000) return `${Math.max(1, Math.round(n / KB))} ${kb}`;
  const m = n / (KB * KB);
  if (m < 1000) return `${fmt(m, m < 10 ? 1 : 0)} ${mb}`;
  return `${fmt(m / 1024, 1)} ${gb}`;
}

/** Prevents "0:00" for tiny ETAs: seconds under a minute as "12 s". */
export function formatEta(sec: number, unitS: string, unitM: string): string {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return `${s} ${unitS}`;
  return `${Math.floor(s / 60)} ${unitM} ${s % 60} ${unitS}`;
}

const VIDEO_LABEL: Record<string, string> = { avc: 'H.264', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', hevc: 'H.265' };
const AUDIO_LABEL: Record<string, string> = { aac: 'AAC', opus: 'Opus' };
export const videoCodecLabel = (c: string) => VIDEO_LABEL[c] ?? c.toUpperCase();
export const audioCodecLabel = (c: string) => AUDIO_LABEL[c] ?? c.toUpperCase();

export function triggerDownload(blob: Blob | string, fileName: string): void {
  const url = typeof blob === 'string' ? blob : URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof blob !== 'string') setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
