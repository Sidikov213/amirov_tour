/**
 * Save a generated file to the user's device.
 *
 * On the open web this is a plain `<a download>`. When Glint runs inside a sandboxed host that blocks
 * page-initiated downloads but offers a `downloads` capability (a claude.ai Artifact exposes
 * `window.claude.use('downloads')`), the file goes through that capability instead.
 */
type HostDownloads = { save(req: { filename: string; data: Blob }): Promise<unknown> };
type HostClaude = { use?: (name: string) => Promise<unknown> };

let host: Promise<HostDownloads | null> | null = null;

function hostDownloads(): Promise<HostDownloads | null> {
  if (!host) {
    const claude = typeof window !== 'undefined' ? (window as unknown as { claude?: HostClaude }).claude : undefined;
    host =
      claude && typeof claude.use === 'function'
        ? claude
            .use('downloads')
            .then((d) => (d && typeof (d as HostDownloads).save === 'function' ? (d as HostDownloads) : null))
            .catch(() => null)
        : Promise.resolve(null);
  }
  return host;
}

// Resolve the host capability early so a later click can save without extra latency.
if (typeof window !== 'undefined') queueMicrotask(() => void hostDownloads());

export type SaveOutcome = 'saved' | 'declined' | 'failed';

function anchorDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function saveFile(data: Blob | string, fileName: string): Promise<SaveOutcome> {
  const blob = typeof data === 'string' ? await (await fetch(data)).blob() : data;
  const downloads = await hostDownloads();
  if (downloads) {
    try {
      await downloads.save({ filename: fileName, data: blob });
      return 'saved';
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      return code === 'declined' ? 'declined' : 'failed';
    }
  }
  anchorDownload(blob, fileName);
  return 'saved';
}
