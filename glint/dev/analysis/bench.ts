/**
 * Dev-only decode benchmark for motion analysis: where does the time go (decode vs. downscale vs. readback)?
 * Open /dev/analysis/bench.html?file=/tests/fixtures/generated/screen.webm&seconds=10
 * Results are published on window.__bench (window.__benchDone = true when finished).
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input, VideoSampleSink } from 'mediabunny';
import { FrameReader, analysisSize } from '../../src/core/analysis/frameReader';

const params = new URLSearchParams(location.search);
const url = params.get('file') ?? '/tests/fixtures/generated/screen.webm';
const seconds = Number(params.get('seconds') ?? '60');
const fps = 6;
const W = 160;
const out = document.getElementById('out') as HTMLPreElement;
const results: Record<string, number> = {};
const w = window as unknown as { __bench: typeof results; __benchDone: boolean };
w.__bench = results;

async function open(): Promise<{ input: Input; track: NonNullable<Awaited<ReturnType<Input['getPrimaryVideoTrack']>>> }> {
  const blob = await (await fetch(url)).blob();
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('no video');
  return { input, track };
}

function* times(): Generator<number> {
  for (let i = 0; i < seconds * fps; i++) yield i / fps;
}

async function bench(name: string, fn: () => Promise<number>): Promise<void> {
  const t = performance.now();
  const n = await fn();
  results[name] = Math.round(performance.now() - t);
  out.textContent += `\n${name}: ${results[name]} ms (${n} items)`;
}

async function main(): Promise<void> {
  const { input, track } = await open();
  const dw = await track.getDisplayWidth();
  const dh = await track.getDisplayHeight();
  const H = Math.round((dh * W) / dw);

  await bench('A decode only (samplesAtTimestamps → close)', async () => {
    let n = 0;
    for await (const s of new VideoSampleSink(track).samplesAtTimestamps(times())) {
      s?.close();
      n++;
    }
    return n;
  });

  await bench('B CanvasSink(160) + getImageData', async () => {
    let n = 0;
    for await (const c of new CanvasSink(track, { width: W, poolSize: 2 }).canvasesAtTimestamps(times())) {
      if (c) (c.canvas as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, W, H);
      n++;
    }
    return n;
  });

  await bench('C createImageBitmap(resize medium) + willReadFrequently getImageData', async () => {
    const cv = new OffscreenCanvas(W, H);
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    let n = 0;
    for await (const s of new VideoSampleSink(track).samplesAtTimestamps(times())) {
      if (s) {
        const vf = s.toVideoFrame();
        const bmp = await createImageBitmap(vf, { resizeWidth: W, resizeHeight: H, resizeQuality: 'medium' });
        vf.close();
        s.close();
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        ctx.getImageData(0, 0, W, H);
      }
      n++;
    }
    return n;
  });

  await bench('D copyTo (native format) + JS box-average of Y', async () => {
    let buf = new Uint8Array(0);
    const gray = new Uint32Array(W * H);
    let n = 0;
    let fmt = '';
    for await (const s of new VideoSampleSink(track).samplesAtTimestamps(times())) {
      if (s) {
        fmt = String(s.format);
        const size = s.allocationSize();
        if (buf.length < size) buf = new Uint8Array(size);
        const layout = await s.copyTo(buf);
        const stride = layout[0].stride;
        const cw = s.codedWidth;
        const ch = s.codedHeight;
        gray.fill(0);
        for (let y = 0; y < ch; y++) {
          const gy = ((y * H) / ch) | 0;
          const row = layout[0].offset + y * stride;
          const grow = gy * W;
          for (let x = 0; x < cw; x++) gray[grow + (((x * W) / cw) | 0)] += buf[row + x];
        }
        s.close();
      }
      n++;
    }
    results.formatD = fmt.length;
    out.textContent += `\n(format ${fmt})`;
    return n;
  });

  await bench('F FrameReader (production path)', async () => {
    const size = analysisSize(W, dw, dh, undefined);
    const reader = new FrameReader(size, null, undefined);
    const buf = new Uint8Array(size.w * size.h);
    let n = 0;
    for await (const s of new VideoSampleSink(track).samplesAtTimestamps(times())) {
      if (s) {
        await reader.read(s, buf);
        s.close();
      }
      n++;
    }
    out.textContent += `\n(reads ${JSON.stringify(reader.stats)})`;
    return n;
  });

  await bench('E decode every frame sequentially (samples())', async () => {
    let n = 0;
    for await (const s of new VideoSampleSink(track).samples(0, seconds)) {
      s.close();
      n++;
    }
    return n;
  });
  input.dispose();
}

main()
  .catch((e) => (out.textContent += `\nERROR ${String(e)}`))
  .finally(() => (w.__benchDone = true));
