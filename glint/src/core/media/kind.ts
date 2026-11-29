/**
 * Lightweight file-kind detection (no mediabunny import) so the landing page can classify
 * dropped/pasted files without pulling the whole media engine into the first bundle.
 */

export const IMAGE_EXT = /\.(png|apng|jpe?g|jfif|pjpeg|webp|gif|bmp|avif|ico|tiff?|heic|heif|svg)$/i;
export const VIDEO_EXT = /\.(mp4|m4v|mov|qt|webm|mkv|ogv|ogg|ts|mts|m2ts|3gp|3g2)$/i;

export const mimeOf = (b: Blob): string => (b.type || '').toLowerCase();
export const nameOf = (b: Blob & { name?: string }): string => (typeof b.name === 'string' ? b.name : '');

export function isImageBlob(b: Blob & { name?: string }): boolean {
  const type = mimeOf(b);
  if (type.startsWith('image/')) return true;
  if (type.startsWith('video/') || type.startsWith('audio/')) return false;
  return IMAGE_EXT.test(nameOf(b));
}

export function isVideoBlob(b: Blob & { name?: string }): boolean {
  const type = mimeOf(b);
  if (type.startsWith('video/')) return true;
  if (type.startsWith('image/') || type.startsWith('audio/')) return false;
  return VIDEO_EXT.test(nameOf(b));
}
