import { describe, it, expect } from 'vitest';
import { computeVideoBitrate } from '../../src/recorder/recorder';

describe('computeVideoBitrate', () => {
  it('is ~12 Mbps for high 1080p30', () => {
    expect(computeVideoBitrate(1920, 1080, 30, 'high')).toBe(12_000_000);
  });
  it('standard is half', () => {
    expect(computeVideoBitrate(1920, 1080, 30, 'standard')).toBe(6_000_000);
  });
  it('clamps to 4..40 Mbps', () => {
    expect(computeVideoBitrate(320, 240, 30, 'standard')).toBe(4_000_000);
    expect(computeVideoBitrate(7680, 4320, 60, 'high')).toBe(40_000_000);
  });
  it('handles zero sizes', () => {
    expect(computeVideoBitrate(0, 0, 0, 'high')).toBeGreaterThanOrEqual(4_000_000);
  });
});

describe('ScreenRecorder camera preview', () => {
  type FakeStream = MediaStream & { stopped: boolean };
  const fakeStream = (): FakeStream => {
    const s = { stopped: false } as FakeStream;
    const track = { stop: () => { s.stopped = true; }, readyState: 'live', getSettings: () => ({}) };
    Object.assign(s, { getTracks: () => [track], getVideoTracks: () => [track] });
    return s;
  };

  it('stops a stream that resolves after a newer start/stop superseded it', async () => {
    const { ScreenRecorder } = await import('../../src/recorder/recorder');
    const pending: Array<(s: MediaStream) => void> = [];
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { mediaDevices: { getUserMedia: () => new Promise<MediaStream>((r) => pending.push(r)) } },
    });
    try {
      const rec = new ScreenRecorder();
      const first = rec.startCameraPreview('slow');
      const second = rec.startCameraPreview('fast');
      const s2 = fakeStream();
      pending[1](s2);
      await expect(second).resolves.toBe(s2);
      const s1 = fakeStream();
      pending[0](s1); // the old device answers last
      await expect(first).rejects.toMatchObject({ name: 'AbortError' });
      expect(s1.stopped).toBe(true);
      expect(s2.stopped).toBe(false);
      rec.stopCameraPreview();
      expect(s2.stopped).toBe(true); // the live preview is still the tracked one

      const third = rec.startCameraPreview();
      rec.stopCameraPreview(); // camera toggled off while opening
      const s3 = fakeStream();
      pending[2](s3);
      await expect(third).rejects.toMatchObject({ name: 'AbortError' });
      expect(s3.stopped).toBe(true);
    } finally {
      if (prev) Object.defineProperty(globalThis, 'navigator', prev);
    }
  });
});
