/** Which of a project's extra assets (Project.assets) are actually in use. */
import type { Project } from './types';

/** Asset ids the project's settings use (only an image background references assets today). */
export function usedAssetIds(p: Project): Set<string> {
  const bg = p.settings?.background;
  return new Set(bg && bg.type === 'image' && typeof bg.mediaId === 'string' ? [bg.mediaId] : []);
}

/** True when `p.assets` lists assets nothing uses any more (e.g. replaced background images). */
export function hasUnusedAssets(p: Project): boolean {
  const used = usedAssetIds(p);
  return (p.assets ?? []).some((a) => !a || !used.has(a.id));
}
