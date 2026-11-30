import { describe, expect, it } from 'vitest';
import type { MediaRef, Project } from '../../src/core/types';
import {
  DEFAULT_BACKGROUND_PRESET_ID,
  FALLBACK_BACKGROUND,
  createProject,
  defaultBackground,
  defaultClips,
  defaultProjectName,
  defaultSettings,
  normalizeProject,
  projectSummary,
} from '../../src/core/defaults';
import { getPreset } from '../../src/core/render/backgrounds';
import { MAX_SPEED } from '../../src/core/timeline';

const videoRef = (over: Partial<MediaRef> = {}): MediaRef => ({
  id: 'm_screen',
  kind: 'video',
  mimeType: 'video/webm',
  width: 1920,
  height: 1080,
  duration: 10,
  hasAudio: true,
  size: 1234,
  ...over,
});
const imageRef = (): MediaRef => ({ id: 'm_img', kind: 'image', mimeType: 'image/png', width: 1600, height: 1000, duration: 0, hasAudio: false, size: 99 });
const camRef = (): MediaRef => ({ ...videoRef(), id: 'm_cam', width: 640, height: 480 });

describe('defaultSettings', () => {
  it('has the documented video look', () => {
    const s = defaultSettings('video');
    expect(s.aspect).toBe('auto');
    expect(s.frame).toEqual({ padding: 0.08, radius: 0.012, shadow: 0.35, borderWidth: 0, borderColor: 'rgba(255,255,255,0.18)', chrome: 'none' });
    expect(s.webcam).toEqual({
      enabled: true,
      shape: 'circle',
      size: 0.22,
      corner: 'bottom-right',
      customPosition: null,
      margin: 0.04,
      borderWidth: 0.004,
      borderColor: '#ffffff',
      shadow: 0.5,
      mirror: true,
      shrinkOnZoom: true,
      syncOffset: 0,
    });
    expect(s.camera).toEqual({ easing: 'smooth', transition: 0.8, motionBlur: false });
    expect(s.audio).toEqual({ volume: 1, muted: false, muteSpedUp: true });
    expect(s.crop).toBeNull();
    expect(s.watermark).toBe(true);
  });

  it('uses a roomier frame for screenshots', () => {
    const s = defaultSettings('image');
    expect(s.frame.padding).toBe(0.1);
    expect(s.frame.radius).toBe(0.014);
    expect(s.frame.shadow).toBe(0.4);
    expect(s.webcam.size).toBe(0.22);
  });

  it('uses the calm studio preset as background (neutral fallback gradient without presets)', () => {
    expect(DEFAULT_BACKGROUND_PRESET_ID).toBe('studio');
    const bg = defaultSettings('video').background;
    const preset = getPreset('studio')?.background;
    expect(preset).toBeDefined();
    expect(bg).toEqual(preset);
    expect(bg).not.toBe(preset); // a deep copy: callers can't mutate the preset table
    expect(defaultSettings('image').background).toEqual(preset);
    // The fallback is the same quiet grey, tagged with the same preset id.
    expect(FALLBACK_BACKGROUND).toMatchObject({ type: 'gradient', presetId: 'studio' });
    if (FALLBACK_BACKGROUND.type === 'gradient') expect(FALLBACK_BACKGROUND.stops.map((s) => s.color)).toEqual(['#d9d9d6', '#c9cacc']);
  });

  it('returns fresh objects every call (no shared mutable state)', () => {
    const a = defaultSettings('video');
    const b = defaultSettings('video');
    expect(a).not.toBe(b);
    expect(a.frame).not.toBe(b.frame);
    a.webcam.enabled = false;
    a.frame.padding = 0.3;
    if (a.background.type === 'gradient') a.background.stops[0].color = 'red';
    const c = defaultSettings('video');
    expect(c.webcam.enabled).toBe(true);
    expect(c.frame.padding).toBe(0.08);
    expect(defaultBackground()).toEqual(c.background);
    if (c.background.type === 'gradient') expect(c.background.stops[0].color).not.toBe('red');
  });
});

describe('defaultClips', () => {
  it('creates one full-length clip', () => {
    const clips = defaultClips(12.5);
    expect(clips).toHaveLength(1);
    expect(clips[0]).toMatchObject({ sourceStart: 0, sourceEnd: 12.5, speed: 1 });
    expect(clips[0].id).toMatch(/^c_/);
  });

  it('returns no clips for unknown durations', () => {
    expect(defaultClips(0)).toEqual([]);
    expect(defaultClips(NaN)).toEqual([]);
    expect(defaultClips(Infinity)).toEqual([]);
  });
});

describe('createProject', () => {
  it('creates a video project with a webcam', () => {
    const before = Date.now();
    const p = createProject({ screen: videoRef(), webcam: camRef(), thumbnail: 'data:image/jpeg;base64,xx' });
    expect(p.id).toMatch(/^p_/);
    expect(p.version).toBe(1);
    expect(p.kind).toBe('video');
    expect(p.clips).toHaveLength(1);
    expect(p.clips[0]).toMatchObject({ sourceStart: 0, sourceEnd: 10 });
    expect(p.zooms).toEqual([]);
    expect(p.overlays).toEqual([]);
    expect(p.assets).toEqual([]);
    expect(p.webcam?.id).toBe('m_cam');
    expect(p.settings.webcam.enabled).toBe(true);
    expect(p.thumbnail).toBe('data:image/jpeg;base64,xx');
    expect(p.createdAt).toBeGreaterThanOrEqual(before);
    expect(p.updatedAt).toBe(p.createdAt);
    expect(p.name).toMatch(/ · /);
  });

  it('disables the webcam bubble when there is no webcam', () => {
    const p = createProject({ screen: videoRef() });
    expect(p.webcam).toBeNull();
    expect(p.settings.webcam.enabled).toBe(false);
    expect(p.thumbnail).toBeUndefined();
  });

  it('creates image projects without clips or webcam', () => {
    const p = createProject({ screen: imageRef(), webcam: camRef(), name: '  My shot  ' });
    expect(p.kind).toBe('image');
    expect(p.clips).toEqual([]);
    expect(p.webcam).toBeNull();
    expect(p.settings.frame.padding).toBe(0.1);
    expect(p.name).toBe('My shot');
  });

  it('generates unique ids', () => {
    const ids = new Set(Array.from({ length: 50 }, () => createProject({ screen: videoRef() }).id));
    expect(ids.size).toBe(50);
  });
});

describe('defaultProjectName', () => {
  const date = new Date(2026, 10, 29, 14, 5);

  it('formats English names', () => {
    expect(defaultProjectName('video', date, 'en-US')).toBe('Recording · Nov 29, 14:05');
    expect(defaultProjectName('image', date, 'en-US')).toBe('Screenshot · Nov 29, 14:05');
    expect(defaultProjectName('video', date, 'en-GB')).toBe('Recording · 29 Nov, 14:05');
  });

  it('localizes the prefix for Russian', () => {
    expect(defaultProjectName('video', date, 'ru-RU')).toBe('Запись · 29 нояб., 14:05');
    expect(defaultProjectName('image', date, 'ru')).toMatch(/^Скриншот · 29/);
  });

  it('never throws on bad input', () => {
    expect(defaultProjectName('video', date, 'not a locale!!')).toBe('Recording · Nov 29, 14:05');
    expect(defaultProjectName('video', new Date(NaN), 'en-US')).toMatch(/^Recording · /);
    expect(defaultProjectName('image')).toMatch(/ · /);
  });
});

describe('normalizeProject', () => {
  it('never throws on garbage and returns a structurally valid project', () => {
    for (const junk of [{}, null, undefined, 42, 'x', [], { settings: 'nope', clips: 'nope', screen: 7 }]) {
      const p = normalizeProject(junk as unknown as Project);
      expect(p.version).toBe(1);
      expect(typeof p.id).toBe('string');
      expect(p.id.length).toBeGreaterThan(0);
      expect(['video', 'image']).toContain(p.kind);
      expect(Array.isArray(p.clips)).toBe(true);
      expect(Array.isArray(p.zooms)).toBe(true);
      expect(Array.isArray(p.overlays)).toBe(true);
      expect(Array.isArray(p.assets)).toBe(true);
      expect(p.settings.frame.padding).toBeGreaterThanOrEqual(0);
      expect(typeof p.name).toBe('string');
    }
  });

  it('is a no-op (deep-equal) on a fresh project', () => {
    const p = createProject({ screen: videoRef(), webcam: camRef() });
    expect(normalizeProject(p)).toEqual(p);
    const img = createProject({ screen: imageRef() });
    expect(normalizeProject(img)).toEqual(img);
  });

  it('deep-fills missing settings from defaults (old saves)', () => {
    const p = createProject({ screen: videoRef() });
    const old = { ...p, settings: { frame: { padding: 0.2 }, audio: {} } } as unknown as Project;
    const n = normalizeProject(old);
    expect(n.settings.frame.padding).toBe(0.2);
    expect(n.settings.frame.radius).toBe(0.012);
    expect(n.settings.audio).toEqual({ volume: 1, muted: false, muteSpedUp: true });
    expect(n.settings.camera.transition).toBe(0.8);
    expect(n.settings.webcam.enabled).toBe(false); // no webcam media → bubble off
    expect(n.settings.background.type).toBeDefined();
    expect(n.settings.watermark).toBe(true);
  });

  it('clamps ranges and validates enums', () => {
    const p = createProject({ screen: videoRef() });
    const bad = {
      ...p,
      settings: {
        ...p.settings,
        aspect: '21:9',
        frame: { ...p.settings.frame, padding: 3, radius: -1, shadow: NaN, chrome: 'windows-xp' },
        webcam: { ...p.settings.webcam, size: 2, corner: 'middle', customPosition: { x: 1.5, y: -0.2 } },
        camera: { easing: 'bouncy', transition: 10, motionBlur: 'yes' },
        audio: { volume: 7, muted: false, muteSpedUp: true },
        crop: { x: 0.5, y: 0.5, w: 0.9, h: 0.9 },
        background: { type: 'gradient', angle: 450, stops: [{ color: '#000', pos: 2 }] },
      },
    } as unknown as Project;
    const s = normalizeProject(bad).settings;
    expect(s.aspect).toBe('auto');
    expect(s.frame).toMatchObject({ padding: 0.35, radius: 0, shadow: 0.35, chrome: 'none' });
    expect(s.webcam).toMatchObject({ size: 0.5, corner: 'bottom-right', customPosition: { x: 1, y: 0 } });
    expect(s.camera).toEqual({ easing: 'smooth', transition: 2, motionBlur: false });
    expect(s.audio.volume).toBe(2);
    expect(s.crop).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(s.background).toEqual(defaultBackground()); // < 2 stops → default
  });

  it('keeps valid custom backgrounds and repairs their fields', () => {
    const p = createProject({ screen: videoRef() });
    const withBg = (background: unknown): Project => ({ ...p, settings: { ...p.settings, background } }) as unknown as Project;
    expect(normalizeProject(withBg({ type: 'solid', color: '#123456' })).settings.background).toEqual({ type: 'solid', color: '#123456' });
    expect(normalizeProject(withBg({ type: 'image', mediaId: 'bg1', blur: -3, dim: 5 })).settings.background).toEqual({ type: 'image', mediaId: 'bg1', blur: 0, dim: 1 });
    expect(normalizeProject(withBg({ type: 'mesh', colors: ['#111', 3, '#222'], presetId: 9 })).settings.background).toEqual({ type: 'mesh', colors: ['#111', '#222'] });
    const g = normalizeProject(withBg({ type: 'gradient', angle: -90, stops: [{ color: '#fff', pos: 1 }, { color: '#000', pos: 0 }] })).settings.background;
    expect(g).toEqual({ type: 'gradient', angle: 270, stops: [{ color: '#000', pos: 0 }, { color: '#fff', pos: 1 }] });
    expect(normalizeProject(withBg({ type: 'plasma' })).settings.background).toEqual(defaultBackground());
    expect(normalizeProject(withBg({ type: 'transparent' })).settings.background).toEqual({ type: 'transparent' });
  });

  it('keeps v1 projects with retired preset backgrounds untouched (inline colours still render)', () => {
    const p = createProject({ screen: videoRef() });
    const withBg = (background: unknown): Project => ({ ...p, settings: { ...p.settings, background } }) as unknown as Project;
    const oldMesh = { type: 'mesh', presetId: 'glint', colors: ['#ffd3bf', '#ff9a6b', '#ff6f8e', '#a77bff', '#ffc59a', '#ff8fa3'] };
    const oldGradient = { type: 'gradient', presetId: 'sunset', angle: 160, stops: [{ color: '#2d1b57', pos: 0 }, { color: '#ffbd7a', pos: 1 }] };
    expect(getPreset('glint')).toBeUndefined();
    expect(normalizeProject(withBg(oldMesh)).settings.background).toEqual(oldMesh);
    expect(normalizeProject(withBg(oldGradient)).settings.background).toEqual(oldGradient);
  });

  it('repairs clips, zooms and overlays', () => {
    const p = createProject({ screen: videoRef() });
    const messy = {
      ...p,
      clips: [
        { id: 'b', sourceStart: 4, sourceEnd: 12, speed: 50 },
        { id: 'a', sourceStart: 0, sourceEnd: 5, speed: 1 },
      ],
      zooms: [
        { id: 'z1', start: 1, end: 3, scale: 2, focus: { x: 0.5, y: 0.5 }, mode: 'fixed' },
        { id: 'z2', start: 2, end: 2.2, scale: 2, focus: { x: 0.5, y: 0.5 }, mode: 'fixed' },
      ],
      overlays: [{ id: 'o1', start: 0, end: 100, text: 'hi', style: 'pill', position: { x: 0.5, y: 0.8 }, size: 0.05, color: '#fff', background: '#000' }],
    } as unknown as Project;
    const n = normalizeProject(messy);
    expect(n.clips.map((c) => [c.id, c.sourceStart, c.sourceEnd, c.speed])).toEqual([
      ['a', 0, 5, 1],
      ['b', 5, 10, MAX_SPEED],
    ]);
    expect(n.zooms.map((z) => z.id)).toEqual(['z1']);
    expect(n.overlays[0].end).toBeCloseTo(5 + 5 / MAX_SPEED, 9);
  });

  it('gives video projects a clip and image projects none', () => {
    const p = createProject({ screen: videoRef() });
    expect(normalizeProject({ ...p, clips: [] }).clips).toHaveLength(1);
    expect(normalizeProject({ ...p, clips: undefined } as unknown as Project).clips[0].sourceEnd).toBe(10);
    const img = createProject({ screen: imageRef() });
    expect(normalizeProject({ ...img, clips: [{ id: 'x', sourceStart: 0, sourceEnd: 1, speed: 1 }] }).clips).toEqual([]);
  });

  it('preserves unknown/optional fields and media refs', () => {
    const p = createProject({ screen: videoRef({ fps: 60 }), webcam: camRef() });
    const extended = { ...p, futureField: { a: 1 }, autoZoomDone: true, settings: { ...p.settings, frame: { ...p.settings.frame, chromeTitle: 'glint.app' } } };
    const n = normalizeProject(extended as Project) as Project & { futureField?: unknown };
    expect(n.futureField).toEqual({ a: 1 });
    expect(n.autoZoomDone).toBe(true);
    expect(n.settings.frame.chromeTitle).toBe('glint.app');
    expect(n.screen.fps).toBe(60);
    expect(n.webcam?.id).toBe('m_cam');
    expect(n.name).toBe(p.name);
    expect(n.id).toBe(p.id);
  });

  it('drops malformed assets/webcam and fixes timestamps and names', () => {
    const p = createProject({ screen: videoRef() });
    const n = normalizeProject({ ...p, assets: [null, { id: '' }, imageRef()], webcam: { foo: 1 }, createdAt: NaN, updatedAt: -1, name: '   ', autoZoomDone: 'yes' } as unknown as Project);
    expect(n.assets.map((a) => a.id)).toEqual(['m_img']);
    expect(n.webcam).toBeNull();
    expect(n.createdAt).toBeGreaterThan(0);
    expect(n.updatedAt).toBe(n.createdAt);
    expect(n.name).toMatch(/ · /);
    expect('autoZoomDone' in n).toBe(false);
  });
});

describe('projectSummary', () => {
  it('summarizes video and image projects', () => {
    const v = createProject({ screen: videoRef(), thumbnail: 'data:x' });
    expect(projectSummary(v)).toEqual({ id: v.id, name: v.name, kind: 'video', createdAt: v.createdAt, updatedAt: v.updatedAt, duration: 10, width: 1920, height: 1080, thumbnail: 'data:x' });
    const i = createProject({ screen: imageRef() });
    expect(projectSummary(i)).toMatchObject({ kind: 'image', duration: 0, width: 1600, height: 1000 });
    expect('thumbnail' in projectSummary(i)).toBe(false);
  });
});
